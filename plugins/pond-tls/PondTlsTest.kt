package io.jarida.pondtls

import com.facebook.react.modules.network.OkHttpClientProvider
import okhttp3.Request
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

class PondTlsTest {
  private val servers = mutableListOf<MockWebServer>()
  private fun pin(cert: HeldCertificate) = "sha256/" + Base64.getEncoder().encodeToString(
    MessageDigest.getInstance("SHA-256").digest(cert.certificate.publicKey.encoded))
  private fun server(cert: HeldCertificate): MockWebServer {
    val server = MockWebServer()
    server.useHttps(HandshakeCertificates.Builder().heldCertificate(cert).build().sslSocketFactory(), false)
    server.start(); servers.add(server)
    server.enqueue(MockResponse().setBody("ok"))
    return server
  }
  private fun configure(server: MockWebServer, hash: String) {
    PondTls.configurePins(mapOf("https://localhost:${server.port}" to hash)); PondTls.install()
  }
  private fun request(server: MockWebServer, marker: Boolean = true) = Request.Builder()
    .url(server.url("/api/v1/health")).apply { if (marker) header("X-Pond-Transport", "1") }.build()
  @After fun cleanup() { PondTls.configurePins(emptyMap()); servers.forEach { it.shutdown() } }

  @Test fun correctPinWorksForTwoIndependentClients() {
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val server = server(cert); configure(server, pin(cert))
    server.enqueue(MockResponse().setBody("event"))
    // Expo fetch and RN XHR both request their own client from this factory.
    repeat(2) { OkHttpClientProvider.createClient().newCall(request(server)).execute().use { assertEquals(200, it.code) } }
    assertEquals(2, server.requestCount)
    assertNull(server.takeRequest().getHeader("X-Pond-Transport"))
  }
  @Test fun certificateRenewalRetainsPublicKeyTrust() {
    val first = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val renewed = HeldCertificate.Builder().keyPair(first.keyPair).addSubjectAlternativeName("localhost")
      .addSubjectAlternativeName("192.168.1.22").build()
    assertEquals(pin(first), pin(renewed))
    val server = server(renewed); configure(server, pin(first))
    OkHttpClientProvider.createClient().newCall(request(server)).execute().use { assertEquals(200, it.code) }
  }
  @Test fun incorrectPinFailsBeforeHttp() {
    val start = System.currentTimeMillis()
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val server = server(cert); configure(server, pin(HeldCertificate.Builder().build()))
    repeat(2) { assertThrows(Exception::class.java) { OkHttpClientProvider.createClient().newCall(request(server)).execute() } }
    assertEquals(0, server.requestCount)
    assertTrue(PondTls.trustFailed("https://localhost:${server.port}", start))
  }
  @Test fun matchingPinDoesNotBypassHostname() {
    val start = System.currentTimeMillis()
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("different.test").build()
    val server = server(cert); configure(server, pin(cert))
    assertThrows(Exception::class.java) { OkHttpClientProvider.createClient().newCall(request(server)).execute() }
    assertEquals(0, server.requestCount)
    assertTrue(PondTls.trustFailed("https://localhost:${server.port}", start))
  }
  @Test fun matchingPinDoesNotBypassExpiry() {
    val start = System.currentTimeMillis()
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost")
      .validityInterval(1, 1000).build()
    val server = server(cert); configure(server, pin(cert))
    assertThrows(Exception::class.java) { OkHttpClientProvider.createClient().newCall(request(server)).execute() }
    assertEquals(0, server.requestCount)
    assertTrue(PondTls.trustFailed("https://localhost:${server.port}", start))
  }
  @Test fun clearingTrustInvalidatesPooledConnections() {
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val server = server(cert); configure(server, pin(cert)); val client = OkHttpClientProvider.createClient()
    client.newCall(request(server)).execute().close(); PondTls.configurePins(emptyMap())
    assertThrows(Exception::class.java) { client.newCall(request(server)).execute() }
    assertEquals(1, server.requestCount)
  }
  /**
   * Returning to the app restarts the phone's own node, and that used to cancel every request in
   * flight, the ones to the Pond on the home network included.
   */
  @Test fun aRemoteNodeChangeCancelsOnlyRemoteCalls() {
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val server = server(cert); configure(server, pin(cert))
    val release = CountDownLatch(1)
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse { release.await(10, TimeUnit.SECONDS); return MockResponse().setBody("ok") }
    }
    // Held before it reaches the network: the address is not one this test may contact.
    val remoteStarted = CountDownLatch(1)
    val client = OkHttpClientProvider.createClient().newBuilder().addInterceptor { chain ->
      if (chain.request().url.host != "localhost") {
        remoteStarted.countDown(); release.await(10, TimeUnit.SECONDS); throw IOException("held")
      }
      chain.proceed(chain.request())
    }.build()
    val home = client.newCall(request(server))
    val remote = client.newCall(Request.Builder().url("https://" + listOf(100, 64, 0, 9).joinToString(".") + ":4443/").build())
    val pool = Executors.newFixedThreadPool(2)
    try {
      val answer = pool.submit<Int> { home.execute().use { it.code } }
      pool.submit { runCatching { remote.execute() } }
      assertNotNull(server.takeRequest(5, TimeUnit.SECONDS))
      assertTrue(remoteStarted.await(5, TimeUnit.SECONDS))
      assertEquals(1, PondTls.invalidateRemoteConnections())
      assertTrue(remote.isCanceled())
      assertFalse(home.isCanceled())
      release.countDown()
      assertEquals(200, answer.get(5, TimeUnit.SECONDS))
    } finally { release.countDown(); pool.shutdownNow() }
  }
  /** A server that reads the client's hello and then does [next] instead of answering it. */
  private fun silentHandshake(port: Int = 0, next: (Socket) -> Unit): ServerSocket {
    val listener = ServerSocket(port, 1, InetAddress.getByName("localhost"))
    Thread { runCatching { listener.accept().use { it.getInputStream().read(ByteArray(16_384)); next(it) } } }.start()
    return listener
  }
  private fun pinned(listener: ServerSocket): Request {
    PondTls.configurePins(mapOf("https://localhost:${listener.localPort}" to pin(HeldCertificate.Builder().build()))); PondTls.install()
    return Request.Builder().url("https://localhost:${listener.localPort}/").header("X-Pond-Transport", "1").build()
  }
  @Test fun aClosedHandshakeIsNotTheWrongKey() {
    silentHandshake { it.shutdownOutput(); it.getInputStream().read() }.use { listener ->
      val request = pinned(listener)
      assertThrows(SSLException::class.java) { OkHttpClientProvider.createClient().newCall(request).execute() }
      assertFalse(PondTls.trustFailed(request.url.toString(), 0))
    }
  }
  @Test fun aCallCancelledDuringItsHandshakeIsNotTheWrongKey() {
    val greeted = CountDownLatch(1)
    silentHandshake { greeted.countDown(); it.getInputStream().read() }.use { listener ->
      val request = pinned(listener)
      val call = OkHttpClientProvider.createClient().newCall(request)
      Thread { greeted.await(5, TimeUnit.SECONDS); call.cancel() }.start()
      assertThrows(IOException::class.java) { call.execute() }
      assertFalse(PondTls.trustFailed(request.url.toString(), 0))
    }
  }
  /** When an attempt starting now begins, in a later millisecond than anything before it. */
  private fun nextStart(): Long { Thread.sleep(2); return System.currentTimeMillis() }
  /** Another device had the Pond's address on one Wi-Fi; on the next, nothing there answers. */
  @Test fun aTimeoutAfterTheWrongKeyIsNotTheWrongKey() {
    val server = server(HeldCertificate.Builder().addSubjectAlternativeName("localhost").build())
    configure(server, pin(HeldCertificate.Builder().build()))
    val request = request(server)
    val refused = nextStart()
    assertThrows(IOException::class.java) { OkHttpClientProvider.createClient().newCall(request).execute() }
    assertTrue(PondTls.trustFailed(request.url.toString(), refused))
    servers.remove(server); server.shutdown()
    silentHandshake(request.url.port) { it.getInputStream().read() }.use {
      val client = OkHttpClientProvider.createClient().newBuilder().callTimeout(500, TimeUnit.MILLISECONDS).build()
      val silent = nextStart()
      assertThrows(IOException::class.java) { client.newCall(request).execute() }
      assertFalse(PondTls.trustFailed(request.url.toString(), silent))
    }
  }
  /** A heartbeat or a screen's read can start between a probe's refusal and the question about it. */
  @Test fun aRequestStartedAfterARefusalDoesNotHideIt() {
    val server = server(HeldCertificate.Builder().addSubjectAlternativeName("localhost").build())
    configure(server, pin(HeldCertificate.Builder().build()))
    val request = request(server)
    val probe = nextStart()
    assertThrows(IOException::class.java) { OkHttpClientProvider.createClient().newCall(request).execute() }
    servers.remove(server); server.shutdown()
    val greeted = CountDownLatch(1)
    silentHandshake(request.url.port) { greeted.countDown(); it.getInputStream().read() }.use {
      val other = OkHttpClientProvider.createClient().newCall(request)
      Thread { runCatching { other.execute() } }.start()
      try {
        assertTrue(greeted.await(5, TimeUnit.SECONDS))
        assertTrue(PondTls.trustFailed(request.url.toString(), probe))
      } finally { other.cancel() }
    }
  }
  @Test fun anAnswerFromThePondForgetsAnEarlierRefusal() {
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val impostor = server(HeldCertificate.Builder().addSubjectAlternativeName("localhost").build())
    configure(impostor, pin(cert))
    val request = request(impostor)
    val probe = nextStart()
    assertThrows(IOException::class.java) { OkHttpClientProvider.createClient().newCall(request).execute() }
    assertTrue(PondTls.trustFailed(request.url.toString(), probe))
    servers.remove(impostor); impostor.shutdown()
    val pond = MockWebServer()
    pond.useHttps(HandshakeCertificates.Builder().heldCertificate(cert).build().sslSocketFactory(), false)
    pond.enqueue(MockResponse().setBody("ok"))
    pond.start(request.url.port); servers.add(pond)
    OkHttpClientProvider.createClient().newCall(request).execute().use { assertEquals(200, it.code) }
    assertFalse(PondTls.trustFailed(request.url.toString(), probe))
  }
  @Test fun unrelatedSelfSignedTrafficKeepsPlatformValidation() {
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val first = server(cert); configure(first, pin(cert)); val other = server(cert)
    assertThrows(Exception::class.java) { OkHttpClientProvider.createClient().newCall(request(other, false)).execute() }
    assertEquals(0, other.requestCount)
  }
  @Test fun plaintextAndUnconfiguredOriginsFailBeforeHttp() {
    PondTls.install(); val client = OkHttpClientProvider.createClient()
    val request = Request.Builder().url("http://127.0.0.1:4000/api/v1/health").header("X-Pond-Transport", "1").build()
    assertThrows(Exception::class.java) { client.newCall(request).execute() }
  }
  @Test fun redirectsNeverSendCredentialsToAnotherOrigin() {
    val cert = HeldCertificate.Builder().addSubjectAlternativeName("localhost").build()
    val server = MockWebServer(); servers.add(server)
    server.useHttps(HandshakeCertificates.Builder().heldCertificate(cert).build().sslSocketFactory(), false)
    server.start(); configure(server, pin(cert))
    val destination = MockWebServer(); destination.start(); servers.add(destination)
    server.enqueue(MockResponse().setResponseCode(302).setHeader("Location", destination.url("/stolen")))
    assertThrows(Exception::class.java) { OkHttpClientProvider.createClient().newBuilder().followRedirects(true).build().newCall(request(server)).execute() }
    assertNull(destination.takeRequest(100, TimeUnit.MILLISECONDS))
  }
}

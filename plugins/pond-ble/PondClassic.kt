package io.jarida.pondble

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothClass
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothSocket
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import java.io.DataInputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

/**
 * The setup channel's byte pipe over classic Bluetooth, for a phone already paired with the Pond in
 * its Bluetooth settings (pond-setup-channel.md, "Classic Bluetooth"). RFCOMM is a stream, so each
 * chunk travels behind a two-byte big-endian length, both ways.
 */
@SuppressLint("MissingPermission")
internal class PondClassicLink(
  /** What JavaScript calls this link: the device's address behind [PREFIX]. */
  val id: String,
  private val onData: (id: String, chunk: ByteArray) -> Unit,
  private val onClosed: (id: String, reason: String) -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val writes = Executors.newSingleThreadExecutor()
  private val connecting = AtomicReference<Promise?>()
  private val closed = AtomicBoolean(false)
  @Volatile private var socket: BluetoothSocket? = null

  fun connect(device: BluetoothDevice, service: UUID, promise: Promise) {
    connecting.set(promise)
    main.postDelayed({ if (connecting.get() != null) close("timeout") }, CONNECT_TIMEOUT_MS)
    Thread({ run(device, service) }, "pond-classic").start()
  }

  // One thread owns the link: it connects, then reads until either end closes.
  private fun run(device: BluetoothDevice, service: UUID) {
    val startedAt = SystemClock.elapsedRealtime()
    try {
      val next = device.createRfcommSocketToServiceRecord(service)
      socket = next
      if (closed.get()) { next.close(); return }
      next.connect()
      val promise = connecting.getAndSet(null) ?: return
      Log.i(TAG, "classic link up after ${SystemClock.elapsedRealtime() - startedAt} ms")
      promise.resolve(Arguments.createMap().apply { putInt("writeSize", MAX_CHUNK) })
      val input = DataInputStream(next.inputStream)
      while (!closed.get()) {
        val length = input.readUnsignedShort()
        if (length == 0 || length > MAX_CHUNK) throw IOException("a chunk of $length bytes")
        val chunk = ByteArray(length)
        input.readFully(chunk)
        onData(id, chunk)
      }
    } catch (e: Exception) {
      Log.i(TAG, "classic link ended after ${SystemClock.elapsedRealtime() - startedAt} ms: ${e.message}")
      close(e.message ?: "closed")
    }
  }

  fun write(chunk: ByteArray, promise: Promise) {
    val output = socket?.outputStream
    if (closed.get() || output == null) { promise.reject("pond_ble_closed", "Not connected"); return }
    if (chunk.isEmpty() || chunk.size > MAX_CHUNK) { promise.reject("pond_ble_write", "A chunk of ${chunk.size} bytes"); return }
    try {
      writes.execute {
        try {
          output.write(byteArrayOf((chunk.size shr 8).toByte(), chunk.size.toByte()) + chunk)
          output.flush()
          promise.resolve(null)
        } catch (e: IOException) {
          promise.reject("pond_ble_write", e.message ?: "closed", e)
        }
      }
    } catch (e: RejectedExecutionException) {
      promise.reject("pond_ble_closed", "Not connected", e)
    }
  }

  fun close(reason: String) {
    if (!closed.compareAndSet(false, true)) return
    connecting.getAndSet(null)?.reject("pond_ble_connect", reason)
    writes.shutdown()
    try { socket?.close() } catch (_: IOException) {}
    onClosed(id, reason)
  }

  companion object {
    const val PREFIX = "classic:"
    private const val TAG = "PondBle"
    private const val MAX_CHUNK = 512
    private const val CONNECT_TIMEOUT_MS = 12_000L

    /**
     * Paired devices that could be a Pond, those known to offer its service first. Android knows a
     * device's services only from when it was paired, so the rest are judged by what they are: a
     * Pond says nothing or "computer", never a headset, a speaker or a phone.
     */
    fun candidates(adapter: BluetoothAdapter, service: UUID): List<String> =
      adapter.bondedDevices.orEmpty()
        .filter { it.type != BluetoothDevice.DEVICE_TYPE_LE }
        .map { device -> device to (device.uuids?.any { it.uuid == service } == true) }
        .filter { (device, offers) -> offers || couldBePond(device.bluetoothClass) }
        .sortedByDescending { (_, offers) -> offers }
        .map { (device, _) -> PREFIX + device.address }

    private fun couldBePond(kind: BluetoothClass?): Boolean = when (kind?.majorDeviceClass) {
      null, BluetoothClass.Device.Major.MISC, BluetoothClass.Device.Major.COMPUTER, BluetoothClass.Device.Major.UNCATEGORIZED -> true
      else -> false
    }
  }
}

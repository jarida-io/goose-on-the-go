package io.jarida.pondtls

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The interfaces of the A57 on Android 17, read on 2026-12-22 with its hotspot on. */
class HostedNetworkTest {
  private val mobile = NetworkFace("rmnet15", multicast = false, privateIpv4 = false)
  private val hotspot = NetworkFace("swlan0", multicast = true, privateIpv4 = true)
  private val wifi = NetworkFace("wlan0", multicast = true, privateIpv4 = true)

  @Test fun aHotspotOverMobileDataIsHosted() {
    assertTrue(HostedNetwork.present(listOf(mobile, hotspot), setOf("rmnet15", "rmnet16")))
  }

  @Test fun aHotspotBesideWifiIsHosted() {
    assertTrue(HostedNetwork.present(listOf(mobile, wifi, hotspot), setOf("rmnet15", "rmnet16", "wlan0")))
  }

  @Test fun joinedNetworksAreNotHosted() {
    assertFalse(HostedNetwork.present(listOf(mobile, wifi), setOf("rmnet15", "rmnet16", "wlan0")))
  }

  @Test fun aCarrierThatHandsOutPrivateAddressesIsNotHosted() {
    assertFalse(HostedNetwork.present(listOf(NetworkFace("rmnet3", multicast = false, privateIpv4 = true)), emptySet()))
  }
}

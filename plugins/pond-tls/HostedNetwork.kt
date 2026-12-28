package io.jarida.pondtls

/** One of this phone's network interfaces, as far as [HostedNetwork] needs it. */
data class NetworkFace(val name: String, val multicast: Boolean, val privateIpv4: Boolean)

/**
 * Whether this phone is sharing a network of its own, such as a hotspot: a private address on an
 * interface that is not this phone's way out. Android 17 lists the hotspot among the phone's
 * networks and older versions do not, so being listed says nothing; a network the phone has joined
 * has a default route, and one it hands out never does. Not told by name, which differs by maker
 * (`swlan0` on the A57). Mobile-data interfaces Android does not list to apps carry no multicast.
 */
object HostedNetwork {
  fun present(faces: List<NetworkFace>, waysOut: Set<String>): Boolean =
    faces.any { it.privateIpv4 && it.multicast && it.name !in waysOut }
}

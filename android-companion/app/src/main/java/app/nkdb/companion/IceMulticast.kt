package app.nkdb.companion

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.wifi.WifiManager
import android.os.Handler
import android.os.Looper

// Receiving a peer's mDNS answer can require a multicast lock even when
// optional LAN discovery is disabled. Never open a socket or resolve a name
// here. WebRTC remains responsible for all ICE traffic and address privacy.
internal class IceMulticast(private val context: Context) {
    private val handler = Handler(Looper.getMainLooper())
    private val pending = mutableMapOf<Int, Runnable>()
    private var next = 0
    private var lock: WifiManager.MulticastLock? = null
    private var closed = false

    @Synchronized fun begin(): Int {
        if (closed || pending.size >= 8) return 0
        try {
            if (context.checkSelfPermission(Manifest.permission.CHANGE_WIFI_MULTICAST_STATE)
                != PackageManager.PERMISSION_GRANTED) return 0
            val cm = context.getSystemService(ConnectivityManager::class.java) ?: return 0
            val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return 0
            if (!caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return 0
            if (lock == null) {
                val wifi = context.getSystemService(WifiManager::class.java) ?: return 0
                lock = wifi.createMulticastLock("nkdb-ice").apply { acquire() }
            }
        } catch (_: RuntimeException) {
            return 0
        }
        val token = ++next
        val timeout = Runnable { end(token) }
        pending[token] = timeout
        if (!handler.postDelayed(timeout, 12000L)) {
            end(token)
            return 0
        }
        return token
    }

    @Synchronized fun end(token: Int) {
        handler.removeCallbacks(pending.remove(token) ?: return)
        if (pending.isEmpty()) {
            val current = lock
            lock = null
            try { current?.release() } catch (_: RuntimeException) { /* Wi-Fi service unavailable */ }
        }
    }

    @Synchronized fun close() {
        closed = true
        pending.keys.toList().forEach { end(it) }
    }
}

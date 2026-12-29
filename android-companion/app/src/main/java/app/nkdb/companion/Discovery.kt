package app.nkdb.companion

import android.content.Context
import android.net.wifi.WifiManager
import java.net.*
import org.json.JSONArray

internal class Discovery(private val context:Context) {
    private var socket:MulticastSocket?=null
    private var lock:WifiManager.MulticastLock?=null
    private val group=InetAddress.getByAddress(byteArrayOf(239.toByte(),255.toByte(),78,75))

    private fun close(){
        socket?.close()
        socket=null
        lock?.let{ if(it.isHeld)it.release() }
        lock=null
    }

    // Called on the WebView bridge thread. Never wait for traffic on the UI thread.
    @Synchronized fun exchange(packet:String):String {
        if(packet=="stop"){ close();return "[]" }
        if(packet.length>16384||!packet.matches(Regex("[A-Za-z0-9_-]*")))return "null"
        return try{
            if(socket==null){
                lock=context.getSystemService(WifiManager::class.java)?.createMulticastLock("nkdb")
                lock?.acquire()
                socket=MulticastSocket(47582)
                socket!!.apply {
                    timeToLive=1
                    soTimeout=2
                    @Suppress("DEPRECATION")
                    joinGroup(group)
                }
            }
            val result=JSONArray()
            if(packet.isNotEmpty()){
                val raw=packet.toByteArray()
                socket!!.send(DatagramPacket(raw,raw.size,group,47582))
            }else{
                val buf=ByteArray(16385)
                for(i in 0 until 32){
                    val p=DatagramPacket(buf,buf.size)
                    try{socket!!.receive(p)}catch(_:SocketTimeoutException){break}
                    if(p.length in 38..16384)result.put(String(buf,0,p.length))
                }
            }
            result.toString()
        }catch(_:Exception){close();"null"}
    }
}

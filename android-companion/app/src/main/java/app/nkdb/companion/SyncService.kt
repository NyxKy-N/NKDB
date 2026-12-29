package app.nkdb.companion
import android.app.*
import android.content.Intent
import android.os.IBinder

// Only while the user explicitly keeps the Companion activity running.
class SyncService:Service(){
    override fun onBind(intent:Intent?):IBinder?=null
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
        val channel="nkdb-device"
        val title=when(resources.configuration.locales[0].language){
            "zh"->"NKDB 设备同步 · 点按返回"
            "it"->"Sincronizzazione NKDB · Tocca per tornare"
            else->"NKDB Device Sync · Tap to return"
        }
        val manager=getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(channel,"NKDB",NotificationManager.IMPORTANCE_LOW))
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE)
        startForeground(12,Notification.Builder(this,channel).setContentTitle(title).setContentIntent(open)
            .setSmallIcon(android.R.drawable.stat_notify_sync).setOngoing(true).build())
        return START_NOT_STICKY
    }
    override fun onTimeout(startId:Int,fgsType:Int){stopSelf()}
}

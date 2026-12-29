package app.nkdb.companion

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.webkit.*
import android.widget.FrameLayout
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

private const val site="https://companion.nkdb.invalid/"
private const val alias="nkdb-device-1"
private fun encode(data:ByteArray)=Base64.encodeToString(data,Base64.NO_WRAP or Base64.NO_PADDING or Base64.URL_SAFE)

class MainActivity:Activity() {
    private val lan by lazy { Discovery(applicationContext) }
    private val iceMulticast by lazy { IceMulticast(applicationContext) }
    private lateinit var view:WebView
    private var foreground=false
    private var requestedSync=false
    private var runningSync=false
    private fun updateService(){
        val service=Intent(this,SyncService::class.java)
        if(!requestedSync){
            if(runningSync)stopService(service)
            runningSync=false
        }else if(foreground&&!runningSync){
            try{
                startForegroundService(service)
                runningSync=true
            }catch(_:IllegalStateException){
                // Android may suspend the activity before the foreground start.
                runningSync=false
            }
        }
    }
    override fun onResume(){
        super.onResume()
        foreground=true
        updateService()
        view.evaluateJavascript("document.dispatchEvent(new Event('resume'))",null)
    }
    override fun onPause(){
        foreground=false
        super.onPause()
    }
    private val callback=java.util.concurrent.atomic.AtomicReference<String?>()
    private fun receive(intent:Intent) {
        val uri=intent.data ?: return
        if(uri.scheme!=packageName||uri.encodedAuthority!="auth"||uri.encodedPath!="/callback"||uri.fragment!=null)return
        val code=uri.getQueryParameters("code").singleOrNull() ?: return
        if(code.length !in 1..2048)return
        intent.data=null
        callback.set(code)
        view.evaluateJavascript("window.dispatchEvent(new Event('nk:oauth'))",null)
    }
    override fun onNewIntent(intent:Intent) {
        super.onNewIntent(intent)
        receive(intent)
    }
    private var handlingBack=false
    private fun handleBack(){
        if(handlingBack||!foreground)return
        handlingBack=true
        view.evaluateJavascript("""
            (()=>{
                const dialog=document.querySelector('dialog[open]')
                if(dialog){
                    if(dialog.requestClose)dialog.requestClose()
                    else if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close()
                    return true
                }
                const panel=document.querySelector('details[open]')
                if(panel){
                    panel.open=false
                    panel.querySelector('summary')?.focus()
                    return true
                }
                return false
            })()
        """.trimIndent()){ handled->
            handlingBack=false
            if(handled!="true"&&foreground&&!isDestroyed){
                if(view.canGoBack())view.goBack() else moveTaskToBack(true)
            }
        }
    }
    override fun dispatchKeyEvent(event:android.view.KeyEvent):Boolean{
        if(Build.VERSION.SDK_INT<33&&event.keyCode==android.view.KeyEvent.KEYCODE_BACK){
            if(event.action==android.view.KeyEvent.ACTION_UP&&!event.isCanceled)handleBack()
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onCreate(savedInstanceState:Bundle?) {
        super.onCreate(savedInstanceState)
        val frame=FrameLayout(this)
        frame.fitsSystemWindows=true
        setContentView(frame)
        view=WebView(this)
        frame.addView(view)
        if(Build.VERSION.SDK_INT>=33){
            onBackInvokedDispatcher.registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT
            ){handleBack()}
        }
        with(view.settings) {
            javaScriptEnabled=true
            domStorageEnabled=true
            allowFileAccess=false
            allowContentAccess=false
            mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        view.webChromeClient=WebChromeClient()
        view.webViewClient=object:WebViewClient(){
            override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest):Boolean {
                // Only the bundled document may navigate in this WebView. A hash is a local route.
                if(r.isForMainFrame && r.method=="GET" && r.url.toString().substringBefore('#')==site+"companion.html")return false
                if(r.isForMainFrame&&r.hasGesture()) Bridge().authorize(r.url.toString())
                return true
            }
            override fun shouldInterceptRequest(v:WebView,r:WebResourceRequest):WebResourceResponse? {
                val url=r.url.toString().substringBefore('#')
                if(r.isForMainFrame && (r.method!="GET" || url!=site+"companion.html"))return WebResourceResponse("text/plain","utf-8",null)
                if(!url.startsWith(site))return if(r.isForMainFrame)WebResourceResponse("text/plain","utf-8",null) else null
                val name=url.removePrefix(site)
                if(name !in setOf("companion.html","tokens.css","fonts.css","corners.css","aurora.css","aurora.js","aurora-pool.js","public-config.js","public-auth.js","supabase.js","device.css","main.js","vault.js","account.js","engine.js","link.js","lan.js"))return WebResourceResponse("text/plain","utf-8",null)
                val mime=when(name.substringAfterLast('.')){
                    "html"->"text/html"
                    "css"->"text/css"
                    else->"application/javascript"
                }
                return WebResourceResponse(mime,"utf-8",assets.open(name))
            }
        }
        view.addJavascriptInterface(Bridge(),"NKCompanion")
        view.loadUrl(site+"companion.html")
        receive(intent)
    }
    inner class Bridge {
        @JavascriptInterface fun beginIceMulticast():Int=iceMulticast.begin()
        @JavascriptInterface fun endIceMulticast(token:Int)=iceMulticast.end(token)
        @JavascriptInterface fun isFixture():Boolean=packageName=="app.nkdb.companion.fixture"
        @JavascriptInterface fun takeCallback():String?=callback.getAndSet(null)
        @JavascriptInterface fun discovery(packet:String):String=lan.exchange(packet)
        @JavascriptInterface fun authorize(url:String) {
            val uri=Uri.parse(url)
            if(uri.scheme!="https"||uri.port != -1||uri.host !in setOf("github.com","accounts.google.com","vuzfmahubiktqyuswhvu.supabase.co")||uri.userInfo!=null)return
            runOnUiThread { startActivity(Intent(Intent.ACTION_VIEW,uri).addCategory(Intent.CATEGORY_BROWSABLE)) }
        }
        @JavascriptInterface fun background(enabled:Boolean){
            runOnUiThread {
                if(isDestroyed||isFinishing)return@runOnUiThread
                requestedSync=enabled
                updateService()
                // A fresh test-only installation must run with the system's
                // default notification decision without prompting its owner.
                // The foreground service and its notification still run.
                if(!isFixture()&&enabled&&foreground&&Build.VERSION.SDK_INT>=33&&
                    checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED&&
                    !getPreferences(MODE_PRIVATE).getBoolean("askedNotifications",false)){
                    getPreferences(MODE_PRIVATE).edit().putBoolean("askedNotifications",true).apply()
                    requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS),1)
                }
            }
        }
        @JavascriptInterface fun publicKey():String {
            val store=KeyStore.getInstance("AndroidKeyStore").apply {load(null)}
            if(!store.containsAlias(alias)){
                val generator=KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore")
                generator.initialize(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256).build())
                generator.generateKeyPair()
            }
            return encode(store.getCertificate(alias).publicKey.encoded)
        }
        @JavascriptInterface fun sign(text:String):String {
            require(text.length<65536)
            val store=KeyStore.getInstance("AndroidKeyStore").apply {load(null)}
            val signature=Signature.getInstance("SHA256withECDSA")
            signature.initSign(store.getKey(alias,null) as PrivateKey)
            signature.update(text.toByteArray())
            // Android returns ASN.1 DER. WebCrypto expects IEEE P1363 r || s.
            return encode(rawSignature(signature.sign()))
        }
    }
    override fun onDestroy(){
        stopService(Intent(this,SyncService::class.java))
        lan.exchange("stop")
        iceMulticast.close()
        view.destroy()
        super.onDestroy()
    }
}

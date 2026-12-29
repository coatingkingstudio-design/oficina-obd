package app.central370z.ui

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import app.central370z.R
import app.central370z.apps.AppRepository
import app.central370z.audio.Sound
import app.central370z.prefs.Prefs

/**
 * Tela principal nova: uma página local (assets/garage.html) num WebView, sem internet.
 * O Android faz o que a página não pode: abrir o CarPlay e outros apps, botões de mídia e velocidade do GPS.
 */
class GarageActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var listening = false
    private var loaded = false

    private val gps = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            if (location.hasSpeed()) js("zSpeed(${location.speed})")
        }
        // Obrigatórios antes do Android 11.
        @Deprecated("Deprecated in Java")
        override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
        override fun onProviderEnabled(provider: String) {}
        override fun onProviderDisabled(provider: String) {}
    }

    private val screenReceiver = object : BroadcastReceiver() {
        // A central costuma dormir em vez de desligar: tela ligando = carro ligando.
        override fun onReceive(c: Context, intent: Intent) = js("zAuto()")
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this)
        Sound.apply(applicationContext)
        web = WebView(this)
        web.setBackgroundColor(0xFF000000.toInt())
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            textZoom = 100
        }
        web.addJavascriptInterface(Bridge(), "Z")
        web.webViewClient = object : WebViewClient() {
            // A ponte com o Android só existe para a página do próprio app: nada de navegar para fora.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true
            override fun onPageFinished(view: WebView, url: String) { loaded = true }
        }
        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    startActivityForResult(params.createIntent(), PICK_VIDEO)
                    true
                } catch (_: Exception) {
                    fileCallback = null
                    toast(R.string.open_failed)
                    false
                }
            }
        }
        setContentView(web)
        web.loadUrl("file:///android_asset/garage.html")

        val filter = IntentFilter(Intent.ACTION_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        else registerReceiver(screenReceiver, filter)
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        startGps()
    }

    override fun onPause() {
        stopGps()
        super.onPause()
    }

    override fun onStop() {
        // Saiu da tela (CarPlay, mapa...): o vídeo não fica tocando por trás.
        js("zPause()")
        super.onStop()
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(screenReceiver) }
        web.destroy()
        super.onDestroy()
    }

    // Como tela inicial, o botão Voltar não deve fechar o launcher.
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() = js("zBack()")

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != PICK_VIDEO) return
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        fileCallback = null
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        startGps()
    }

    private fun js(code: String) {
        if (loaded) web.evaluateJavascript(code, null)
    }

    private fun hasGps() =
        checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission")
    private fun startGps() {
        if (listening || !hasGps()) return
        val manager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        listening = runCatching {
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, gps)
        }.isSuccess
    }

    private fun stopGps() {
        if (!listening) return
        (getSystemService(Context.LOCATION_SERVICE) as LocationManager).removeUpdates(gps)
        listening = false
    }

    // ---------- O que a página pode pedir ----------

    private fun openSlot(slot: Prefs.Slot, title: CharSequence) {
        val saved = prefs.app(slot)
        if (saved != null && AppRepository.launch(this, saved)) return
        AppPicker.show(this, getString(R.string.pick_title, title), allowClear = false) { entry ->
            if (entry != null) {
                prefs.setApp(slot, entry.component)
                AppRepository.launch(this, entry.component)
            }
        }
    }

    private fun openCarPlay() = AppRepository.load(this) { apps ->
        val entry = AppRepository.carPlay(prefs, apps)
        if (entry == null) openSlot(Prefs.Slot.CARPLAY, "CarPlay")
        else if (!AppRepository.launch(this, entry.component)) toast(R.string.open_failed)
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    /** Os métodos chegam numa thread do WebView: tudo que mexe na tela volta para a thread principal. */
    private inner class Bridge {
        @JavascriptInterface fun carplay() = runOnUiThread { openCarPlay() }
        @JavascriptInterface fun maps() = runOnUiThread { openSlot(Prefs.Slot.NAVIGATION, getString(R.string.tile_navigation)) }
        @JavascriptInterface fun music() = runOnUiThread { openSlot(Prefs.Slot.MUSIC, getString(R.string.tile_music)) }
        /** Toque longo: trocar o app de Mapas ou de Música. */
        @JavascriptInterface fun choose(which: String) = runOnUiThread {
            val slot = if (which == "music") Prefs.Slot.MUSIC else Prefs.Slot.NAVIGATION
            val title = getString(if (which == "music") R.string.tile_music else R.string.tile_navigation)
            AppPicker.show(this@GarageActivity, getString(R.string.pick_title, title), allowClear = false) { entry ->
                if (entry != null) prefs.setApp(slot, entry.component)
            }
        }
        @JavascriptInterface fun apps() = runOnUiThread { startActivity(Intent(this@GarageActivity, AppsActivity::class.java)) }
        @JavascriptInterface fun settings() = runOnUiThread { startActivity(Intent(this@GarageActivity, SettingsActivity::class.java)) }

        /** Botão de mídia do Android: quem estiver tocando responde. Não exige permissão. */
        @JavascriptInterface fun media(action: String) {
            val key = when (action) {
                "prev" -> KeyEvent.KEYCODE_MEDIA_PREVIOUS
                "next" -> KeyEvent.KEYCODE_MEDIA_NEXT
                else -> KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE
            }
            val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
            audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
            audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
        }

        @JavascriptInterface fun soundState() = Sound.state(applicationContext)
        @JavascriptInterface fun soundSet(key: String, value: Int) = runOnUiThread { Sound.set(applicationContext, key, value) }

        @JavascriptInterface fun gps() = hasGps()
        @JavascriptInterface fun askGps() = runOnUiThread {
            requestPermissions(
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION), ASK_GPS
            )
        }
        @JavascriptInterface fun autoCarPlay() = prefs.autoCarPlay
        @JavascriptInterface fun splash() = prefs.startupAnimation
    }

    private companion object {
        const val PICK_VIDEO = 1
        const val ASK_GPS = 2
    }
}

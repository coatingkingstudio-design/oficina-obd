package app.central370z.ui

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import app.central370z.R
import app.central370z.apps.AppEntry
import app.central370z.apps.AppRepository
import app.central370z.prefs.Prefs
import app.central370z.status.ConnectionMonitor

/** Tela principal: relógio, botão do CarPlay, atalhos e indicadores de conexão. */
class HomeActivity : BaseActivity() {
    private val handler = Handler(Looper.getMainLooper())
    private lateinit var monitor: ConnectionMonitor
    private var carPlay: AppEntry? = null
    private var resumed = false
    private var pendingAuto: Runnable? = null

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            // A central costuma dormir em vez de desligar: tela ligando = carro ligando.
            if (resumed) scheduleAutoCarPlay(force = true)
        }
    }

    private val packageReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) {
            AppRepository.invalidate()
            if (resumed) refreshCarPlay()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_home)
        monitor = ConnectionMonitor(this) { renderStatus() }

        findViewById<View>(R.id.carplayButton).apply {
            setOnClickListener { openCarPlay() }
            setOnLongClickListener { pick(Prefs.Slot.CARPLAY, getString(R.string.pick_carplay)); true }
        }
        findViewById<View>(R.id.autoBanner).setOnClickListener { cancelAuto() }
        buildDock()
        mediaButton(R.id.mediaPrev, KeyEvent.KEYCODE_MEDIA_PREVIOUS)
        mediaButton(R.id.mediaPlay, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE)
        mediaButton(R.id.mediaNext, KeyEvent.KEYCODE_MEDIA_NEXT)

        val packages = IntentFilter().apply {
            addAction(Intent.ACTION_PACKAGE_ADDED)
            addAction(Intent.ACTION_PACKAGE_REMOVED)
            addAction(Intent.ACTION_PACKAGE_CHANGED)
            addDataScheme("package")
        }
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(packageReceiver, packages, Context.RECEIVER_NOT_EXPORTED)
        else registerReceiver(packageReceiver, packages)

        val filter = IntentFilter(Intent.ACTION_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        else registerReceiver(screenReceiver, filter)

        if (savedInstanceState == null) {
            if (prefs.startupAnimation) playStartup()
            scheduleAutoCarPlay(force = false)
        }
    }

    override fun onStart() { super.onStart(); monitor.start() }
    override fun onStop() { monitor.stop(); super.onStop() }

    override fun onResume() {
        super.onResume()
        resumed = true
        renderStatus()
        refreshCarPlay()
    }

    private fun refreshCarPlay() = AppRepository.load(this) { apps ->
        carPlay = AppRepository.carPlay(prefs, apps)
        renderStatus()
    }

    override fun onPause() {
        resumed = false
        cancelAuto()
        super.onPause()
    }

    override fun onDestroy() {
        runCatching { unregisterReceiver(screenReceiver) }
        runCatching { unregisterReceiver(packageReceiver) }
        handler.removeCallbacksAndMessages(null)
        super.onDestroy()
    }

    // Como tela inicial, o botão Voltar não deve fechar o launcher.
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() { cancelAuto() }

    /** Botão de mídia do Android: quem estiver tocando responde. Não exige permissão. */
    private fun mediaButton(id: Int, key: Int) = findViewById<View>(id).setOnClickListener {
        val audio = getSystemService(Context.AUDIO_SERVICE) as AudioManager
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, key))
        audio.dispatchMediaKeyEvent(KeyEvent(KeyEvent.ACTION_UP, key))
    }

    // ---------- Atalhos ----------

    private fun buildDock() {
        val dock = findViewById<LinearLayout>(R.id.dock)
        dock.removeAllViews()
        val inflater = LayoutInflater.from(this)
        fun tile(icon: Int, label: Int, onClick: () -> Unit, onLong: (() -> Unit)? = null) {
            val view = inflater.inflate(R.layout.item_tile, dock, false)
            view.findViewById<ImageView>(R.id.tileIcon).setImageResource(icon)
            view.findViewById<TextView>(R.id.tileLabel).setText(label)
            view.setOnClickListener { onClick() }
            if (onLong != null) view.setOnLongClickListener { onLong(); true }
            dock.addView(view)
        }
        tile(R.drawable.ic_nav, R.string.tile_navigation,
            { openSlot(Prefs.Slot.NAVIGATION, R.string.tile_navigation) }, { pick(Prefs.Slot.NAVIGATION, getString(R.string.tile_navigation)) })
        tile(R.drawable.ic_music, R.string.tile_music,
            { openSlot(Prefs.Slot.MUSIC, R.string.tile_music) }, { pick(Prefs.Slot.MUSIC, getString(R.string.tile_music)) })
        tile(R.drawable.ic_phone, R.string.tile_phone,
            { openSlot(Prefs.Slot.PHONE, R.string.tile_phone) }, { pick(Prefs.Slot.PHONE, getString(R.string.tile_phone)) })
        tile(R.drawable.ic_bluetooth, R.string.tile_bluetooth, { openSystem(Settings.ACTION_BLUETOOTH_SETTINGS) })
        tile(R.drawable.ic_wifi, R.string.tile_wifi, { openSystem(Settings.ACTION_WIFI_SETTINGS) })
        tile(R.drawable.ic_apps, R.string.tile_apps, { startActivity(Intent(this, AppsActivity::class.java)) })
        tile(R.drawable.ic_settings, R.string.tile_settings, { startActivity(Intent(this, SettingsActivity::class.java)) })
    }

    private fun openSlot(slot: Prefs.Slot, title: Int) {
        // Abre direto pelo nome guardado, sem esperar a lista de apps.
        val saved = prefs.app(slot)
        if (saved == null || !AppRepository.launch(this, saved)) pick(slot, getString(title))
    }

    private fun pick(slot: Prefs.Slot, title: CharSequence) {
        AppPicker.show(this, getString(R.string.pick_title, title), allowClear = slot == Prefs.Slot.CARPLAY) { entry ->
            prefs.setApp(slot, entry?.component)
            refreshCarPlay()
            if (slot != Prefs.Slot.CARPLAY && entry != null) AppRepository.launch(this, entry.component)
        }
    }

    private fun openSystem(action: String) {
        if (!AppRepository.start(this, Intent(action)) && !AppRepository.start(this, Intent(Settings.ACTION_SETTINGS))) {
            toast(R.string.open_failed)
        }
    }

    // ---------- CarPlay ----------

    private fun openCarPlay() {
        cancelAuto()
        AppRepository.load(this) { apps ->
            val entry = AppRepository.carPlay(prefs, apps)
            if (entry == null) pick(Prefs.Slot.CARPLAY, getString(R.string.pick_carplay))
            else if (!AppRepository.launch(this, entry.component)) toast(R.string.open_failed)
        }
    }

    /** Abre o app de CarPlay sozinho, com alguns segundos para cancelar. Uma vez por boot, ou a cada vez que a tela acorda. */
    private fun scheduleAutoCarPlay(force: Boolean) {
        if (!prefs.autoCarPlay) return
        AppRepository.load(this) { apps ->
            val entry = AppRepository.carPlay(prefs, apps) ?: return@load
            val boot = bootCount()
            if (isDestroyed || pendingAuto != null || (!force && boot != -1 && prefs.lastAutoBoot == boot)) return@load
            val banner = findViewById<TextView>(R.id.autoBanner)
            banner.text = getString(R.string.auto_banner, entry.label)
            banner.visibility = View.VISIBLE
            val task = Runnable {
                pendingAuto = null
                banner.visibility = View.GONE
                if (resumed && AppRepository.launch(this, entry.component) && boot != -1) prefs.lastAutoBoot = boot
            }
            pendingAuto = task
            handler.postDelayed(task, AUTO_DELAY_MS)
        }
    }

    private fun cancelAuto() {
        pendingAuto?.let(handler::removeCallbacks)
        pendingAuto = null
        findViewById<View>(R.id.autoBanner).visibility = View.GONE
    }

    private fun bootCount(): Int =
        if (Build.VERSION.SDK_INT >= 24) runCatching { Settings.Global.getInt(contentResolver, Settings.Global.BOOT_COUNT) }.getOrDefault(-1)
        else -1

    // ---------- Indicadores ----------

    private fun renderStatus() {
        val entry = carPlay
        findViewById<TextView>(R.id.carplaySub).text =
            if (entry != null) getString(R.string.carplay_via, entry.label) else getString(R.string.carplay_missing)
        findViewById<View>(R.id.carplayButton).alpha = if (entry != null) 1f else 0.6f

        chip(R.id.chipBt, when (monitor.bt) {
            ConnectionMonitor.Bt.ON -> R.string.bt_on to true
            ConnectionMonitor.Bt.OFF -> R.string.bt_off to false
            ConnectionMonitor.Bt.UNKNOWN -> null
        })
        chip(R.id.chipNet, when (monitor.net) {
            ConnectionMonitor.Net.WIFI -> R.string.net_wifi to true
            ConnectionMonitor.Net.CELLULAR -> R.string.net_cell to true
            ConnectionMonitor.Net.OTHER -> R.string.net_other to true
            ConnectionMonitor.Net.NONE -> R.string.net_none to false
            ConnectionMonitor.Net.UNKNOWN -> null
        })
    }

    private fun chip(id: Int, state: Pair<Int, Boolean>?) {
        val view = findViewById<TextView>(id)
        if (state == null) { view.visibility = View.GONE; return }
        view.visibility = View.VISIBLE
        view.setText(state.first)
        view.isActivated = state.second
    }

    // ---------- Abertura ----------

    private fun playStartup() {
        val splash = findViewById<View>(R.id.splash)
        val mark = findViewById<View>(R.id.splashMark)
        splash.visibility = View.VISIBLE
        splash.alpha = 1f
        mark.alpha = 0f; mark.scaleX = 0.92f; mark.scaleY = 0.92f
        mark.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(220).withEndAction {
            splash.animate().alpha(0f).setStartDelay(80).setDuration(180).withEndAction { splash.visibility = View.GONE }
        }
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private companion object { const val AUTO_DELAY_MS = 2000L }
}

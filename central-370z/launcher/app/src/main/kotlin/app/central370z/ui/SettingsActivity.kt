package app.central370z.ui

import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.view.LayoutInflater
import android.view.View
import android.widget.LinearLayout
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import app.central370z.R
import app.central370z.apps.AppEntry
import app.central370z.apps.AppRepository
import app.central370z.prefs.Prefs

/** Ajustes do launcher. Nada aqui mexe no sistema da central além de escolher a tela inicial. */
class SettingsActivity : BaseActivity() {
    private lateinit var list: LinearLayout
    private val homeAlias by lazy { ComponentName(this, "app.central370z.HomeAlias") }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_settings)
        list = findViewById(R.id.settingsList)
        findViewById<View>(R.id.settingsBack).setOnClickListener { finish() }
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private var carPlay: AppEntry? = null

    private fun refresh() = AppRepository.load(this) { apps ->
        carPlay = AppRepository.carPlay(prefs, apps)
        build()
    }

    private fun build() {
        list.removeAllViews()

        header(R.string.set_section_carplay)
        action(getString(R.string.set_carplay_app), carPlay?.label ?: getString(R.string.carplay_missing)) {
            AppPicker.show(this, getString(R.string.pick_carplay), allowClear = true) { prefs.setApp(Prefs.Slot.CARPLAY, it?.component); refresh() }
        }
        toggle(R.string.set_auto, R.string.set_auto_hint, prefs.autoCarPlay) { prefs.autoCarPlay = it }
        action(getString(R.string.set_repair), getString(R.string.set_repair_hint)) {
            val pkg = carPlay?.component?.packageName
            if (pkg == null) toast(R.string.carplay_missing)
            else AppRepository.start(this, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$pkg")))
        }

        header(R.string.set_section_look)
        action(getString(R.string.set_theme), getString(when (prefs.theme) {
            Prefs.Theme.AUTO -> R.string.theme_auto
            Prefs.Theme.DAY -> R.string.theme_day
            Prefs.Theme.NIGHT -> R.string.theme_night
        })) {
            prefs.theme = Prefs.Theme.entries[(prefs.theme.ordinal + 1) % Prefs.Theme.entries.size]
            recreate()
        }
        toggle(R.string.set_anim, R.string.set_anim_hint, prefs.startupAnimation) { prefs.startupAnimation = it }

        header(R.string.set_section_home)
        toggle(R.string.set_home, R.string.set_home_hint, isHomeEnabled()) { enabled ->
            packageManager.setComponentEnabledSetting(
                homeAlias,
                if (enabled) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP
            )
            if (enabled) toast(R.string.set_home_on)
        }
        action(getString(R.string.set_home_choose), getString(R.string.set_home_choose_hint)) {
            if (!AppRepository.start(this, Intent(Settings.ACTION_HOME_SETTINGS))) AppRepository.start(this, Intent(Settings.ACTION_SETTINGS))
        }

        header(R.string.set_section_system)
        action(getString(R.string.set_system), getString(R.string.set_system_hint)) { AppRepository.start(this, Intent(Settings.ACTION_SETTINGS)) }
        action(getString(R.string.set_about), getString(R.string.set_about_text, packageManager.getPackageInfo(packageName, 0).versionName)) { }
    }

    private fun isHomeEnabled(): Boolean =
        packageManager.getComponentEnabledSetting(homeAlias) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED

    private fun header(text: Int) {
        val view = LayoutInflater.from(this).inflate(R.layout.item_setting_header, list, false) as TextView
        view.setText(text)
        list.addView(view)
    }

    private fun row(title: CharSequence, hint: CharSequence): View {
        val view = LayoutInflater.from(this).inflate(R.layout.item_setting, list, false)
        view.findViewById<TextView>(R.id.settingTitle).text = title
        view.findViewById<TextView>(R.id.settingHint).text = hint
        list.addView(view)
        return view
    }

    private fun action(title: CharSequence, hint: CharSequence, onClick: () -> Unit) {
        val view = row(title, hint)
        view.findViewById<View>(R.id.settingSwitch).visibility = View.GONE
        view.setOnClickListener { onClick() }
    }

    private fun toggle(title: Int, hint: Int, value: Boolean, onChange: (Boolean) -> Unit) {
        val view = row(getString(title), getString(hint))
        val switch = view.findViewById<Switch>(R.id.settingSwitch)
        switch.isChecked = value
        switch.setOnCheckedChangeListener { _, checked -> onChange(checked) }
        view.setOnClickListener { switch.toggle() }
    }

    private fun toast(text: Int) = Toast.makeText(this, text, Toast.LENGTH_LONG).show()
}

package app.central370z.ui

import android.app.Activity
import android.content.Context
import android.content.res.Configuration
import app.central370z.prefs.Prefs
import java.util.Calendar

/** Aplica o modo dia/noite escolhido nos ajustes, independente do tema do sistema. */
abstract class BaseActivity : Activity() {
    protected lateinit var prefs: Prefs
    private var appliedNight = true

    override fun attachBaseContext(base: Context) {
        prefs = Prefs(base)
        appliedNight = wantsNight(prefs)
        val config = Configuration(base.resources.configuration)
        config.uiMode = (config.uiMode and Configuration.UI_MODE_NIGHT_MASK.inv()) or
            (if (appliedNight) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO)
        super.attachBaseContext(base.createConfigurationContext(config))
    }

    override fun onResume() {
        super.onResume()
        if (wantsNight(prefs) != appliedNight) recreate()
    }

    companion object {
        /** Automático segue o relógio da central: dia das 7h às 18h59. */
        fun wantsNight(prefs: Prefs): Boolean = when (prefs.theme) {
            Prefs.Theme.NIGHT -> true
            Prefs.Theme.DAY -> false
            Prefs.Theme.AUTO -> Calendar.getInstance().get(Calendar.HOUR_OF_DAY) !in 7..18
        }
    }
}

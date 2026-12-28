package app.central370z.prefs

import android.content.ComponentName
import android.content.Context
import android.content.SharedPreferences

/** Ajustes do app, guardados só neste aparelho. */
class Prefs(context: Context) {
    private val store: SharedPreferences =
        context.applicationContext.getSharedPreferences("central370z", Context.MODE_PRIVATE)

    enum class Theme { AUTO, DAY, NIGHT }
    enum class Slot { CARPLAY, NAVIGATION, MUSIC, PHONE }

    var autoCarPlay: Boolean
        get() = store.getBoolean("auto_carplay", false)
        set(value) = store.edit().putBoolean("auto_carplay", value).apply()

    var startupAnimation: Boolean
        get() = store.getBoolean("startup_animation", true)
        set(value) = store.edit().putBoolean("startup_animation", value).apply()

    var theme: Theme
        get() = runCatching { Theme.valueOf(store.getString("theme", null) ?: "NIGHT") }.getOrDefault(Theme.NIGHT)
        set(value) = store.edit().putString("theme", value.name).apply()

    /** Último boot em que o CarPlay foi aberto sozinho, para não abrir de novo a cada volta à tela inicial. */
    var lastAutoBoot: Int
        get() = store.getInt("last_auto_boot", -1)
        set(value) = store.edit().putInt("last_auto_boot", value).apply()

    fun app(slot: Slot): ComponentName? =
        store.getString("app_" + slot.name, null)?.let(ComponentName::unflattenFromString)

    fun setApp(slot: Slot, component: ComponentName?) {
        store.edit().apply {
            if (component == null) remove("app_" + slot.name) else putString("app_" + slot.name, component.flattenToString())
        }.apply()
    }
}

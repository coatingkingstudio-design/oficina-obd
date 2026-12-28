package app.central370z.apps

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Drawable
import app.central370z.prefs.Prefs

data class AppEntry(val label: String, val component: ComponentName, val icon: Drawable?)

/** Lista os apps instalados que têm ícone e encontra o app de CarPlay que a central já traz. */
object AppRepository {
    // Nomes dos receptores de CarPlay usados em centrais Android, em ordem de preferência.
    private val CARPLAY_HINTS = listOf("zlink", "carplay", "tlink", "autokit", "speedplay", "carletter", "carlink")

    @Suppress("DEPRECATION")
    fun launchable(context: Context): List<AppEntry> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(intent, 0)
            .filter { it.activityInfo.packageName != context.packageName }
            .map {
                AppEntry(
                    label = it.loadLabel(pm).toString(),
                    component = ComponentName(it.activityInfo.packageName, it.activityInfo.name),
                    icon = runCatching { it.loadIcon(pm) }.getOrNull()
                )
            }
            .sortedBy { it.label.lowercase() }
    }

    /** O app escolhido para o atalho, se ainda estiver instalado. */
    fun chosen(context: Context, prefs: Prefs, slot: Prefs.Slot, apps: List<AppEntry> = launchable(context)): AppEntry? {
        val saved = prefs.app(slot) ?: return null
        return apps.firstOrNull { it.component == saved }
    }

    /** App de CarPlay: o escolhido à mão ou, sem escolha, o primeiro cujo nome bate com um receptor conhecido. */
    fun carPlay(context: Context, prefs: Prefs, apps: List<AppEntry> = launchable(context)): AppEntry? {
        chosen(context, prefs, Prefs.Slot.CARPLAY, apps)?.let { return it }
        for (hint in CARPLAY_HINTS) {
            apps.firstOrNull {
                it.component.packageName.lowercase().contains(hint) || it.label.lowercase().replace(" ", "").contains(hint)
            }?.let { return it }
        }
        return null
    }

    fun launch(context: Context, component: ComponentName): Boolean = start(
        context,
        Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setComponent(component)
    )

    fun start(context: Context, intent: Intent): Boolean = try {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (_: SecurityException) {
        false
    }
}

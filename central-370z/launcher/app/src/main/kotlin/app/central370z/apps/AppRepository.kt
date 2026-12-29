package app.central370z.apps

import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Drawable
import android.os.Handler
import android.os.Looper
import android.widget.ImageView
import app.central370z.prefs.Prefs
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

data class AppEntry(val label: String, val component: ComponentName)

/**
 * Lista os apps instalados que têm ícone e encontra o app de CarPlay que a central já traz.
 * Ler nomes e ícones é lento num processador de entrada: tudo é feito fora da tela e guardado em memória.
 */
object AppRepository {
    // Nomes dos receptores de CarPlay usados em centrais Android, em ordem de preferência.
    private val CARPLAY_HINTS = listOf("zlink", "carplay", "tlink", "autokit", "speedplay", "carletter", "carlink")

    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private val icons = ConcurrentHashMap<ComponentName, Drawable>()
    @Volatile private var cache: List<AppEntry>? = null

    /** Esquece a lista, depois de instalar, remover ou atualizar um app. */
    fun invalidate() {
        cache = null
        icons.clear()
    }

    /** Entrega a lista na thread da tela. Com a lista já em memória, responde na hora. */
    fun load(context: Context, onReady: (List<AppEntry>) -> Unit) {
        cache?.let { onReady(it); return }
        val app = context.applicationContext
        worker.execute {
            val apps = cache ?: query(app).also { cache = it }
            main.post { onReady(apps) }
        }
    }

    @Suppress("DEPRECATION")
    private fun query(context: Context): List<AppEntry> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return pm.queryIntentActivities(intent, 0)
            .filter { it.activityInfo.packageName != context.packageName }
            .map { AppEntry(it.loadLabel(pm).toString(), ComponentName(it.activityInfo.packageName, it.activityInfo.name)) }
            .sortedBy { it.label.lowercase() }
    }

    /** Coloca o ícone na imagem sem travar a rolagem. */
    fun icon(view: ImageView, component: ComponentName) {
        view.tag = component
        icons[component]?.let { view.setImageDrawable(it); return }
        view.setImageDrawable(null)
        val pm = view.context.applicationContext.packageManager
        worker.execute {
            val drawable = runCatching { pm.getActivityIcon(component) }.getOrNull() ?: return@execute
            icons[component] = drawable
            // A mesma célula pode já estar mostrando outro app.
            main.post { if (view.tag == component) view.setImageDrawable(drawable) }
        }
    }

    /** O app escolhido para o atalho, se ainda estiver instalado. */
    fun chosen(prefs: Prefs, slot: Prefs.Slot, apps: List<AppEntry>): AppEntry? {
        val saved = prefs.app(slot) ?: return null
        return apps.firstOrNull { it.component == saved }
    }

    /** App de CarPlay: o escolhido à mão ou, sem escolha, o primeiro cujo nome bate com um receptor conhecido. */
    fun carPlay(prefs: Prefs, apps: List<AppEntry>): AppEntry? {
        chosen(prefs, Prefs.Slot.CARPLAY, apps)?.let { return it }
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

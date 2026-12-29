package app.central370z.ui

import android.app.Activity
import android.app.AlertDialog
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.ImageView
import android.widget.TextView
import app.central370z.R
import app.central370z.apps.AppEntry
import app.central370z.apps.AppRepository

/** Lista de apps instalados para o dono escolher o que cada atalho abre. */
object AppPicker {
    fun show(activity: Activity, title: CharSequence, allowClear: Boolean, onPick: (AppEntry?) -> Unit) {
        AppRepository.load(activity) { apps ->
            if (activity.isFinishing || activity.isDestroyed) return@load
            val adapter = object : ArrayAdapter<AppEntry>(activity, R.layout.item_pick, R.id.pickLabel, apps) {
                override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                    val view = super.getView(position, convertView, parent)
                    view.findViewById<TextView>(R.id.pickLabel).text = apps[position].label
                    AppRepository.icon(view.findViewById<ImageView>(R.id.pickIcon), apps[position].component)
                    return view
                }
            }
            val builder = AlertDialog.Builder(activity)
                .setTitle(title)
                .setAdapter(adapter) { _, which -> onPick(apps[which]) }
                .setNegativeButton(android.R.string.cancel, null)
            if (allowClear) builder.setNeutralButton(R.string.pick_auto) { _, _ -> onPick(null) }
            builder.show()
        }
    }
}

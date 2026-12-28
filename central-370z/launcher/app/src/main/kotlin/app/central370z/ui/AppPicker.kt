package app.central370z.ui

import android.app.AlertDialog
import android.content.Context
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.TextView
import app.central370z.R
import app.central370z.apps.AppEntry
import app.central370z.apps.AppRepository

/** Lista de apps instalados para o dono escolher o que cada atalho abre. */
object AppPicker {
    fun show(context: Context, title: CharSequence, allowClear: Boolean, onPick: (AppEntry?) -> Unit) {
        val apps = AppRepository.launchable(context)
        val size = (40 * context.resources.displayMetrics.density).toInt()
        val adapter = object : ArrayAdapter<AppEntry>(context, R.layout.item_pick, R.id.pickLabel, apps) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val view = super.getView(position, convertView, parent)
                val entry = apps[position]
                val label = view.findViewById<TextView>(R.id.pickLabel)
                label.text = entry.label
                val icon = entry.icon?.constantState?.newDrawable()?.mutate() ?: entry.icon
                icon?.setBounds(0, 0, size, size)
                label.setCompoundDrawablesRelative(icon, null, null, null)
                return view
            }
        }
        val builder = AlertDialog.Builder(context)
            .setTitle(title)
            .setAdapter(adapter) { _, which -> onPick(apps[which]) }
            .setNegativeButton(android.R.string.cancel, null)
        if (allowClear) builder.setNeutralButton(R.string.pick_auto) { _, _ -> onPick(null) }
        builder.show()
    }
}

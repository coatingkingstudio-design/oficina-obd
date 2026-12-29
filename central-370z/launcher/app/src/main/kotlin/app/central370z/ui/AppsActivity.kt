package app.central370z.ui

import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.widget.ArrayAdapter
import android.widget.GridView
import android.widget.ImageView
import android.widget.TextView
import android.widget.Toast
import app.central370z.R
import app.central370z.apps.AppEntry
import app.central370z.apps.AppRepository

/** Gaveta com todos os apps instalados, para o launcher servir de tela inicial completa. */
class AppsActivity : BaseActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_apps)
        findViewById<View>(R.id.appsBack).setOnClickListener { finish() }
    }

    override fun onResume() {
        super.onResume()
        AppRepository.load(this) { apps -> show(apps) }
    }

    private var shown: List<AppEntry>? = null

    private fun show(apps: List<AppEntry>) {
        if (apps === shown) return          // mesma lista: não redesenha nem perde a posição
        shown = apps
        val grid = findViewById<GridView>(R.id.appsGrid)
        grid.adapter = object : ArrayAdapter<AppEntry>(this, R.layout.item_app, R.id.appLabel, apps) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val view = super.getView(position, convertView, parent)
                view.findViewById<TextView>(R.id.appLabel).text = apps[position].label
                AppRepository.icon(view.findViewById<ImageView>(R.id.appIcon), apps[position].component)
                return view
            }
        }
        grid.setOnItemClickListener { _, _, position, _ ->
            if (!AppRepository.launch(this, apps[position].component)) {
                Toast.makeText(this, R.string.open_failed, Toast.LENGTH_SHORT).show()
            }
        }
    }
}

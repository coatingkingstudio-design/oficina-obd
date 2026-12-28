package app.central370z.status

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.os.Handler
import android.os.Looper

/**
 * Estado de rede e do Bluetooth, lido do próprio Android.
 * Um estado só vira indicador se o sistema informar; quando não informa, fica UNKNOWN e a tela não mostra nada.
 */
class ConnectionMonitor(private val context: Context, private val onChange: () -> Unit) {
    enum class Net { UNKNOWN, NONE, WIFI, CELLULAR, OTHER }
    enum class Bt { UNKNOWN, OFF, ON }

    var net: Net = Net.UNKNOWN; private set
    var bt: Bt = Bt.UNKNOWN; private set

    private val main = Handler(Looper.getMainLooper())
    private val connectivity = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    private var started = false

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onCapabilitiesChanged(network: Network, caps: NetworkCapabilities) = post(caps.toNet())
        override fun onLost(network: Network) = post(Net.NONE)
    }
    private val btReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, intent: Intent) { readBluetooth(); onChange() }
    }

    fun start() {
        if (started) return
        started = true
        readNetwork()
        readBluetooth()
        runCatching {
            if (Build.VERSION.SDK_INT >= 24) connectivity?.registerDefaultNetworkCallback(networkCallback)
        }
        val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)
        runCatching {
            if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(btReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            else context.registerReceiver(btReceiver, filter)
        }
        onChange()
    }

    fun stop() {
        if (!started) return
        started = false
        runCatching { connectivity?.unregisterNetworkCallback(networkCallback) }
        runCatching { context.unregisterReceiver(btReceiver) }
    }

    private fun post(value: Net) = main.post { if (net != value) { net = value; onChange() } }.let { }

    private fun NetworkCapabilities.toNet(): Net = when {
        hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> Net.WIFI
        hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> Net.CELLULAR
        else -> Net.OTHER
    }

    private fun readNetwork() {
        net = runCatching {
            val cm = connectivity ?: return@runCatching Net.UNKNOWN
            val caps = cm.activeNetwork?.let(cm::getNetworkCapabilities)
            caps?.toNet() ?: Net.NONE
        }.getOrDefault(Net.UNKNOWN)
    }

    private fun readBluetooth() {
        // Em algumas centrais o Bluetooth é do fabricante e o Android não enxerga: aí fica UNKNOWN.
        bt = runCatching {
            val adapter = (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter
            when {
                adapter == null -> Bt.UNKNOWN
                adapter.isEnabled -> Bt.ON
                else -> Bt.OFF
            }
        }.getOrDefault(Bt.UNKNOWN)
    }
}

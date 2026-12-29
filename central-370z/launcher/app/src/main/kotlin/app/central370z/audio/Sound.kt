package app.central370z.audio

import android.content.Context
import android.media.AudioManager
import android.media.audiofx.Equalizer
import android.media.audiofx.LoudnessEnhancer
import org.json.JSONObject

/**
 * Mesa de som: volume de mídia, grave, médio, agudo e reforço, aplicados na saída geral (sessão 0).
 * O Android não garante a sessão 0: cada central aceita ou recusa, e o som do CarPlay pode passar por fora.
 * Os efeitos duram enquanto o processo do app estiver vivo, por isso ficam num objeto e não na tela.
 */
object Sound {
    const val MAX_DB = 10
    const val MAX_BOOST_DB = 6

    private var equalizer: Equalizer? = null
    private var loudness: LoudnessEnhancer? = null

    private fun store(context: Context) = context.getSharedPreferences("sound", Context.MODE_PRIVATE)
    private fun audio(context: Context) = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    /** Aplica o que está guardado. Sem ajuste nenhum, não cria efeito e o som fica como é. */
    fun apply(context: Context) {
        val saved = store(context)
        applyEqualizer(saved.getInt("bass", 0), saved.getInt("mid", 0), saved.getInt("treble", 0))
        applyBoost(saved.getInt("boost", 0))
    }

    private fun applyEqualizer(bass: Int, mid: Int, treble: Int) {
        if (equalizer == null && bass == 0 && mid == 0 && treble == 0) return
        runCatching {
            val eq = equalizer ?: Equalizer(0, 0).also { equalizer = it }
            val (low, high) = eq.bandLevelRange.let { it[0].toInt() to it[1].toInt() }
            for (band in 0 until eq.numberOfBands) {
                val hz = eq.getCenterFreq(band.toShort()) / 1000 // vem em miliHertz
                val db = when {
                    hz <= 250 -> bass
                    hz >= 3000 -> treble
                    else -> mid
                }
                eq.setBandLevel(band.toShort(), (db * 100).coerceIn(low, high).toShort())
            }
            eq.enabled = bass != 0 || mid != 0 || treble != 0
        }.onFailure { equalizer = null }
    }

    private fun applyBoost(db: Int) {
        if (loudness == null && db == 0) return
        runCatching {
            val effect = loudness ?: LoudnessEnhancer(0).also { loudness = it }
            effect.setTargetGain(db * 100)
            effect.enabled = db != 0
        }.onFailure { loudness = null }
    }

    /** Guarda e aplica um controle da mesa. */
    fun set(context: Context, key: String, value: Int) {
        when (key) {
            "vol" -> audio(context).let {
                it.setStreamVolume(AudioManager.STREAM_MUSIC, value.coerceIn(0, it.getStreamMaxVolume(AudioManager.STREAM_MUSIC)), 0)
            }
            "bass", "mid", "treble" -> store(context).edit().putInt(key, value.coerceIn(-MAX_DB, MAX_DB)).apply()
            "boost" -> store(context).edit().putInt(key, value.coerceIn(0, MAX_BOOST_DB)).apply()
            else -> return
        }
        if (key != "vol") apply(context)
    }

    /** O que a tela mostra, inclusive se a central aceitou os efeitos. */
    fun state(context: Context): String {
        // Só para saber se a central aceita: criar o efeito desligado não muda o som.
        if (equalizer == null) runCatching { equalizer = Equalizer(0, 0) }
        if (loudness == null) runCatching { loudness = LoudnessEnhancer(0) }
        val saved = store(context)
        val manager = audio(context)
        return JSONObject()
            .put("eq", equalizer != null)
            .put("canBoost", loudness != null)
            .put("vol", manager.getStreamVolume(AudioManager.STREAM_MUSIC))
            .put("volMax", manager.getStreamMaxVolume(AudioManager.STREAM_MUSIC))
            .put("bass", saved.getInt("bass", 0))
            .put("mid", saved.getInt("mid", 0))
            .put("treble", saved.getInt("treble", 0))
            .put("boost", saved.getInt("boost", 0))
            .toString()
    }
}

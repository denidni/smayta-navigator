// SmaytaGo: GPS en segundo plano propio y libre (sustituye al plugin de pago de Transistorsoft en Android).
package io.fleetbase.navigator.location

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONArray
import org.json.JSONObject

/** Ajustes del seguimiento guardados en el teléfono, para que el servicio siga tras cerrar la app o reiniciar. */
class LocationSettings(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("smayta_location", Context.MODE_PRIVATE)

    /**
     * Las cabeceras del envío llevan el token del conductor. En el teléfono, el
     * valor de `Authorization` va cifrado con AES-GCM y una clave del Android
     * Keystore (no sale del teléfono); al leerlo se descifra. Lo demás, tal cual.
     */
    private val routing = LocationRouting(object : LocationRouting.Store {
        override fun get(key: String): String? {
            val value = prefs.getString(key, null)
            return if (key in HEADER_KEYS && value != null) openHeaders(value) else value
        }
        override fun put(values: Map<String, String>) {
            val editor = prefs.edit()
            values.forEach { (key, value) -> editor.putString(key, if (key in HEADER_KEYS) sealHeaders(value) else value) }
            if (values["routing_v2"] == "1") editor.putBoolean("enabled", false)
            check(editor.commit()) { "Could not persist location routing" }
        }
    })

    init {
        val raw = prefs.getString("pending", "[]") ?: "[]"
        val pending = try {
            val array = JSONArray(raw)
            (0 until array.length()).map { array.getJSONObject(it).toString() }
        } catch (_: Exception) { emptyList() }
        routing.migrate(prefs.getString("url", "") ?: "", pending, raw)
        // Versiones anteriores guardaban el token en claro: se cifra ahora.
        val plain = HEADER_KEYS.filter { key -> prefs.getString(key, null)?.let { hasPlainAuthorization(it) } == true }
        if (plain.isNotEmpty()) {
            val editor = prefs.edit()
            plain.forEach { key -> editor.putString(key, sealHeaders(prefs.getString(key, "{}") ?: "{}")) }
            editor.commit()
        }
    }

    /** Cierre de sesión o 401: sin destino, sin token y sin posiciones pendientes de nadie. */
    internal fun clearSession() {
        val editor = prefs.edit()
        prefs.all.keys.filter { it.startsWith("queue_v2_") }.forEach { editor.remove(it) }
        editor.putString("target_url", "").putString("target_headers", "{}")
            .putString("url", "").putString("headers", "{}").putString("pending", "[]")
            .putString("legacy_pending_quarantine", "[]")
            .putBoolean("enabled", false)
        check(editor.commit()) { "Could not clear location session" }
    }

    private fun hasPlainAuthorization(json: String) = try {
        val headers = JSONObject(json)
        headers.has(AUTH_HEADER) && !headers.optString(AUTH_HEADER).startsWith(SEALED_PREFIX)
    } catch (_: Exception) { false }

    private fun sealHeaders(json: String): String = try {
        val headers = JSONObject(json)
        val auth = headers.optString(AUTH_HEADER, "")
        if (auth.isNotEmpty() && !auth.startsWith(SEALED_PREFIX)) {
            // Sin Keystore no se guarda el token: el servidor dirá 401 y la app pedirá entrar.
            val sealed = seal(auth)
            if (sealed != null) headers.put(AUTH_HEADER, SEALED_PREFIX + sealed) else headers.remove(AUTH_HEADER)
        }
        headers.toString()
    } catch (_: Exception) { json }

    private fun openHeaders(json: String): String = try {
        val headers = JSONObject(json)
        val auth = headers.optString(AUTH_HEADER, "")
        if (auth.startsWith(SEALED_PREFIX)) {
            val plain = open(auth.removePrefix(SEALED_PREFIX))
            if (plain != null) headers.put(AUTH_HEADER, plain) else headers.remove(AUTH_HEADER)
        }
        headers.toString()
    } catch (_: Exception) { json }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    /** AES-GCM; guarda «iv:datos» en base64. Si el Keystore falla, nada. */
    private fun seal(text: String): String? = try {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val data = cipher.doFinal(text.toByteArray(Charsets.UTF_8))
        Base64.encodeToString(cipher.iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(data, Base64.NO_WRAP)
    } catch (_: Exception) { null }

    private fun open(sealed: String): String? = try {
        val parts = sealed.split(":")
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
        String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
    } catch (_: Exception) { null }

    internal fun target() = routing.current()
    internal fun configureTarget(url: String?, headers: String?) = routing.configure(url, headers)
    internal fun enqueue(target: LocationRouting.Target, body: String) = routing.enqueue(target, body)
    internal fun acknowledge(target: LocationRouting.Target, delivered: List<String>) = routing.acknowledge(target, delivered)

    var distanceFilter: Float
        get() = prefs.getFloat("distance_filter", 10f)
        set(value) = prefs.edit().putFloat("distance_filter", value).apply()

    var intervalMs: Long
        get() = prefs.getLong("interval_ms", 5000L)
        set(value) = prefs.edit().putLong("interval_ms", value).apply()

    var heartbeatMs: Long
        get() = prefs.getLong("heartbeat_ms", 60000L)
        set(value) = prefs.edit().putLong("heartbeat_ms", value).apply()

    var startOnBoot: Boolean
        get() = prefs.getBoolean("start_on_boot", true)
        set(value) = prefs.edit().putBoolean("start_on_boot", value).apply()

    var enabled: Boolean
        get() = prefs.getBoolean("enabled", false)
        set(value) { check(prefs.edit().putBoolean("enabled", value).commit()) }

    var notificationTitle: String
        get() = prefs.getString("notification_title", "SmaytaGo") ?: "SmaytaGo"
        set(value) = prefs.edit().putString("notification_title", value).apply()

    var notificationText: String
        get() = prefs.getString("notification_text", "") ?: ""
        set(value) = prefs.edit().putString("notification_text", value).apply()

    var channelName: String
        get() = prefs.getString("channel_name", "SmaytaGo") ?: "SmaytaGo"
        set(value) = prefs.edit().putString("channel_name", value).apply()

    companion object {
        private val HEADER_KEYS = setOf("target_headers", "headers")
        private const val AUTH_HEADER = "Authorization"
        private const val SEALED_PREFIX = "smayta-sealed:v1:"
        private const val KEYSTORE = "AndroidKeyStore"
        private const val KEY_ALIAS = "smayta_location_auth"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

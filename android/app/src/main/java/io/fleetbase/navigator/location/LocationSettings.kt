// SmaytaGo: GPS en segundo plano propio y libre (sustituye al plugin de pago de Transistorsoft en Android).
package io.fleetbase.navigator.location

import android.content.Context
import android.content.SharedPreferences
import org.json.JSONArray
import org.json.JSONObject

/** Ajustes del seguimiento guardados en el teléfono, para que el servicio siga tras cerrar la app o reiniciar. */
class LocationSettings(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("smayta_location", Context.MODE_PRIVATE)

    private val routing = LocationRouting(object : LocationRouting.Store {
        override fun get(key: String) = prefs.getString(key, null)
        override fun put(values: Map<String, String>) {
            val editor = prefs.edit()
            values.forEach { (key, value) -> editor.putString(key, value) }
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
    }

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

}

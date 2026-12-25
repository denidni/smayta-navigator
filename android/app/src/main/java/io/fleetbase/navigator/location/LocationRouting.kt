package io.fleetbase.navigator.location

import java.net.URLDecoder
import java.net.URLEncoder
import java.security.MessageDigest

/** Enrutamiento persistente: una cola pertenece a la URL completa, incluido el conductor. */
internal class LocationRouting(private val store: Store) {
    interface Store {
        fun get(key: String): String?
        fun put(values: Map<String, String>)
    }
    data class Target(val url: String, val headers: String)

    fun migrate(oldUrl: String, oldPending: List<String>, rawPending: String) = synchronized(lock) {
        if (store.get("routing_v2") == "1") return@synchronized
        val saved = mutableMapOf("routing_v2" to "1", "target_url" to "", "target_headers" to "{}",
            "url" to "", "headers" to "{}", "pending" to "[]")
        // Nunca activar credenciales antiguas al instalar la app común.
        if (oldUrl.isNotBlank()) saved[queueKey(oldUrl)] = encode(oldPending.takeLast(MAX_PENDING))
        saved["legacy_pending_quarantine"] = if (oldUrl.isBlank() || (oldPending.isEmpty() && rawPending != "[]")) rawPending else "[]"
        store.put(saved)
    }

    fun current(): Target = synchronized(lock) {
        Target(store.get("target_url") ?: "", store.get("target_headers") ?: "{}")
    }

    fun configure(url: String?, headers: String?) = synchronized(lock) {
        val previous = current()
        val nextUrl = url ?: previous.url
        val nextHeaders = headers ?: if (nextUrl == previous.url) previous.headers else "{}"
        store.put(mapOf("target_url" to nextUrl, "target_headers" to nextHeaders,
            "url" to nextUrl, "headers" to nextHeaders, "pending" to jsonArray(pending(nextUrl))))
    }

    fun enqueue(target: Target, body: String): List<String> = synchronized(lock) {
        val queue = (pending(target.url) + body).takeLast(MAX_PENDING)
        save(target.url, queue)
        queue
    }

    fun pending(url: String): List<String> = synchronized(lock) {
        store.get(queueKey(url))?.split('\n')?.filter { it.isNotEmpty() }?.map { URLDecoder.decode(it, "UTF-8") } ?: emptyList()
    }

    /** Retira solo el prefijo entregado; conserva posiciones añadidas por otra instancia. */
    fun acknowledge(target: Target, delivered: List<String>) = synchronized(lock) {
        val queue = pending(target.url)
        if (queue.take(delivered.size) == delivered) save(target.url, queue.drop(delivered.size))
    }

    private fun save(url: String, queue: List<String>) {
        val values = mutableMapOf(queueKey(url) to encode(queue))
        // Compatibilidad al volver al APK anterior: su cola nunca contiene otro destino.
        if (current().url == url) values["pending"] = jsonArray(queue)
        store.put(values)
    }

    companion object {
        const val MAX_PENDING = 100
        private val lock = Any()
        private fun queueKey(url: String) = "queue_v2_" + MessageDigest.getInstance("SHA-256")
            .digest(url.toByteArray(Charsets.UTF_8)).joinToString("") { "%02x".format(it) }
        private fun encode(queue: List<String>) = queue.joinToString("\n") { URLEncoder.encode(it, "UTF-8") }
        private fun jsonArray(queue: List<String>) = queue.joinToString(",", "[", "]")
    }
}

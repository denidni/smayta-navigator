package io.fleetbase.navigator.location

/** Prueba JVM sin Android, red, coordenadas ni credenciales reales. */
fun main() {
    class Memory : LocationRouting.Store {
        val values = mutableMapOf<String, String>()
        override fun get(key: String) = values[key]
        override fun put(values: Map<String, String>) { this.values.putAll(values) }
    }
    val memory = Memory()
    val routing = LocationRouting(memory)
    val es = "https://es.invalid/drivers/uno/track"
    val dz = "https://dz.invalid/drivers/dos/track"
    val es2 = "https://es.invalid/drivers/tres/track"
    routing.migrate(es, listOf("{\"old\":1}"), "[{\"old\":1}]")
    check(routing.current().url.isEmpty())
    routing.configure(dz, "{\"Authorization\":\"ficticio-dz\"}")
    val targetDz = routing.current()
    check(routing.pending(dz).isEmpty())
    check(routing.pending(es) == listOf("{\"old\":1}"))
    check(memory.get("pending") == "[]")
    routing.migrate(dz, listOf("{\"bad\":1}"), "[]")
    check(routing.pending(dz).isEmpty())
    routing.enqueue(targetDz, "{\"new\":2}")
    routing.configure(es, "{\"Authorization\":\"ficticio-es\"}")
    check(targetDz.url == dz && targetDz.headers.contains("ficticio-dz"))
    routing.acknowledge(targetDz, listOf("{\"new\":2}"))
    check(routing.pending(es) == listOf("{\"old\":1}"))
    check(memory.get("pending") == "[{\"old\":1}]")
    routing.configure(es2, null)
    check(routing.current().headers == "{}")
    check(routing.pending(es2).isEmpty())
    routing.configure(es, "{\"Authorization\":\"renovado\"}")
    val targetEs = routing.current()
    routing.enqueue(targetEs, "{\"next\":3}")
    routing.acknowledge(targetEs, listOf("{\"old\":1}"))
    check(routing.pending(es) == listOf("{\"next\":3}"))
    val reloaded = LocationRouting(memory)
    check(reloaded.pending(es) == listOf("{\"next\":3}"))
    repeat(110) { reloaded.enqueue(targetEs, "{\"index\":$it}") }
    check(reloaded.pending(es).size == 100)
    check(reloaded.pending(es).first() == "{\"index\":10}")
    println("TODO BIEN: migración, país, conductor, credenciales, confirmación y límite de cola")
}

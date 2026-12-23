// SmaytaGo: cobrar un viaje con SmaytaPay acercando los móviles.
package io.fleetbase.navigator.cobro

/**
 * El enlace de pago que se está enseñando. Solo se da con la app delante y sin
 * caducar: Android deja responder por NFC en segundo plano, así que al salir de
 * la app se calla, y al volver sigue si no ha caducado ni se ha quitado.
 */
class ShownLink {
    @Volatile private var foreground = false
    @Volatile private var url: String? = null
    @Volatile private var until: Long = 0

    /** Con la app en segundo plano queda guardado, sin enseñarse hasta volver. */
    fun show(link: String, expiresAt: Long) {
        until = expiresAt
        url = link
    }

    fun clear() {
        url = null
    }

    fun resume() {
        foreground = true
    }

    fun pause() {
        foreground = false
    }

    fun current(now: Long = System.currentTimeMillis()): String? = url?.takeIf { foreground && now < until }
}

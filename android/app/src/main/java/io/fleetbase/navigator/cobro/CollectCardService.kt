// SmaytaGo: cobrar un viaje con SmaytaPay acercando los móviles.
package io.fleetbase.navigator.cobro

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/**
 * El móvil del conductor hace de etiqueta NFC con el enlace de pago del viaje.
 * Solo responde mientras la pantalla de cobrar lo está enseñando y no ha
 * caducado; el resto del tiempo no dice nada. No lee ni guarda nada del otro
 * móvil, y no emula ninguna tarjeta de pago.
 */
class CollectCardService : HostApduService() {
    private var tag: NdefTag? = null
    private var shown: String? = null

    override fun processCommandApdu(command: ByteArray?, extras: Bundle?): ByteArray {
        val url = current() ?: return NOTHING
        if (tag == null || shown != url) {
            tag = NdefTag(url)
            shown = url
        }
        return tag!!.respond(command)
    }

    override fun onDeactivated(reason: Int) {
        tag?.reset()
    }

    companion object {
        private val NOTHING = byteArrayOf(0x6A, 0x82.toByte())

        @Volatile private var url: String? = null
        @Volatile private var until: Long = 0

        fun show(link: String, expiresAt: Long) {
            until = expiresAt
            url = link
        }

        fun clear() {
            url = null
        }

        fun current(): String? = url?.takeIf { System.currentTimeMillis() < until }
    }
}

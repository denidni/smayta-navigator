// SmaytaGo: cobrar un viaje con SmaytaPay acercando los móviles.
package io.fleetbase.navigator.cobro

/**
 * Una etiqueta NFC de solo lectura (NFC Forum Type 4) con un enlace: lo que
 * responde el móvil del conductor cuando el del cliente se acerca. Sin nada de
 * Android para poder probarla sola.
 */
class NdefTag(url: String) {
    private val file: ByteArray = ndefFile(url)
    private val container: ByteArray = byteArrayOf(
        0x00, 0x0F, // longitud de este fichero
        0x20, // versión 2.0
        0x00, MAX_READ.toByte(), // lo más que se lee de una vez
        0x00, 0x34, // lo más que se escribe de una vez (no se deja escribir)
        0x04, 0x06, // fichero NDEF:
        0xE1.toByte(), 0x04, // su nombre
        (file.size shr 8).toByte(), file.size.toByte(), // su tamaño
        0x00, 0xFF.toByte(), // se lee sin clave y no se escribe
    )
    private var opened = false
    private var selected: ByteArray? = null

    /** Respuesta a una orden del lector (ISO 7816-4). */
    fun respond(command: ByteArray?): ByteArray {
        if (command == null || command.size < 4) return WRONG
        val ins = command[1].toInt() and 0xFF
        val p1 = command[2].toInt() and 0xFF
        val p2 = command[3].toInt() and 0xFF
        if (command[0].toInt() != 0x00) return WRONG
        return when (ins) {
            0xA4 -> select(p1, command)
            0xB0 -> read((p1 shl 8) or p2, command)
            else -> WRONG
        }
    }

    /** El otro móvil se ha separado: la siguiente lectura empieza de cero. */
    fun reset() {
        opened = false
        selected = null
    }

    private fun select(p1: Int, command: ByteArray): ByteArray {
        val length = if (command.size > 4) command[4].toInt() and 0xFF else 0
        if (length == 0 || command.size < 5 + length) return NOT_FOUND
        val name = command.copyOfRange(5, 5 + length)
        if (p1 == 0x04) {
            reset()
            opened = name.contentEquals(AID)
            return if (opened) OK else NOT_FOUND
        }
        if (p1 != 0x00 || !opened) return NOT_FOUND
        selected = when {
            name.contentEquals(CONTAINER_ID) -> container
            name.contentEquals(NDEF_ID) -> file
            else -> null
        }
        return if (selected != null) OK else NOT_FOUND
    }

    private fun read(offset: Int, command: ByteArray): ByteArray {
        val from = selected ?: return NOT_FOUND
        if (offset >= from.size) return WRONG_OFFSET
        val asked = if (command.size > 4) command[4].toInt() and 0xFF else 0
        val length = minOf(if (asked == 0) MAX_READ else asked, MAX_READ, from.size - offset)
        return from.copyOfRange(offset, offset + length) + OK
    }

    companion object {
        private const val MAX_READ = 0xF0
        /** Un registro NDEF corto llega a 255 bytes, con uno para el prefijo del enlace. */
        const val MAX_URL = 254
        private const val HTTPS = "https://"
        private val AID = byteArrayOf(0xD2.toByte(), 0x76, 0x00, 0x00, 0x85.toByte(), 0x01, 0x01)
        private val CONTAINER_ID = byteArrayOf(0xE1.toByte(), 0x03)
        private val NDEF_ID = byteArrayOf(0xE1.toByte(), 0x04)
        private val OK = byteArrayOf(0x90.toByte(), 0x00)
        private val NOT_FOUND = byteArrayOf(0x6A, 0x82.toByte())
        private val WRONG_OFFSET = byteArrayOf(0x6B, 0x00)
        private val WRONG = byteArrayOf(0x6D, 0x00)

        /** Se puede enseñar: un enlace https que cabe en un registro corto. */
        fun accepts(url: String): Boolean = url.startsWith(HTTPS) && url.length > HTTPS.length && url.toByteArray(Charsets.UTF_8).size - HTTPS.length <= MAX_URL

        /** Longitud (2 bytes) y un registro de tipo «U» con el enlace. */
        private fun ndefFile(url: String): ByteArray {
            require(accepts(url)) { "Enlace no válido" }
            val rest = url.removePrefix(HTTPS).toByteArray(Charsets.UTF_8)
            val payload = byteArrayOf(0x04) + rest // 0x04 = «https://»
            val record = byteArrayOf(0xD1.toByte(), 0x01, payload.size.toByte(), 0x55) + payload
            return byteArrayOf((record.size shr 8).toByte(), record.size.toByte()) + record
        }
    }
}

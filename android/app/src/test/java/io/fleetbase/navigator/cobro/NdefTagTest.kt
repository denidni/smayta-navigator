package io.fleetbase.navigator.cobro

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Lee la etiqueta como lo hace el móvil del cliente (NFC Forum Type 4). */
class NdefTagTest {
    private val url = "https://smayta.dz/pagar/vAbCdEfGhIjKlMnOpQrStUv"
    private val ok = hex("9000")
    private val selectApp = hex("00A4040007D276000085010100")

    @Test
    fun `el cliente lee el enlace entero`() {
        assertEquals(url, readUrl(NdefTag(url), 0x3B))
        assertEquals(url, readUrl(NdefTag(url), 0xFF))
        val long = "https://smayta.dz/" + "a".repeat(244)
        assertTrue(NdefTag.accepts(long))
        assertEquals(long, readUrl(NdefTag(long), 0x3B))
    }

    @Test
    fun `sin elegir la etiqueta no se lee nada`() {
        val tag = NdefTag(url)
        assertArrayEquals(hex("6A82"), tag.respond(hex("00B0000002")))
        assertArrayEquals(hex("6A82"), tag.respond(hex("00A4000C02E104")))
        assertArrayEquals(hex("6A82"), tag.respond(hex("00A4040007A0000000031010")))
        assertArrayEquals(ok, tag.respond(selectApp))
        assertArrayEquals(hex("6A82"), tag.respond(hex("00A4000C02E105")))
        assertArrayEquals(ok, tag.respond(hex("00A4000C02E104")))
        tag.reset()
        assertArrayEquals(hex("6A82"), tag.respond(hex("00B0000002")))
    }

    @Test
    fun `no se deja escribir y aguanta órdenes raras`() {
        val tag = NdefTag(url)
        tag.respond(selectApp)
        tag.respond(hex("00A4000C02E104"))
        assertArrayEquals(hex("6D00"), tag.respond(hex("00D60000020000")))
        assertArrayEquals(hex("6D00"), tag.respond(null))
        assertArrayEquals(hex("6D00"), tag.respond(hex("00")))
        assertArrayEquals(hex("6A82"), tag.respond(hex("00A4040007D2")))
        assertArrayEquals(hex("6B00"), tag.respond(hex("00B07FFF10")))
        assertEquals(url, readUrl(tag, 0x3B))
    }

    @Test
    fun `solo enlaces https que caben`() {
        assertFalse(NdefTag.accepts("http://smayta.dz/pagar/v1"))
        assertFalse(NdefTag.accepts("https://"))
        assertFalse(NdefTag.accepts("https://smayta.dz/" + "a".repeat(250)))
    }

    private fun readUrl(tag: NdefTag, chunk: Int): String {
        assertArrayEquals(ok, tag.respond(selectApp))
        assertArrayEquals(ok, tag.respond(hex("00A4000C02E103")))
        val container = data(tag.respond(hex("00B000000F")))
        assertEquals(15, container.size)
        assertArrayEquals(hex("E104"), container.copyOfRange(9, 11))
        assertEquals(0xFF.toByte(), container[14])
        assertArrayEquals(ok, tag.respond(hex("00A4000C02E104")))
        val head = data(tag.respond(hex("00B0000002")))
        val size = ((head[0].toInt() and 0xFF) shl 8) or (head[1].toInt() and 0xFF)
        assertEquals(size + 2, ((container[11].toInt() and 0xFF) shl 8) or (container[12].toInt() and 0xFF))
        var message = ByteArray(0)
        while (message.size < size) {
            val at = message.size + 2
            message += data(tag.respond(byteArrayOf(0, 0xB0.toByte(), (at shr 8).toByte(), at.toByte(), minOf(chunk, size - message.size).toByte())))
        }
        // Un registro corto de tipo «U»: cabecera D1, tipo de 1 byte, longitud y prefijo 04 (https://).
        assertArrayEquals(hex("D101"), message.copyOfRange(0, 2))
        assertEquals(size - 4, message[2].toInt() and 0xFF)
        assertArrayEquals(hex("5504"), message.copyOfRange(3, 5))
        return "https://" + String(message, 5, message.size - 5, Charsets.UTF_8)
    }

    private fun data(answer: ByteArray): ByteArray {
        assertArrayEquals(ok, answer.copyOfRange(answer.size - 2, answer.size))
        return answer.copyOfRange(0, answer.size - 2)
    }

    private fun hex(s: String) = ByteArray(s.length / 2) { s.substring(it * 2, it * 2 + 2).toInt(16).toByte() }
}

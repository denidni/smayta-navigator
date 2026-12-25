package io.fleetbase.navigator.cobro

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** El enlace solo se da con la app delante, y al volver solo si sigue valiendo. */
class ShownLinkTest {
    private val url = "https://smayta.dz/pagar/vAbCdEfGhIjKlMnOpQrStUv"
    private val link = ShownLink()

    @Test
    fun `al salir de la app se calla y al volver sigue si no ha caducado`() {
        link.resume()
        link.show(url, 1_000)
        assertEquals(url, link.current(500))
        link.pause()
        assertNull(link.current(500))
        link.resume()
        assertEquals(url, link.current(999))
    }

    @Test
    fun `si caduca con la app en segundo plano, no vuelve`() {
        link.resume()
        link.show(url, 1_000)
        link.pause()
        link.resume()
        assertNull(link.current(1_000))
    }

    @Test
    fun `si se quita con la app en segundo plano, no vuelve`() {
        link.resume()
        link.show(url, 1_000)
        link.pause()
        link.clear()
        link.resume()
        assertNull(link.current(500))
    }

    @Test
    fun `si llega tarde, con la app en segundo plano, espera a volver`() {
        link.show(url, 1_000)
        assertNull(link.current(500))
        link.resume()
        link.pause()
        link.show(url, 2_000)
        assertNull(link.current(500))
        link.resume()
        assertEquals(url, link.current(500))
    }
}

// SmaytaGo: cobrar un viaje con SmaytaPay acercando los móviles.
package io.fleetbase.navigator.cobro

import android.app.Activity
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.nfc.NfcAdapter
import android.nfc.cardemulation.CardEmulation
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.UiThreadUtil

/** Módulo nativo `SmaytaCollect` que usa la pantalla de cobrar (src/utils/smayta-nfc.ts). */
class CollectModule(private val reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext), LifecycleEventListener {
    private val service = ComponentName(reactContext, CollectCardService::class.java)

    init {
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = NAME

    /** Si este móvil puede hacer de etiqueta NFC y si tiene el NFC encendido. */
    @ReactMethod
    fun getState(promise: Promise) {
        val adapter = adapter()
        promise.resolve(
            Arguments.createMap().apply {
                putBoolean("supported", adapter != null)
                putBoolean("enabled", adapter?.isEnabled == true)
            }
        )
    }

    /** Enseña el enlace por NFC hasta `expiresAt` (milisegundos). */
    @ReactMethod
    fun start(url: String, expiresAt: Double, promise: Promise) {
        if (!NdefTag.accepts(url)) {
            promise.reject("invalid_url", "Invalid URL")
            return
        }
        if (adapter() == null) {
            promise.resolve(false)
            return
        }
        CollectCardService.show(url, expiresAt.toLong())
        UiThreadUtil.runOnUiThread {
            reactContext.currentActivity?.let { prefer(it) }
            promise.resolve(true)
        }
    }

    @ReactMethod
    fun stop(promise: Promise) {
        CollectCardService.clear()
        UiThreadUtil.runOnUiThread {
            reactContext.currentActivity?.let { release(it) }
            promise.resolve(null)
        }
    }

    /** Abre los ajustes de NFC del móvil para encenderlo. */
    @ReactMethod
    fun openSettings(promise: Promise) {
        try {
            reactContext.startActivity(Intent(Settings.ACTION_NFC_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            promise.resolve(true)
        } catch (e: Exception) {
            promise.resolve(false)
        }
    }

    // Android quita la preferencia al salir de la app: se vuelve a pedir al entrar.
    override fun onHostResume() {
        if (CollectCardService.current() != null) reactContext.currentActivity?.let { prefer(it) }
    }

    override fun onHostPause() {
        if (CollectCardService.current() != null) reactContext.currentActivity?.let { release(it) }
    }

    override fun onHostDestroy() = CollectCardService.clear()

    override fun invalidate() {
        CollectCardService.clear()
        reactContext.removeLifecycleEventListener(this)
        super.invalidate()
    }

    private fun adapter(): NfcAdapter? =
        if (reactContext.packageManager.hasSystemFeature(PackageManager.FEATURE_NFC_HOST_CARD_EMULATION)) NfcAdapter.getDefaultAdapter(reactContext) else null

    /** Con la pantalla abierta, responde esta app aunque haya otra con etiquetas, y el móvil no lee: solo se deja leer. */
    private fun prefer(activity: Activity) {
        val adapter = adapter() ?: return
        try {
            CardEmulation.getInstance(adapter).setPreferredService(activity, service)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                adapter.setDiscoveryTechnology(activity, NfcAdapter.FLAG_READER_DISABLE, NfcAdapter.FLAG_LISTEN_KEEP)
            }
        } catch (_: RuntimeException) {
            // La pantalla ya no está delante, o el fabricante no lo permite: queda el QR.
        }
    }

    private fun release(activity: Activity) {
        val adapter = adapter() ?: return
        try {
            CardEmulation.getInstance(adapter).unsetPreferredService(activity)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) adapter.resetDiscoveryTechnology(activity)
        } catch (_: RuntimeException) {
            // La pantalla ya no está delante: Android ya lo ha quitado.
        }
    }

    companion object {
        const val NAME = "SmaytaCollect"
    }
}

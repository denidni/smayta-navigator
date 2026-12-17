package io.fleetbase.navigator

import android.net.Uri
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File

class IdentityOcrPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(IdentityOcrModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

private class IdentityOcrModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)

    override fun getName() = "SmaytaIdentityOcr"

    @ReactMethod
    fun readSnapshot(path: String, promise: Promise) {
        try {
            val file = File(path).canonicalFile
            require(file.parentFile == context.cacheDir.canonicalFile && file.isFile)
            val image = InputImage.fromFilePath(context, Uri.fromFile(file))
            reader.process(image)
                .addOnSuccessListener { result ->
                    promise.resolve(result.textBlocks.flatMap { it.lines }.joinToString("\n") { it.text })
                }
                .addOnFailureListener { promise.reject("IDENTITY_OCR", "Could not read the camera preview") }
        } catch (_: Exception) {
            promise.reject("IDENTITY_OCR", "Could not read the camera preview")
        }
    }

    override fun invalidate() {
        reader.close()
        super.invalidate()
    }
}

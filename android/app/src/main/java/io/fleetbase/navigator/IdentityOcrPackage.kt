package io.fleetbase.navigator

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import android.util.Log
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

    private fun cacheFile(path: String): File {
        val file = File(path).canonicalFile
        require(file.parentFile == context.cacheDir.canonicalFile && file.isFile)
        return file
    }

    @ReactMethod
    fun readSnapshot(path: String, promise: Promise) {
        try {
            val full = BitmapFactory.decodeFile(cacheFile(path).path) ?: throw IllegalArgumentException()
            val width = (full.width * .94).toInt().coerceAtLeast(1)
            val height = (width / 1.30).toInt().coerceIn(1, full.height)
            val crop = Bitmap.createBitmap(full, (full.width - width) / 2, (full.height - height) / 2, width, height)
            reader.process(InputImage.fromBitmap(crop, 0))
                .addOnSuccessListener { result ->
                    promise.resolve(result.textBlocks.flatMap { it.lines }.joinToString("\n") { it.text })
                }
                .addOnFailureListener { promise.reject("IDENTITY_OCR", "Could not read the camera preview") }
                .addOnCompleteListener {
                    if (crop !== full) crop.recycle()
                    full.recycle()
                }
        } catch (_: Exception) {
            promise.reject("IDENTITY_OCR", "Could not read the camera preview")
        }
    }

    @ReactMethod
    fun photoThumbnail(path: String, promise: Promise) {
        try {
            val file = cacheFile(path)
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            val largest = maxOf(bounds.outWidth, bounds.outHeight)
            require(largest > 0)
            var sample = 1
            while (largest / sample > 320) sample *= 2
            val bitmap = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: throw IllegalArgumentException()
            try {
                val rgba = ByteArray(bitmap.width * bitmap.height * 4)
                val row = IntArray(bitmap.width)
                var index = 0
                for (y in 0 until bitmap.height) {
                    bitmap.getPixels(row, 0, bitmap.width, 0, y, bitmap.width, 1)
                    for (color in row) {
                        rgba[index++] = (color shr 16).toByte()
                        rgba[index++] = (color shr 8).toByte()
                        rgba[index++] = color.toByte()
                        rgba[index++] = (-1).toByte()
                    }
                }
                promise.resolve(com.facebook.react.bridge.Arguments.createMap().apply {
                    putInt("width", bitmap.width)
                    putInt("height", bitmap.height)
                    putString("rgba", Base64.encodeToString(rgba, Base64.NO_WRAP))
                })
            } finally {
                bitmap.recycle()
            }
        } catch (_: Exception) {
            promise.reject("IDENTITY_PHOTO", "Could not inspect the captured image")
        }
    }

    @ReactMethod
    fun cropDocument(path: String, passport: Boolean, promise: Promise) {
        var target: File? = null
        try {
            val source = cacheFile(path)
            val output = File.createTempFile("smayta-document-", ".jpg", context.cacheDir)
            target = output
            if (!IdentityDocumentCrop.write(source, output, passport)) {
                Log.d("SmaytaIdentityCrop", "No document outline")
                output.delete()
                promise.resolve(null)
                return
            }
            val image = InputImage.fromFilePath(context, Uri.fromFile(output))
            reader.process(image)
                .addOnSuccessListener { result ->
                    Log.d("SmaytaIdentityCrop", "Document outline processed")
                    promise.resolve(com.facebook.react.bridge.Arguments.createMap().apply {
                        putString("path", output.path)
                        putString("text", result.textBlocks.flatMap { it.lines }.joinToString("\n") { it.text })
                    })
                }
                .addOnFailureListener {
                    output.delete()
                    promise.resolve(null)
                }
        } catch (_: Exception) {
            target?.delete()
            promise.resolve(null)
        } catch (_: LinkageError) {
            target?.delete()
            promise.resolve(null)
        }
    }

    override fun invalidate() {
        reader.close()
        super.invalidate()
    }
}

package io.fleetbase.navigator

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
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
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.face.FaceLandmark
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.File
import kotlin.math.abs

class IdentityOcrPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> =
        listOf(IdentityOcrModule(context))

    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> =
        emptyList()
}

private class IdentityOcrModule(private val context: ReactApplicationContext) :
    ReactContextBaseJavaModule(context) {
    private val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
    private val faceDetector = lazy {
        FaceDetection.getClient(FaceDetectorOptions.Builder()
            .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
            .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
            .build())
    }

    override fun getName() = "SmaytaIdentityOcr"

    private fun cacheFile(path: String): File {
        val file = File(path).canonicalFile
        require(file.parentFile == context.cacheDir.canonicalFile && file.isFile)
        return file
    }

    @ReactMethod
    fun readFacePose(path: String, promise: Promise) {
        try {
            val image = InputImage.fromFilePath(context, Uri.fromFile(cacheFile(path)))
            faceDetector.value.process(image)
                .addOnSuccessListener { faces ->
                    val face = faces.singleOrNull()
                    val bounds = face?.boundingBox
                    if (face == null || bounds == null || bounds.width() < image.width * .15 ||
                        bounds.height() < image.height * .12 || bounds.exactCenterX() !in 0f..image.width.toFloat() ||
                        bounds.exactCenterY() !in 0f..image.height.toFloat() || abs(face.headEulerAngleZ) > 28) {
                        promise.resolve(null)
                    } else {
                        // Durante un giro lateral el borde aparente y el centro de la cara se desplazan.
                        // El encuadre estricto se comprueba al inicio y antes del disparo.
                        val centered = bounds.left >= image.width * .06 && bounds.right <= image.width * .94 &&
                            bounds.top >= image.height * .08 && bounds.bottom <= image.height * .92 &&
                            abs(bounds.exactCenterX() / image.width - .5) <= .20 &&
                            abs(bounds.exactCenterY() / image.height - .5) <= .22
                        val size = bounds.width().toDouble() / image.width
                        // Posición de la nariz respecto a los ojos, en la imagen tal como la ve la persona:
                        // da el sentido del giro sin depender del signo de los ángulos de ML Kit.
                        val nose = face.getLandmark(FaceLandmark.NOSE_BASE)?.position
                        val leftEye = face.getLandmark(FaceLandmark.LEFT_EYE)?.position
                        val rightEye = face.getLandmark(FaceLandmark.RIGHT_EYE)?.position
                        val eyes = if (leftEye != null && rightEye != null) abs(rightEye.x - leftEye.x).toDouble() else 0.0
                        Log.d("SmaytaIdentityFace", "yaw=${face.headEulerAngleY} pitch=${face.headEulerAngleX} size=$size centered=$centered")
                        promise.resolve(com.facebook.react.bridge.Arguments.createMap().apply {
                            putDouble("yaw", face.headEulerAngleY.toDouble())
                            putDouble("pitch", face.headEulerAngleX.toDouble())
                            putBoolean("centered", centered)
                            putDouble("size", size)
                            if (nose != null && leftEye != null && rightEye != null && eyes > 1) {
                                putDouble("noseX", (nose.x - (leftEye.x + rightEye.x) / 2) / eyes)
                                putDouble("noseY", (nose.y - (leftEye.y + rightEye.y) / 2) / eyes)
                            }
                        })
                    }
                }
                .addOnFailureListener { promise.reject("IDENTITY_POSE", "Could not check the face position") }
        } catch (_: Exception) {
            promise.reject("IDENTITY_POSE", "Could not check the face position")
        }
    }

    @ReactMethod
    fun photoHasFace(path: String, promise: Promise) {
        try {
            val image = InputImage.fromFilePath(context, Uri.fromFile(cacheFile(path)))
            faceDetector.value.process(image)
                .addOnSuccessListener { faces ->
                    val bounds = faces.singleOrNull()?.boundingBox
                    promise.resolve(bounds != null && bounds.width() >= image.width * .15 && bounds.height() >= image.height * .15)
                }
                .addOnFailureListener { promise.reject("IDENTITY_POSE", "Could not check the captured image") }
        } catch (_: Exception) {
            promise.reject("IDENTITY_POSE", "Could not check the captured image")
        }
    }

    /** Inclinación del documento en una imagen de la vista previa (ver IdentityDocumentCrop.tilt). */
    /** Como documentTilt, pero solo en la zona del marco (fracciones del ancho y del alto). */
    @ReactMethod
    fun documentTiltRegion(path: String, passport: Boolean, left: Double, top: Double, width: Double, height: Double, promise: Promise) {
        var region: File? = null
        try {
            val full = BitmapFactory.decodeFile(cacheFile(path).path) ?: throw IllegalArgumentException()
            try {
                val x = (full.width * left).toInt().coerceIn(0, full.width - 1)
                val y = (full.height * top).toInt().coerceIn(0, full.height - 1)
                val w = (full.width * width).toInt().coerceIn(1, full.width - x)
                val h = (full.height * height).toInt().coerceIn(1, full.height - y)
                region = writeCrop(full, x, y, w, h, "smayta-tilt-")?.let { File(it) }
            } finally {
                full.recycle()
            }
            val tilt = region?.let { IdentityDocumentCrop.tilt(it, passport) }
            if (tilt == null) promise.resolve(null) else promise.resolve(tilt)
        } catch (_: Exception) {
            promise.resolve(null)
        } catch (_: LinkageError) {
            promise.resolve(null)
        } finally {
            region?.delete()
        }
    }

    @ReactMethod
    fun documentTilt(path: String, passport: Boolean, promise: Promise) {
        try {
            val tilt = IdentityDocumentCrop.tilt(cacheFile(path), passport)
            if (tilt == null) promise.resolve(null) else promise.resolve(tilt)
        } catch (_: Exception) {
            promise.resolve(null)
        } catch (_: LinkageError) {
            promise.resolve(null)
        }
    }

    /** Recorta el retrato (la cara con margen) de la foto del documento. null si no hay una sola cara. */
    @ReactMethod
    fun cropPortrait(path: String, promise: Promise) {
        try {
            val file = cacheFile(path)
            val image = InputImage.fromFilePath(context, Uri.fromFile(file))
            faceDetector.value.process(image)
                .addOnSuccessListener { faces ->
                    val bounds = faces.maxByOrNull { it.boundingBox.width() }?.boundingBox
                    if (bounds == null) {
                        promise.resolve(null)
                        return@addOnSuccessListener
                    }
                    val full = BitmapFactory.decodeFile(file.path)
                    if (full == null) {
                        promise.resolve(null)
                        return@addOnSuccessListener
                    }
                    try {
                        // La imagen guardada ya va derecha (recortada o reducida por la app).
                        val marginX = (bounds.width() * .35).toInt()
                        val left = (bounds.left - marginX).coerceAtLeast(0)
                        val top = (bounds.top - (bounds.height() * .45).toInt()).coerceAtLeast(0)
                        val right = (bounds.right + marginX).coerceAtMost(full.width)
                        val bottom = (bounds.bottom + (bounds.height() * .35).toInt()).coerceAtMost(full.height)
                        promise.resolve(writeCrop(full, left, top, right - left, bottom - top, "smayta-portrait-"))
                    } finally {
                        full.recycle()
                    }
                }
                .addOnFailureListener { promise.resolve(null) }
        } catch (_: Exception) {
            promise.resolve(null)
        }
    }

    /**
     * Deja la foto de la cámara derecha y en un JPEG normal: la cámara la guarda
     * tumbada con la orientación en el EXIF, y ni los recortes (que leen los
     * píxeles tal cual) ni el servidor deben depender de eso. Lado mayor como
     * mucho `maxSide`. Devuelve la ruta del JPEG nuevo, o null si no se puede abrir.
     */
    @ReactMethod
    fun normalizePhoto(path: String, maxSide: Double, promise: Promise) {
        try {
            val file = cacheFile(path)
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            val longest = maxOf(bounds.outWidth, bounds.outHeight)
            if (longest <= 0) throw IllegalArgumentException()
            var sample = 1
            while (longest / (sample * 2) >= maxSide) sample *= 2
            val decoded = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample })
                ?: throw IllegalArgumentException()
            val degrees = when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                else -> 0f
            }
            val scale = minOf(1.0, maxSide / maxOf(decoded.width, decoded.height)).toFloat()
            val matrix = Matrix().apply {
                postScale(scale, scale)
                postRotate(degrees)
            }
            val upright = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            if (upright !== decoded) decoded.recycle()
            val output = File.createTempFile("smayta-photo-", ".jpg", context.cacheDir)
            try {
                output.outputStream().use { upright.compress(Bitmap.CompressFormat.JPEG, 90, it) }
            } finally {
                upright.recycle()
            }
            promise.resolve(output.path)
        } catch (_: Exception) {
            promise.resolve(null)
        } catch (_: OutOfMemoryError) {
            promise.resolve(null)
        }
    }

    /** Recorta una zona de la foto, en fracciones del ancho y del alto (la firma del documento). */
    @ReactMethod
    fun cropRegion(path: String, left: Double, top: Double, width: Double, height: Double, promise: Promise) {
        try {
            val full = BitmapFactory.decodeFile(cacheFile(path).path) ?: throw IllegalArgumentException()
            try {
                val x = (full.width * left).toInt().coerceIn(0, full.width - 1)
                val y = (full.height * top).toInt().coerceIn(0, full.height - 1)
                val w = (full.width * width).toInt().coerceIn(1, full.width - x)
                val h = (full.height * height).toInt().coerceIn(1, full.height - y)
                promise.resolve(writeCrop(full, x, y, w, h, "smayta-region-"))
            } finally {
                full.recycle()
            }
        } catch (_: Exception) {
            promise.resolve(null)
        }
    }

    private fun writeCrop(full: Bitmap, x: Int, y: Int, width: Int, height: Int, prefix: String): String? {
        if (width < 16 || height < 16) return null
        val crop = Bitmap.createBitmap(full, x, y, width, height)
        val output = File.createTempFile(prefix, ".jpg", context.cacheDir)
        try {
            output.outputStream().use { crop.compress(Bitmap.CompressFormat.JPEG, 92, it) }
            return output.path
        } catch (e: Exception) {
            output.delete()
            throw e
        } finally {
            if (crop !== full) crop.recycle()
        }
    }

    /**
     * Lee el texto de una zona de la vista previa, en fracciones del ancho y del alto:
     * la del marco que ve la persona, que en la captura guiada no está en el centro.
     */
    @ReactMethod
    fun readSnapshotRegion(path: String, left: Double, top: Double, width: Double, height: Double, promise: Promise) {
        try {
            val full = BitmapFactory.decodeFile(cacheFile(path).path) ?: throw IllegalArgumentException()
            val x = (full.width * left).toInt().coerceIn(0, full.width - 1)
            val y = (full.height * top).toInt().coerceIn(0, full.height - 1)
            val w = (full.width * width).toInt().coerceIn(1, full.width - x)
            val h = (full.height * height).toInt().coerceIn(1, full.height - y)
            val crop = Bitmap.createBitmap(full, x, y, w, h)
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
        if (faceDetector.isInitialized()) faceDetector.value.close()
        super.invalidate()
    }
}

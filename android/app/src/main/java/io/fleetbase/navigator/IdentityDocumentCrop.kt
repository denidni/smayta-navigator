package io.fleetbase.navigator

import org.opencv.android.OpenCVLoader
import org.opencv.core.Core
import org.opencv.core.Mat
import org.opencv.core.MatOfInt
import org.opencv.core.MatOfPoint
import org.opencv.core.MatOfPoint2f
import org.opencv.core.Point
import org.opencv.core.Size
import org.opencv.imgcodecs.Imgcodecs
import org.opencv.imgproc.Imgproc
import java.io.File
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Reencuadra un contorno de cuatro esquinas cercano al centro de la captura. */
internal object IdentityDocumentCrop {
    private val ready by lazy { OpenCVLoader.initLocal() }

    fun write(source: File, output: File, passport: Boolean): Boolean {
        if (!ready) return false
        val image = Imgcodecs.imread(source.path, Imgcodecs.IMREAD_COLOR)
        try {
            val corners = find(image, passport) ?: return false
            return straighten(image, corners, output)
        } finally {
            image.release()
        }
    }

    /**
     * Inclinación del documento sobre su eje vertical: diferencia entre el borde
     * derecho y el izquierdo respecto a su media (positiva si el derecho se ve
     * más largo, es decir, más cerca de la cámara). null sin contorno.
     */
    fun tilt(source: File, passport: Boolean): Double? {
        if (!ready) return null
        val image = Imgcodecs.imread(source.path, Imgcodecs.IMREAD_COLOR)
        try {
            val (tl, tr, br, bl) = find(image, passport) ?: return null
            val left = distance(tl, bl)
            val right = distance(tr, br)
            return (right - left) / ((right + left) / 2)
        } finally {
            image.release()
        }
    }

    /** Las cuatro esquinas (arriba-izquierda, arriba-derecha, abajo-derecha, abajo-izquierda) en la imagen original. */
    private fun find(image: Mat, passport: Boolean): List<Point>? {
        val small = Mat()
        val gray = Mat()
        val edges = Mat()
        val colorChannel = Mat()
        val hierarchy = Mat()
        val kernel = Imgproc.getStructuringElement(Imgproc.MORPH_RECT, Size(7.0, 7.0))
        val contours = ArrayList<MatOfPoint>()
        try {
            if (image.empty()) return null
            val scale = min(1.0, 900.0 / max(image.cols(), image.rows()))
            Imgproc.resize(image, small, Size(image.cols() * scale, image.rows() * scale), 0.0, 0.0, Imgproc.INTER_AREA)
            Imgproc.cvtColor(small, gray, Imgproc.COLOR_BGR2GRAY)
            Imgproc.GaussianBlur(gray, gray, Size(5.0, 5.0), 0.0)
            val target = if (passport) 1.42 else 1.59
            val guideArea = small.cols().toDouble() * small.rows()
            val center = Point(small.cols() / 2.0, small.rows() / 2.0)
            val candidates = (0..4).flatMap { mode ->
                when (mode) {
                    0 -> Imgproc.Canny(gray, edges, 30.0, 100.0)
                    1 -> Imgproc.Canny(gray, edges, 15.0, 50.0)
                    2 -> Imgproc.threshold(gray, edges, 0.0, 255.0, Imgproc.THRESH_BINARY or Imgproc.THRESH_OTSU)
                    3 -> Imgproc.adaptiveThreshold(gray, edges, 255.0, Imgproc.ADAPTIVE_THRESH_GAUSSIAN_C, Imgproc.THRESH_BINARY_INV, 31, 5.0)
                    else -> {
                        Core.extractChannel(small, colorChannel, 2)
                        Imgproc.GaussianBlur(colorChannel, colorChannel, Size(5.0, 5.0), 0.0)
                        Imgproc.Canny(colorChannel, edges, 20.0, 65.0)
                    }
                }
                Imgproc.morphologyEx(edges, edges, Imgproc.MORPH_CLOSE, kernel)
                Imgproc.findContours(edges, contours, hierarchy, Imgproc.RETR_LIST, Imgproc.CHAIN_APPROX_SIMPLE)
                val found = contours
                    .filter { abs(Imgproc.contourArea(it)) / guideArea in 0.035..0.85 }
                    .sortedByDescending { abs(Imgproc.contourArea(it)) }
                    .take(32)
                    .mapNotNull { candidate(it, center, target) }
                contours.forEach { it.release() }
                contours.clear()
                found
            }
            val best = candidates
                .minByOrNull { it.first }?.second ?: return null
            return best.map { Point(it.x / scale, it.y / scale) }
        } finally {
            contours.forEach { it.release() }
            listOf(small, gray, edges, colorChannel, hierarchy, kernel).forEach { it.release() }
        }
    }

    private fun candidate(contour: MatOfPoint, center: Point, target: Double): Pair<Double, List<Point>>? {
        val curve = MatOfPoint2f(*contour.toArray())
        val polygon = MatOfPoint2f()
        val quad = MatOfPoint()
        try {
            val perimeter = Imgproc.arcLength(curve, true)
            for (factor in listOf(.018, .028, .042)) {
                Imgproc.approxPolyDP(curve, polygon, perimeter * factor, true)
                val points = polygon.toArray()
                if (points.size != 4) continue
                quad.fromArray(*points)
                if (Imgproc.isContourConvex(quad)) score(points, center, target)?.let { return it }
            }
            val rectangle = Imgproc.minAreaRect(curve)
            val rectangleArea = rectangle.size.area()
            val fill = abs(Imgproc.contourArea(contour)) / rectangleArea
            if (fill !in 0.76..1.0) return null
            val bounds = Array(4) { Point() }
            rectangle.points(bounds)
            return score(bounds, center, target)?.let { (value, corners) -> (value + .12) to corners }
        } finally {
            curve.release()
            polygon.release()
            quad.release()
        }
    }

    private fun score(points: Array<Point>, center: Point, target: Double): Pair<Double, List<Point>>? {
        val ordered = points.sortedBy { it.y }
        val top = ordered.take(2).sortedBy { it.x }
        val bottom = ordered.takeLast(2).sortedBy { it.x }
        val (tl, tr) = top
        val (bl, br) = bottom
        val width = (distance(tl, tr) + distance(bl, br)) / 2
        val height = (distance(tl, bl) + distance(tr, br)) / 2
        if (height <= 0) return null
        val ratio = width / height
        val dx = abs(points.map { it.x }.average() - center.x) / (center.x * 2)
        val dy = abs(points.map { it.y }.average() - center.y) / (center.y * 2)
        val deviation = abs(ratio / target - 1)
        if (deviation > 0.30 || dx > .20 || dy > .20) return null
        return (2 * deviation + dx + dy) to listOf(tl, tr, br, bl)
    }

    private fun distance(a: Point, b: Point) = hypot(a.x - b.x, a.y - b.y)

    private fun straighten(image: Mat, corners: List<Point>, output: File): Boolean {
        val (tl, tr, br, bl) = corners
        val w = max(distance(tl, tr), distance(bl, br))
        val h = max(distance(tl, bl), distance(tr, br))
        val limit = min(1.0, 1800 / max(w, h))
        val width = (w * limit).roundToInt()
        val height = (h * limit).roundToInt()
        if (width < 400 || height < 220) return false
        // Un pequeño margen conserva la zona legible cerca de bordes redondeados.
        val margin = (width * .012).roundToInt()
        val source = MatOfPoint2f(*corners.toTypedArray())
        val target = MatOfPoint2f(
            Point(margin.toDouble(), margin.toDouble()), Point((width + margin - 1).toDouble(), margin.toDouble()),
            Point((width + margin - 1).toDouble(), (height + margin - 1).toDouble()), Point(margin.toDouble(), (height + margin - 1).toDouble())
        )
        val perspective = Imgproc.getPerspectiveTransform(source, target)
        val result = Mat()
        val jpeg = MatOfInt(Imgcodecs.IMWRITE_JPEG_QUALITY, 92)
        try {
            val size = Size((width + 2 * margin).toDouble(), (height + 2 * margin).toDouble())
            Imgproc.warpPerspective(image, result, perspective, size, Imgproc.INTER_LINEAR, Core.BORDER_REPLICATE)
            return Imgcodecs.imwrite(output.path, result, jpeg)
        } finally {
            listOf(source, target, perspective, result, jpeg).forEach { it.release() }
        }
    }
}

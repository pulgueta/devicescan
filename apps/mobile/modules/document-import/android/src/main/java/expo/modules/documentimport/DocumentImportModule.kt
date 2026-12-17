package expo.modules.documentimport

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.ImageDecoder
import android.graphics.pdf.PdfRenderer
import android.os.Build
import android.os.ParcelFileDescriptor
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.math.min
import kotlin.math.sqrt

class DocumentImportModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("DocumentImport")

    // Expo runs these functions on the module queue, not on the main thread.
    AsyncFunction("pdfInfo") { path: String, promise: Promise ->
      complete(promise) {
        try {
          openPDF(path).use { mapOf("pageCount" to it.pageCount, "isLocked" to false) }
        } catch (_: SecurityException) {
          mapOf("pageCount" to 0, "isLocked" to true)
        }
      }
    }

    AsyncFunction("renderPdfPage") { path: String, index: Int, outPath: String, promise: Promise ->
      complete(promise) {
        openPDF(path).use { pdf ->
          pdf.openPage(index).use { page ->
            // PdfRenderer supplies the page size in points. Use its default
            // transform for /Rotate and the crop box. Check both on a device.
            val (width, height) = size(page.width, page.height, 300.0 / 72)
            val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            try {
              bitmap.eraseColor(Color.WHITE)
              page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              writeJPEG(bitmap, outPath)
            } finally {
              bitmap.recycle()
            }
          }
        }
      }
    }

    AsyncFunction("convertToJpeg") { path: String, outPath: String, promise: Promise ->
      complete(promise) {
        if (Build.VERSION.SDK_INT < 28) throw ImportError("unsupported")
        val source = ImageDecoder.createSource(File(path))
        // ImageDecoder applies the orientation of the image.
        val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
          val width = info.size.width
          val height = info.size.height
          if (width.toLong() * height > 64_000_000L) throw ImportError("too-large")
          val (w, h) = size(width, height, 1.0)
          decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
          decoder.setTargetSize(w, h)
        }
        try {
          writeJPEG(bitmap, outPath)
        } finally {
          bitmap.recycle()
        }
      }
    }
  }
}

private class ImportError(val code: String) : Exception()

private fun complete(promise: Promise, work: () -> Map<String, Any>) {
  try {
    promise.resolve(work())
  } catch (error: ImportError) {
    promise.reject(error.code, "The app cannot read the file.", error)
  } catch (error: SecurityException) {
    promise.reject("locked", "The PDF has a password.", error)
  } catch (error: OutOfMemoryError) {
    promise.reject("too-large", "The image is too large.", error)
  } catch (error: Exception) {
    promise.reject("unsupported", "The app cannot read the file.", error)
  }
}

private fun openPDF(path: String): PdfRenderer {
  val file = ParcelFileDescriptor.open(File(path), ParcelFileDescriptor.MODE_READ_ONLY)
  try {
    // The renderer closes the file only if its constructor succeeds.
    return PdfRenderer(file)
  } catch (error: Throwable) {
    file.close()
    throw error
  }
}

private const val MAX_PIXELS = 16_000_000L

private fun size(width: Int, height: Int, scale: Double): Pair<Int, Int> {
  if (width <= 0 || height <= 0) throw ImportError("unsupported")
  val factor = min(scale, sqrt(MAX_PIXELS.toDouble() / (width.toLong() * height)))
  val w = (width * factor).toInt().coerceAtLeast(1)
  val h = (height * factor).toInt().coerceAtLeast(1)
  if (w.toLong() * h > MAX_PIXELS) throw ImportError("too-large")
  return w to h
}

private fun writeJPEG(bitmap: Bitmap, path: String): Map<String, Int> {
  if (bitmap.width.toLong() * bitmap.height > MAX_PIXELS) throw ImportError("too-large")
  File(path).outputStream().use { output ->
    if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 95, output)) throw ImportError("unsupported")
  }
  return mapOf("width" to bitmap.width, "height" to bitmap.height)
}

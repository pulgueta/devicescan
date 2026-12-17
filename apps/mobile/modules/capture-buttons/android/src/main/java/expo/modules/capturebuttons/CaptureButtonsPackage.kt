package expo.modules.capturebuttons

import android.content.Context
import android.view.KeyEvent
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityHandler

class CaptureButtonsPackage : Package {
  override fun createReactActivityHandlers(activityContext: Context): List<ReactActivityHandler> =
    listOf(VolumeKeys)
}

private object VolumeKeys : ReactActivityHandler {
  private fun buttons(keyCode: Int): CaptureButtonsModule? = when (keyCode) {
    KeyEvent.KEYCODE_VOLUME_UP, KeyEvent.KEYCODE_VOLUME_DOWN -> CaptureButtonsModule.active
    else -> null
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
    val module = buttons(keyCode) ?: return false
    if (event?.repeatCount == 0) module.sendEvent("onCapturePress")
    return true
  }

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean = buttons(keyCode) != null

  override fun onKeyLongPress(keyCode: Int, event: KeyEvent?): Boolean = buttons(keyCode) != null
}

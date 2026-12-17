package expo.modules.capturebuttons

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicReference

class CaptureButtonsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CaptureButtons")
    Events("onCapturePress")

    Function("setActive") { active: Boolean ->
      if (active) {
        current.set(this@CaptureButtonsModule)
      } else {
        deactivate()
      }
    }

    OnDestroy { deactivate() }
  }

  private fun deactivate() {
    // A previous module must not disable the new one after a reload.
    current.compareAndSet(this, null)
  }

  companion object {
    // The JS thread sets the module. The activity reads it on the UI thread.
    private val current = AtomicReference<CaptureButtonsModule?>()
    internal val active: CaptureButtonsModule? get() = current.get()
  }
}

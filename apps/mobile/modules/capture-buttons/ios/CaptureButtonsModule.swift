import AVKit
import ExpoModulesCore
import UIKit

public final class CaptureButtonsModule: Module {
  @MainActor private var interaction: UIInteraction?

  public func definition() -> ModuleDefinition {
    Name("CaptureButtons")
    Events("onCapturePress")

    Function("setActive") { (active: Bool) in
      if #available(iOS 17.2, *) {
        DispatchQueue.main.async {
          if active {
            self.addInteraction()
          } else {
            self.removeInteraction()
          }
        }
      }
    }

    OnDestroy {
      DispatchQueue.main.async { self.removeInteraction() }
    }
  }

  // iOS sends events only while a capture session runs. VisionCamera runs it on the camera screen.
  @available(iOS 17.2, *)
  @MainActor private func addInteraction() {
    guard interaction == nil else { return }
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .first { $0.activationState == .foregroundActive && $0.keyWindow != nil }?.keyWindow
    guard let view = window?.rootViewController?.view else { return }

    let press: (AVCaptureEvent) -> Void = { [weak self] event in
      if event.phase == .ended {
        self?.sendEvent("onCapturePress")
      }
    }
    let buttons = AVCaptureEventInteraction(primary: press, secondary: press)
    view.addInteraction(buttons)
    interaction = buttons
  }

  @MainActor private func removeInteraction() {
    guard let buttons = interaction else { return }
    buttons.view?.removeInteraction(buttons)
    interaction = nil
  }
}

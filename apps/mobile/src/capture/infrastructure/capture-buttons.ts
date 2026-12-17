import { captureButtonsModule } from "../../../modules/capture-buttons";
import type { CaptureButtons } from "../application/ports";

export const systemCaptureButtons: CaptureButtons = {
  listen(press) {
    const buttons = captureButtonsModule();
    const subscription = buttons.addListener("onCapturePress", press);
    buttons.setActive(true);
    return () => {
      buttons.setActive(false);
      subscription.remove();
    };
  },
};

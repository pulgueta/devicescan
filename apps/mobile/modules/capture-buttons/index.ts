import { requireNativeModule } from "expo";
import type { NativeModule } from "expo";

declare class CaptureButtonsModule extends NativeModule<{ onCapturePress: () => void }> {
  setActive(active: boolean): void;
}

export function captureButtonsModule(): CaptureButtonsModule {
  return requireNativeModule<CaptureButtonsModule>("CaptureButtons");
}

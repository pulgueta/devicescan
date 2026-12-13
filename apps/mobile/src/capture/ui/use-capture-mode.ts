import { useEffect, useState } from "react";

import { getCaptureModeSetting, setCaptureModeSetting } from "@/composition-root";

import { CAPTURE_MODE_AT_START } from "../application/capture-mode-setting";
import type { CaptureMode } from "../application/capture-mode-setting";

/** The kept capture mode (Q19). `mode` is `undefined` until the setting is read. */
export function useCaptureModeSetting() {
  const [mode, setMode] = useState<CaptureMode>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const value = await getCaptureModeSetting();
      if (isCurrent) setMode(value);
    };
    void load();
    return () => {
      isCurrent = false;
    };
  }, []);

  const toggle = () => {
    const next = (mode ?? CAPTURE_MODE_AT_START) === "batch" ? "single" : "batch";
    setMode(next);
    setCaptureModeSetting(next).catch((error: unknown) => {
      // The mode still applies in this session.
      if (__DEV__) console.warn(`CAPTURE_MODE setting not kept: ${String(error)}`);
    });
  };

  return { mode, toggle };
}

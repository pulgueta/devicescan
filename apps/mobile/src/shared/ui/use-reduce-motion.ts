import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

export function watchReduceMotion(update: (enabled: boolean) => void) {
  let acceptFirstRead = true;
  const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
    acceptFirstRead = false;
    update(enabled);
  });
  const readSetting = async () => {
    try {
      const enabled = await AccessibilityInfo.isReduceMotionEnabled();
      if (acceptFirstRead) update(enabled);
    } catch {
      // Keep motion off until the next change.
    }
  };
  void readSetting();
  return () => {
    acceptFirstRead = false;
    subscription.remove();
  };
}

/** Do not animate until the system gives the setting. */
export function useReduceMotion() {
  const [enabled, setEnabled] = useState(true);
  useEffect(() => watchReduceMotion(setEnabled), []);
  return enabled;
}

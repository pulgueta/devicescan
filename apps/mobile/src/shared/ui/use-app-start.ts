import { useEffect } from "react";

import { startApp } from "@/composition-root";

/**
 * Starts the clean-up and the open of the library database with the app. A screen that needs the
 * library waits for them and shows an error when they fail.
 */
export function useAppStart() {
  useEffect(() => {
    startApp().catch(() => undefined);
  }, []);
}

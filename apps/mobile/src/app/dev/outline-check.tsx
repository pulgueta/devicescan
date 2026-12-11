import { Redirect } from "expo-router";

import { OutlineCheckScreen } from "@/capture/ui/outline-check-screen";

export default function OutlineCheckRoute() {
  if (!__DEV__) return <Redirect href="/" />;

  return <OutlineCheckScreen />;
}

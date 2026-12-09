import { Redirect } from "expo-router";

import { StorageCheckScreen } from "@/security/ui/storage-check-screen";

export default function StorageCheckRoute() {
  if (!__DEV__) return <Redirect href="/" />;

  return <StorageCheckScreen />;
}

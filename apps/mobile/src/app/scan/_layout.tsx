import { Stack } from "expo-router";

// The scan route is a full-screen modal of the root stack. In it, the review screen is pushed on the
// camera, thus the back control of the review goes to the camera.
export default function ScanLayout() {
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}

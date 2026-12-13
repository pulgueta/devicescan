import { Stack } from "expo-router";

// The scan route is a full-screen modal of the root stack. In it, the review screen is pushed on the
// camera, thus the back control of the review goes to the camera. The crop editor is pushed on the
// review.
export default function ScanLayout() {
  return (
    <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }}>
      {/* A drag of a handle near the left edge must not start the back swipe of iOS. Cancel and the
          system back button stay. */}
      <Stack.Screen name="crop" options={{ gestureEnabled: false }} />
    </Stack>
  );
}

import { Stack } from "expo-router";

import { useStatusBarStyle } from "./use-status-bar-style";

export function TabStack({ title }: { title: string }) {
  const statusBarStyle = useStatusBarStyle();

  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerShadowVisible: false,
        headerTransparent: process.env.EXPO_OS === "ios",
        statusBarStyle,
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}

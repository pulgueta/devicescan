import "../global.css";
import { Stack } from "expo-router";

import { AppProviders } from "@/shared/ui/app-providers";
import { useAppStart } from "@/shared/ui/use-app-start";
import { useStatusBarStyle } from "@/shared/ui/use-status-bar-style";

export default function RootLayout() {
  const statusBarStyle = useStatusBarStyle();
  useAppStart();

  return (
    <AppProviders>
      <Stack screenOptions={{ statusBarStyle }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="document/[id]"
          options={{
            title: "",
            headerBackButtonDisplayMode: "minimal",
            headerShadowVisible: false,
            headerTransparent: process.env.EXPO_OS === "ios",
          }}
        />
        <Stack.Screen
          name="document/crop"
          options={{ headerShown: false, gestureEnabled: false, statusBarStyle: "light" }}
        />
        <Stack.Screen
          name="document/filter"
          options={{ headerShown: false, statusBarStyle: "light" }}
        />
        <Stack.Screen
          name="document/export"
          options={{
            presentation: "formSheet",
            sheetAllowedDetents: "fitToContents",
            sheetGrabberVisible: true,
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="scan"
          options={{ presentation: "fullScreenModal", headerShown: false, statusBarStyle: "light" }}
        />
      </Stack>
    </AppProviders>
  );
}

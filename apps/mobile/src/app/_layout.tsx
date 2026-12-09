import "../global.css";
import { Stack } from "expo-router";

import { AppProviders } from "@/shared/ui/app-providers";

export default function RootLayout() {
  return (
    <AppProviders>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="document/[id]"
          options={{
            title: "Document",
            headerBackButtonDisplayMode: "minimal",
            headerShadowVisible: false,
            headerTransparent: process.env.EXPO_OS === "ios",
          }}
        />
        <Stack.Screen
          name="scan"
          options={{ presentation: "fullScreenModal", headerShown: false }}
        />
      </Stack>
    </AppProviders>
  );
}

import { Stack } from "expo-router";

export function TabStack({ title }: { title: string }) {
  return (
    <Stack
      screenOptions={{
        headerLargeTitleEnabled: true,
        headerShadowVisible: false,
        headerTransparent: process.env.EXPO_OS === "ios",
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}

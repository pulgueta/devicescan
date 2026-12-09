import { DarkTheme, DefaultTheme, ThemeProvider } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { HeroUINativeProvider } from "heroui-native/provider";
import type { HeroUINativeConfig } from "heroui-native/provider";
import type { PropsWithChildren } from "react";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { useUniwind } from "uniwind";

const heroUIConfig: HeroUINativeConfig = {
  devInfo: { stylingPrinciples: false },
};

export function AppProviders({ children }: PropsWithChildren) {
  const { theme } = useUniwind();
  const [primary, background, text, border, notification] = useThemeColor([
    "accent",
    "background",
    "foreground",
    "separator",
    "danger",
  ]);
  const baseTheme = theme === "dark" ? DarkTheme : DefaultTheme;

  return (
    <GestureHandlerRootView>
      <HeroUINativeProvider config={heroUIConfig}>
        <ThemeProvider
          value={{
            ...baseTheme,
            colors: { primary, background, card: background, text, border, notification },
          }}
        >
          {children}
        </ThemeProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  );
}

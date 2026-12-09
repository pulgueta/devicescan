import { useRouter } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { useThemeColor } from "heroui-native/hooks";

const isAndroid = process.env.EXPO_OS === "android";

export default function TabsLayout() {
  const router = useRouter();
  const [accent, surface, muted, foreground, indicator, onIndicator] = useThemeColor([
    "accent",
    "surface",
    "muted",
    "foreground",
    "default",
    "default-foreground",
  ]);

  return (
    <NativeTabs
      tintColor={accent}
      {...(isAndroid && {
        backgroundColor: surface,
        indicatorColor: indicator,
        rippleColor: indicator,
        iconColor: { default: muted, selected: onIndicator },
        labelStyle: { default: { color: muted }, selected: { color: foreground } },
      })}
    >
      <NativeTabs.Trigger name="(library)">
        <NativeTabs.Trigger.Icon
          sf={{ default: "doc.text", selected: "doc.text.fill" }}
          md="description"
        />
        <NativeTabs.Trigger.Label>Library</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="routes">
        <NativeTabs.Trigger.Icon sf="arrow.triangle.branch" md="alt_route" />
        <NativeTabs.Trigger.Label>Routes</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Icon
          sf={{ default: "gearshape", selected: "gearshape.fill" }}
          md="settings"
        />
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* iOS only: the search role puts the item in its own glass button beside the tab bar. */}
      <NativeTabs.Trigger
        name="scan-launcher"
        role="search"
        disabled
        hidden={isAndroid}
        listeners={{ tabPress: () => router.push("/scan") }}
      >
        <NativeTabs.Trigger.Icon sf="document.viewfinder" />
        <NativeTabs.Trigger.Label>Scan</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}

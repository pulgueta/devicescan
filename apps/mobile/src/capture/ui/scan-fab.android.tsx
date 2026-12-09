import DocumentScanner from "@expo/material-symbols/document_scanner.xml";
import { ExtendedFloatingActionButton, Host, Icon, Text } from "@expo/ui/jetpack-compose";
import { useRouter } from "expo-router";
import { useThemeColor } from "heroui-native/hooks";
import { View } from "react-native";

export function ScanFab() {
  const router = useRouter();
  const [primary, onPrimary] = useThemeColor(["accent", "accent-foreground"]);

  return (
    <View className="absolute end-4 bottom-4">
      <Host matchContents>
        <ExtendedFloatingActionButton containerColor={primary} onClick={() => router.push("/scan")}>
          <ExtendedFloatingActionButton.Icon>
            <Icon source={DocumentScanner} tint={onPrimary} />
          </ExtendedFloatingActionButton.Icon>
          <ExtendedFloatingActionButton.Text>
            <Text color={onPrimary}>Scan</Text>
          </ExtendedFloatingActionButton.Text>
        </ExtendedFloatingActionButton>
      </Host>
    </View>
  );
}

import { useRouter } from "expo-router";
import { CloseButton } from "heroui-native/close-button";
import { Typography } from "heroui-native/text";
import { View } from "react-native";

export function ScanScreen() {
  const router = useRouter();

  return (
    <View className="flex-1 items-start gap-4 bg-background px-6 pt-safe-offset-4">
      <CloseButton accessibilityLabel="Close" onPress={() => router.back()} />
      <Typography>The camera is not connected yet.</Typography>
    </View>
  );
}

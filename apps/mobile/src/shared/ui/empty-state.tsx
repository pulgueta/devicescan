import { Typography } from "heroui-native/text";
import type { ReactNode } from "react";
import { ScrollView } from "react-native";

export function EmptyState({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerClassName="items-start gap-4 p-6"
    >
      <Typography>{message}</Typography>
      {children}
    </ScrollView>
  );
}

import { Link } from "expo-router";
import { Chip } from "heroui-native/chip";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { View } from "react-native";

import type { LibraryRow } from "../application/library-rows";

type Props = LibraryRow & {
  isFirst: boolean;
  isLast: boolean;
};

const isAndroid = process.env.EXPO_OS === "android";

export function DocumentRow({ id, title, detail, routeTag, leftPhone, isFirst, isLast }: Props) {
  return (
    <Link href={{ pathname: "/document/[id]", params: { id } }} asChild>
      <PressableFeedback
        animation={false}
        accessibilityRole="link"
        accessibilityLabel={`${title}. ${detail}. ${routeTag}.`}
        className={`min-h-18 flex-row flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 ios:mx-4 ios:bg-surface ${
          isFirst ? "ios:rounded-t-3xl" : ""
        } ${isLast ? "ios:rounded-b-3xl" : ""}`}
      >
        {isAndroid ? <PressableFeedback.Ripple /> : <PressableFeedback.Highlight />}
        <View className="h-13 w-10 rounded-sm border border-border bg-page" />
        <View className="min-w-32 flex-1 android:min-w-40">
          <Typography weight="medium">{title}</Typography>
          <Typography type="body-sm" color="muted">
            {detail}
          </Typography>
        </View>
        <Chip
          accessible={false}
          pointerEvents="none"
          size={isAndroid ? "md" : "sm"}
          className={`self-center ${leftPhone ? "bg-marker" : "bg-slip-ink"}`}
        >
          <Chip.Label className={leftPhone ? "text-on-marker" : "text-slip-paper"}>
            {routeTag}
          </Chip.Label>
        </Chip>
      </PressableFeedback>
    </Link>
  );
}

import { Link } from "expo-router";
import { Chip } from "heroui-native/chip";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { Image, View } from "react-native";

import { getThumbnail } from "@/composition-root";

import type { LibraryRow } from "../application/library-rows";

type Props = LibraryRow & {
  isFirst: boolean;
  isLast: boolean;
};

const isAndroid = process.env.EXPO_OS === "android";

const pageBox = "h-13 w-10 rounded-sm border border-border bg-page";

/**
 * The data URI of the thumbnail. `undefined` while it loads or when there is none. The URI is kept
 * with its name, thus a row never shows the thumbnail of an earlier name (or of no name).
 */
export function useThumbnail(name: string | null) {
  const [loaded, setLoaded] = useState<{ name: string; uri: string | undefined }>();

  useEffect(() => {
    if (name === null) return undefined;
    let isCurrent = true;
    const load = async () => {
      // A thumbnail that does not read shows the empty page.
      const uri = await getThumbnail(name).catch(() => undefined);
      if (isCurrent) setLoaded({ name, uri });
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, [name]);

  return loaded !== undefined && loaded.name === name ? loaded.uri : undefined;
}

/** The thumbnail of the first page. The row label describes the document, thus it is not read. */
function PageThumbnail({ name }: { name: string | null }) {
  const uri = useThumbnail(name);

  return uri === undefined ? (
    <View className={pageBox} />
  ) : (
    <Image source={{ uri }} accessible={false} resizeMode="contain" className={pageBox} />
  );
}

export function DocumentRow({
  id,
  title,
  detail,
  routeTag,
  leftPhone,
  thumbnailFile,
  isFirst,
  isLast,
}: Props) {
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
        <PageThumbnail name={thumbnailFile} />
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

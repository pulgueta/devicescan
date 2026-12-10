import { useRouter } from "expo-router";
import { Button } from "heroui-native/button";
import { Chip } from "heroui-native/chip";
import { PressableFeedback } from "heroui-native/pressable-feedback";
import { Typography } from "heroui-native/text";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { getScanDestination } from "@/composition-root";
import type { DestinationLine } from "@/export/application/destination-line";
import { ThemedSymbol } from "@/shared/ui/themed-symbol";

import { ImportStatus, usePhotoImport } from "./photo-import";

// The camera and the capture session are not connected yet. This number is sample data.
const samplePageCount = 2;

const handle = "absolute size-5 rounded-full bg-marker";

function useDestination() {
  const [destination, setDestination] = useState<DestinationLine>();

  useEffect(() => {
    let isCurrent = true;
    const load = async () => {
      const next = await getScanDestination();
      if (isCurrent) setDestination(next);
    };
    void load();

    return () => {
      isCurrent = false;
    };
  }, []);

  return destination;
}

export function ScanScreen() {
  const router = useRouter();
  const destination = useDestination();
  const [isTorchOn, setIsTorchOn] = useState(false);
  const photoImport = usePhotoImport();

  return (
    <View className="flex-1 gap-4 bg-camera pt-safe-offset-2 pb-safe-offset-4">
      <View className="flex-row justify-between px-4">
        <Button
          isIconOnly
          variant="ghost"
          accessibilityLabel="Close"
          className="rounded-full bg-camera-control"
          isDisabled={photoImport.isBusy}
          onPress={() => router.back()}
        >
          <ThemedSymbol
            name={{ ios: "xmark", android: "close" }}
            size={22}
            tintColorClassName="accent-on-camera"
          />
        </Button>
        <Button
          isIconOnly
          variant="ghost"
          accessibilityRole="switch"
          accessibilityLabel="Torch"
          accessibilityState={{ checked: isTorchOn }}
          className={`rounded-full ${isTorchOn ? "bg-on-camera" : "bg-camera-control"}`}
          onPress={() => setIsTorchOn(!isTorchOn)}
        >
          <ThemedSymbol
            name={
              isTorchOn
                ? { ios: "flashlight.on.fill", android: "flashlight_on" }
                : { ios: "flashlight.off.fill", android: "flashlight_off" }
            }
            size={22}
            tintColorClassName={isTorchOn ? "accent-camera" : "accent-on-camera"}
          />
        </Button>
      </View>

      {/* The camera image is the background in each scheme, thus the strip is light paper in each. */}
      {destination ? (
        <View className="mx-4 flex-row items-center gap-2 rounded-md bg-page py-1 ps-4 pe-1">
          <Typography className="flex-1 text-camera">
            {destination.lead}{" "}
            <Typography weight="bold" className="text-camera">
              {destination.emphasis}
            </Typography>
          </Typography>
          <Button variant="ghost">
            <Button.Label className="text-camera">Change</Button.Label>
          </Button>
        </View>
      ) : null}

      <View className="flex-1 items-center justify-center gap-6">
        <View
          accessible
          role="img"
          accessibilityLabel="Page found"
          className="aspect-3/4 w-3/5 border-3 border-marker bg-page"
        >
          <View className={`${handle} -top-3 -left-3`} />
          <View className={`${handle} -top-3 -right-3`} />
          <View className={`${handle} -bottom-3 -left-3`} />
          <View className={`${handle} -right-3 -bottom-3`} />
        </View>
        <Chip size="lg" className="self-center bg-marker">
          <Chip.Label className="font-semibold text-on-marker">Hold still</Chip.Label>
        </Chip>
      </View>

      <ImportStatus state={photoImport.state} />

      {/* Owner answer Q14: no mode selector in M1. The camera shows only Document capture. */}
      <View className="items-center px-4">
        <Button
          variant="ghost"
          accessibilityLabel="Import a photo"
          className="bg-camera-control"
          isDisabled={photoImport.isBusy}
          onPress={() => void photoImport.start()}
        >
          <ThemedSymbol
            name={{ ios: "photo.on.rectangle", android: "photo_library" }}
            size={20}
            tintColorClassName="accent-on-camera"
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no"
          />
          <Button.Label className="text-on-camera">Import a photo</Button.Label>
        </Button>
      </View>

      <View className="flex-row items-center px-6">
        <View className="flex-1 items-start">
          <View
            accessible
            role="img"
            accessibilityLabel={`${samplePageCount} pages scanned`}
            className="h-14 w-11 rounded-sm bg-page"
          >
            <View className="absolute -top-2 -right-2 h-6 min-w-6 items-center justify-center rounded-full bg-marker px-1">
              <Typography type="body-xs" weight="bold" className="text-on-marker">
                {samplePageCount}
              </Typography>
            </View>
          </View>
        </View>
        <PressableFeedback
          accessibilityRole="button"
          accessibilityLabel="Take picture"
          className="size-20 items-center justify-center rounded-full border-4 border-on-camera"
        >
          <View className="size-16 rounded-full bg-on-camera" />
        </PressableFeedback>
        <View className="flex-1 items-end">
          <Button
            variant="ghost"
            className="bg-camera-control"
            isDisabled={photoImport.isBusy}
            onPress={() => router.back()}
          >
            <Button.Label className="text-on-camera">Done</Button.Label>
          </Button>
        </View>
      </View>
    </View>
  );
}

import { Stack, useIsFocused } from "expo-router";
import { Typography } from "heroui-native/text";
import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";

import {
  DocumentCameraView,
  useCameraAccess,
  useScanCamera,
  useScanOutline,
} from "@/composition-root";

import { OUTLINE_RATE_WINDOW_MS, outlineRate } from "../application/outline-rate";
import type { OutlineCheckResult, OutlineRate, OutlineSample } from "../application/outline-rate";
import { PageOutline } from "./page-outline";

/**
 * The live outline measure (development only): the camera with the outline, and each second the
 * rate of the detector results and of the outlines, the median and maximum detection time of the
 * last 3 seconds, and the size, the orientation and the sharpness of the last frame. The Metro log
 * gets the same numbers on an "OUTLINE_CHECK" line. No image and no corner goes to the log.
 */
function useOutlineRate() {
  const samples = useRef<OutlineSample[]>([]);
  const lastResult = useRef<OutlineCheckResult>(undefined);
  const [startedAt] = useState(() => performance.now());
  const [rate, setRate] = useState<OutlineRate>();
  const [lastFrame, setLastFrame] = useState<OutlineCheckResult>();

  const onResult = useCallback((result: OutlineCheckResult) => {
    const now = performance.now();
    lastResult.current = result;
    samples.current.push({ atMs: now, detectMs: result.detectMs, found: result.found });
    samples.current = samples.current.filter((s) => s.atMs > now - OUTLINE_RATE_WINDOW_MS);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const next = outlineRate(samples.current, performance.now(), startedAt);
      if (__DEV__ && next) {
        const sharpness = lastResult.current?.sharpness;
        console.log(`OUTLINE_CHECK ${JSON.stringify({ ...next, lastSharpness: sharpness })}`);
      }
      setRate(next);
      setLastFrame(lastResult.current);
    }, 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  return { rate, lastFrame, onResult };
}

function CameraWithOutline() {
  const { device, photoOutput } = useScanCamera();
  const isFocused = useIsFocused();
  const [isStarted, setIsStarted] = useState(false);
  const { rate, lastFrame, onResult } = useOutlineRate();
  const { frameOutput, outline, isDetecting } = useScanOutline({
    isEnabled: isFocused && isStarted,
    onResult,
  });

  return (
    <View className="flex-1 bg-background">
      <View className="flex-1">
        {device ? (
          <>
            <DocumentCameraView
              device={device}
              photoOutput={photoOutput}
              frameOutput={frameOutput}
              isActive={isFocused}
              isTorchOn={false}
              onStarted={() => setIsStarted(true)}
              onStopped={() => setIsStarted(false)}
              onError={(error) => {
                if (__DEV__) console.warn(`CAMERA failed: ${error.message}`);
              }}
            />
            <PageOutline outline={outline} isDetecting={isDetecting} />
          </>
        ) : null}
      </View>
      <View className="gap-1 bg-surface p-4">
        {rate ? (
          <>
            <Typography weight="semibold">
              {rate.outlinesPerSecond.toFixed(1)} outlines per second (
              {rate.resultsPerSecond.toFixed(1)} results per second)
            </Typography>
            <Typography type="body-sm" className="text-muted">
              Detection: median {rate.medianDetectMs.toFixed(1)} ms · maximum{" "}
              {rate.maxDetectMs.toFixed(1)} ms
            </Typography>
          </>
        ) : (
          <Typography type="body-sm" className="text-muted">
            No detector result yet.
          </Typography>
        )}
        {lastFrame ? (
          <Typography type="body-sm" className="text-muted">
            Last frame: {lastFrame.frameWidth} × {lastFrame.frameHeight} from the camera ·
            orientation {lastFrame.orientation} · turn {lastFrame.rotation}° clockwise · upright{" "}
            {lastFrame.uprightWidth} × {lastFrame.uprightHeight} · sharpness{" "}
            {lastFrame.found ? lastFrame.sharpness.toFixed(2) : "none"}
          </Typography>
        ) : null}
      </View>
    </View>
  );
}

export function OutlineCheckScreen() {
  const { permission } = useCameraAccess();
  return (
    <>
      <Stack.Screen options={{ title: "Outline check", headerBackButtonDisplayMode: "minimal" }} />
      {permission === "authorized" ? (
        <CameraWithOutline />
      ) : (
        <View className="flex-1 bg-background p-4">
          <Typography>Give the camera permission on the Scan screen first.</Typography>
        </View>
      )}
    </>
  );
}

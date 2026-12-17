import type { FrameDetector } from "image-pipeline";
import type { Frame, FrameOutputOptions } from "react-native-vision-camera";

import type { FrameOutlineDetector } from "../application/ports";
import { frameTimeMs, orderCorners, rotationOf } from "../domain/frame-outline";
import type { FrameOutline } from "../domain/frame-outline";

/**
 * The options of the frame output of react-native-vision-camera for the live outline.
 * - Target 480 x 640 (4:3, portrait): the aspect of the photo and of the preview, thus the frame
 *   shows the same part of the sensor as the preview. Android gives the supported size nearest to
 *   the target. The C++ detector downscales the frame to 384 pixels.
 * - YUV: the luma (Y) plane is the gray image of the C++ detector, with no conversion. Vision reads
 *   the YUV buffer directly.
 * - One detection at a time: the frame thread calls the detector for one frame and waits for it, and
 *   the camera drops the frames that come during the detection (iOS
 *   `alwaysDiscardsLateVideoFrames`; Android `STRATEGY_KEEP_ONLY_LATEST`, which keeps only the newest
 *   frame for the next call). Frames do not go into a queue.
 * - iOS: buffers of the preview size (`deliversPreviewSizedOutputBuffers`), not of the 12-megapixel
 *   photo format. On iOS the target is only used to select the camera format.
 * - No physical turn of the buffers (it costs time): the detector turns the small gray copy.
 */
export const FRAME_OUTPUT_OPTIONS = {
  targetResolution: { width: 480, height: 640 },
  pixelFormat: "yuv",
  dropFramesWhileBusy: true,
  enablePreviewSizedOutputBuffers: true,
  enablePhysicalBufferRotation: false,
  enableCameraMatrixDelivery: false,
} as const satisfies Partial<FrameOutputOptions>;

/** The parts of a VisionCamera `Frame` that the adapter reads. */
export type FrameLike = Pick<
  Frame,
  "width" | "height" | "orientation" | "isMirrored" | "timestamp"
> & {
  getPlanes(): {
    readonly bytesPerRow: number;
    getPixelBuffer(): ArrayBuffer;
    dispose(): void;
  }[];
  getNativeBuffer(): { readonly pointer: bigint; release(): void };
};

/** The methods of the native frame detector (`packages/image-pipeline`). */
export type NativeFrameDetector = Pick<FrameDetector, "detectLuma" | "detectPixelBuffer">;

/**
 * The frame detector port on the native frame detector. iOS: Apple Vision on the pixel buffer of the
 * frame. Android: the classic C++ detector on the luma plane. The result has the same shape on the
 * two platforms. The returned function is a worklet: the frame thread runs it.
 *
 * The rotation is the clockwise turn that makes the frame upright (`rotationOf`). The two native
 * paths read it in the same way: `detectFrame` (`cpp/core/detect.cpp`) turns the gray copy clockwise,
 * and Vision gets the EXIF orientation 6 (`kCGImagePropertyOrientationRight`) for 90
 * (`ios/DocumentSegmentation.mm`). An upright phone gives the frame orientation "left", thus 90.
 */
export function frameOutlineDetector({
  detector,
  os,
}: {
  detector: NativeFrameDetector;
  os: "ios" | "android";
}): FrameOutlineDetector<FrameLike> {
  return (frame): FrameOutline => {
    "worklet";
    const rotation = rotationOf(frame.orientation);
    const timeMs = frameTimeMs(frame.timestamp, os);
    const turned = rotation === 90 || rotation === 270;
    // The back camera gives frames that are not mirrored. The detector does not read a mirrored
    // frame: its corners would be on the wrong side.
    if (frame.isMirrored) {
      return {
        corners: null,
        confidence: 0,
        frameWidth: turned ? frame.height : frame.width,
        frameHeight: turned ? frame.width : frame.height,
        sharpness: 0,
        lightLevel: null,
        timeMs,
        detectMs: 0,
      };
    }
    let result: ReturnType<NativeFrameDetector["detectLuma"]>;
    if (os === "ios") {
      const buffer = frame.getNativeBuffer();
      try {
        result = detector.detectPixelBuffer(buffer.pointer, rotation);
      } finally {
        buffer.release();
      }
    } else {
      const planes = frame.getPlanes();
      try {
        const luma = planes[0];
        if (luma === undefined) throw new Error("The camera frame has no luma plane.");
        result = detector.detectLuma(
          luma.getPixelBuffer(),
          frame.width,
          frame.height,
          luma.bytesPerRow,
          rotation,
        );
      } finally {
        for (const plane of planes) plane.dispose();
      }
    }
    return {
      corners: result.corners ? orderCorners(result.corners) : null,
      confidence: result.confidence,
      frameWidth: result.uprightWidth,
      frameHeight: result.uprightHeight,
      sharpness: result.sharpness,
      lightLevel: result.lightLevel,
      timeMs,
      detectMs: result.detectMs,
    };
  };
}

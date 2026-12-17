import { describe, expect, test } from "bun:test";

import { FRAME_OUTPUT_OPTIONS, frameOutlineDetector } from "./frame-outline-detector";
import type { FrameLike, NativeFrameDetector } from "./frame-outline-detector";

type Call = { method: string; args: unknown[] };

const outline = {
  corners: {
    // Counter-clockwise: the adapter puts the corners in order.
    topLeft: { x: 0.85, y: 0.9 },
    topRight: { x: 0.9, y: 0.15 },
    bottomRight: { x: 0.1, y: 0.1 },
    bottomLeft: { x: 0.15, y: 0.85 },
  },
  confidence: 0.92,
  uprightWidth: 480,
  uprightHeight: 640,
  sharpness: 0.62,
  lightLevel: 0.42,
  detectMs: 4.5,
};

function fakeDetector(calls: Call[], fails = false): NativeFrameDetector {
  return {
    detectLuma: (...args) => {
      calls.push({ method: "detectLuma", args });
      if (fails) throw new Error("detector failed");
      return outline;
    },
    detectPixelBuffer: (...args) => {
      calls.push({ method: "detectPixelBuffer", args });
      if (fails) throw new Error("detector failed");
      return outline;
    },
  };
}

function fakeFrame(calls: Call[], overrides: Partial<FrameLike> = {}): FrameLike {
  const luma = new ArrayBuffer(8);
  const plane = (index: number) => ({
    bytesPerRow: 704,
    getPixelBuffer: () => (index === 0 ? luma : new ArrayBuffer(2)),
    dispose: () => calls.push({ method: `plane${index}.dispose`, args: [] }),
  });
  return {
    width: 640,
    height: 480,
    // An upright phone with the back camera: the top of the image is at the left edge of the buffer.
    orientation: "left",
    isMirrored: false,
    timestamp: 2_000_000_000,
    getPlanes: () => [plane(0), plane(1)],
    getNativeBuffer: () => ({
      pointer: 123_456n,
      release: () => calls.push({ method: "release", args: [] }),
    }),
    ...overrides,
  };
}

describe("FRAME_OUTPUT_OPTIONS", () => {
  test("asks for small YUV frames in the aspect of the photo, and drops frames during a detection", () => {
    expect(FRAME_OUTPUT_OPTIONS).toEqual({
      // 4:3 portrait, as the photo (3024 x 4032) and the preview.
      targetResolution: { width: 480, height: 640 },
      pixelFormat: "yuv",
      // One detection at a time: a frame that comes during a detection is dropped
      // (iOS `alwaysDiscardsLateVideoFrames`, Android `STRATEGY_KEEP_ONLY_LATEST`).
      dropFramesWhileBusy: true,
      // iOS: buffers of the preview size, not of the photo format.
      enablePreviewSizedOutputBuffers: true,
      enablePhysicalBufferRotation: false,
      enableCameraMatrixDelivery: false,
    });
  });
});

describe("frameOutlineDetector", () => {
  test("Android: gives the luma plane, its row stride and the clockwise turn to the C++ detector", () => {
    const calls: Call[] = [];
    const frame = fakeFrame(calls);
    const result = frameOutlineDetector({ detector: fakeDetector(calls), os: "android" })(frame);

    const detect = calls.find((c) => c.method === "detectLuma");
    expect(detect?.args.slice(1)).toEqual([640, 480, 704, 90]);
    const luma = detect?.args[0];
    if (!(luma instanceof ArrayBuffer)) throw new Error("The luma plane is not an ArrayBuffer.");
    expect(luma.byteLength).toBe(8);
    expect(calls.map((c) => c.method)).toContain("plane0.dispose");
    expect(calls.map((c) => c.method)).toContain("plane1.dispose");
    expect(result).toEqual({
      corners: {
        topLeft: { x: 0.1, y: 0.1 },
        topRight: { x: 0.9, y: 0.15 },
        bottomRight: { x: 0.85, y: 0.9 },
        bottomLeft: { x: 0.15, y: 0.85 },
      },
      confidence: 0.92,
      frameWidth: 480,
      frameHeight: 640,
      timeMs: 2000,
      sharpness: 0.62,
      lightLevel: 0.42,
      detectMs: 4.5,
    });
  });

  test("iOS: gives the pixel buffer and the clockwise turn to Vision and releases the buffer", () => {
    const calls: Call[] = [];
    const frame = fakeFrame(calls, { timestamp: 2 });
    const result = frameOutlineDetector({ detector: fakeDetector(calls), os: "ios" })(frame);

    expect(calls.map((c) => c.method)).toEqual(["detectPixelBuffer", "release"]);
    expect(calls[0]?.args).toEqual([123_456n, 90]);
    expect(result.timeMs).toBe(2000);
    expect(result.lightLevel).toBe(0.42);
  });

  test("gives a turn of 270 degrees for a frame with the orientation right", () => {
    const calls: Call[] = [];
    const frame = fakeFrame(calls, { orientation: "right" });
    frameOutlineDetector({ detector: fakeDetector(calls), os: "android" })(frame);
    expect(calls.find((c) => c.method === "detectLuma")?.args[4]).toBe(270);
  });

  test("releases the buffer and the planes also when the detector fails", () => {
    for (const os of ["ios", "android"] as const) {
      const calls: Call[] = [];
      const detect = frameOutlineDetector({ detector: fakeDetector(calls, true), os });
      expect(() => detect(fakeFrame(calls))).toThrow("detector failed");
      const methods = calls.map((c) => c.method);
      expect(methods).toContain(os === "ios" ? "release" : "plane0.dispose");
    }
  });

  test("gives no outline for a mirrored frame and does not run the detector", () => {
    const calls: Call[] = [];
    const frame = fakeFrame(calls, { isMirrored: true });
    const result = frameOutlineDetector({ detector: fakeDetector(calls), os: "android" })(frame);

    expect(calls).toEqual([]);
    expect(result.corners).toBeNull();
    expect(result.frameWidth).toBe(480);
    expect(result.frameHeight).toBe(640);
    expect(result.sharpness).toBe(0);
    expect(result.lightLevel).toBeNull();
  });

  test("gives no outline when the detector found none", () => {
    const calls: Call[] = [];
    const detector = {
      ...fakeDetector(calls),
      detectLuma: () => ({
        confidence: 0,
        uprightWidth: 480,
        uprightHeight: 640,
        sharpness: 0,
        lightLevel: 0.15,
        detectMs: 1,
      }),
    };
    const result = frameOutlineDetector({ detector, os: "android" })(fakeFrame(calls));
    expect(result.corners).toBeNull();
    expect(result.lightLevel).toBe(0.15);
  });
});

import { Buffer } from "node:buffer";

import { ComputerUseAction, ComputerUseArgs, ScreenshotAction } from "../packages/proto/generated/agent/v1/computer_use_tool_pb.js";
import { executeComputerUseForDisplay } from "../packages/computer-use-exec/index.js";
import type { ComputerUseBridge, ScreenshotCapture } from "./types.js";

export function createPixelComputerUseBridge(): ComputerUseBridge {
  return {
    async screenshot(display: string): Promise<ScreenshotCapture> {
      const result = await executeComputerUseForDisplay(new ComputerUseArgs({
        toolCallId: `fetch-screenshot-${display.replace(":", "")}`,
        actions: [
          new ComputerUseAction({ action: { case: "screenshot", value: new ScreenshotAction({}) } }),
        ],
      }), { display });
      const screenshot = result.result.case === "success" ? result.result.value.screenshot : undefined;
      if (screenshot == null || screenshot.length === 0) {
        const message = result.result.case === "error" ? result.result.value.error : "screenshot failed";
        throw new Error(message);
      }
      return { mimeType: "image/webp", data: screenshot };
    },
  };
}

export function screenshotResult(capture: ScreenshotCapture, display: string, novncToken: string): Record<string, unknown> {
  return {
    type: "screenshot",
    media_type: capture.mimeType,
    data: capture.data,
    display,
    novnc_token: novncToken,
  };
}

export function isLikelyImageBase64(data: string): boolean {
  try {
    return Buffer.from(data, "base64").byteLength > 8;
  } catch {
    return false;
  }
}

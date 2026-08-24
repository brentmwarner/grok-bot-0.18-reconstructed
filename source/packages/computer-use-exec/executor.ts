import { Buffer } from "node:buffer";

import {
  ComputerUseError,
  ComputerUseResult,
  ComputerUseSuccess,
  Coordinate,
  MouseButton,
  ScrollDirection,
  type ComputerUseAction,
  type ComputerUseArgs,
} from "../proto/generated/agent/v1/computer_use_tool_pb.js";
import type { DisplayBackend, MouseButtonName, PixelPoint, ScrollDirectionName } from "./driver.js";
import { parseModifierKeys } from "./driver.js";

const MAX_WAIT_MS = 30_000;

export interface ComputerUseExecutor {
  execute(args: ComputerUseArgs): Promise<ComputerUseResult>;
}

function buttonName(button: MouseButton): MouseButtonName {
  switch (button) {
    case MouseButton.RIGHT: return "right";
    case MouseButton.MIDDLE: return "middle";
    case MouseButton.BACK: return "back";
    case MouseButton.FORWARD: return "forward";
    default: return "left";
  }
}

function directionName(direction: ScrollDirection): ScrollDirectionName {
  switch (direction) {
    case ScrollDirection.UP: return "up";
    case ScrollDirection.LEFT: return "left";
    case ScrollDirection.RIGHT: return "right";
    default: return "down";
  }
}

function point(coordinate: Coordinate | undefined): PixelPoint | undefined {
  return coordinate == null ? undefined : { x: coordinate.x, y: coordinate.y };
}

function requiredPoint(coordinate: Coordinate | undefined, action: string): PixelPoint {
  const value = point(coordinate);
  if (value == null) throw new Error(`${action} requires a coordinate.`);
  return value;
}

async function withModifiers(
  backend: DisplayBackend,
  modifiers: readonly string[],
  action: () => Promise<void>,
): Promise<void> {
  if (modifiers.length === 0) {
    await action();
    return;
  }
  await backend.holdModifiers(modifiers);
  try {
    await action();
  } finally {
    await backend.releaseModifiers(modifiers);
  }
}

export async function dispatchComputerUseAction(
  backend: DisplayBackend,
  action: ComputerUseAction,
  bindUnmappedCharacters: boolean,
): Promise<{ screenshot?: Uint8Array; cursorPosition?: PixelPoint }> {
  switch (action.action.case) {
    case "mouseMove": {
      await backend.mouseMove(requiredPoint(action.action.value.coordinate, "mouseMove"));
      return {};
    }
    case "click": {
      const value = action.action.value;
      await withModifiers(backend, parseModifierKeys(value.modifierKeys), () =>
        backend.click(point(value.coordinate), buttonName(value.button), Math.max(1, value.count || 1)),
      );
      return {};
    }
    case "mouseDown":
      await backend.mouseDown(buttonName(action.action.value.button));
      return {};
    case "mouseUp":
      await backend.mouseUp(buttonName(action.action.value.button));
      return {};
    case "drag": {
      const value = action.action.value;
      if (value.path.length < 2) throw new Error("Drag requires a path with at least 2 points.");
      await withModifiers(backend, parseModifierKeys(value.modifierKeys), () =>
        backend.drag(value.path.map(item => ({ x: item.x, y: item.y })), buttonName(value.button)),
      );
      return {};
    }
    case "scroll": {
      const value = action.action.value;
      await withModifiers(backend, parseModifierKeys(value.modifierKeys), () =>
        backend.scroll(point(value.coordinate), directionName(value.direction), Math.max(1, value.amount || 1)),
      );
      return {};
    }
    case "type":
      await backend.typeText(action.action.value.text, bindUnmappedCharacters);
      return {};
    case "key":
      await backend.key(action.action.value.key, action.action.value.holdDurationMs);
      return {};
    case "wait":
      await backend.wait(Math.min(MAX_WAIT_MS, Math.max(0, action.action.value.durationMs)));
      return {};
    case "screenshot":
      return { screenshot: await backend.screenshot() };
    case "cursorPosition":
      return { cursorPosition: await backend.cursorPosition() };
    case undefined:
      throw new Error("Computer action has no case.");
  }
  throw new Error("Unsupported computer action.");
}

export async function executeComputerUse(
  args: ComputerUseArgs,
  backend: DisplayBackend,
): Promise<ComputerUseResult> {
  const started = Date.now();
  let completed = 0;
  let screenshot: Uint8Array | undefined;
  let cursorPosition: PixelPoint | undefined;
  const bindUnmappedCharacters = args.bindUnmappedCharacters === true;
  try {
    for (const action of args.actions) {
      const outcome = await dispatchComputerUseAction(backend, action, bindUnmappedCharacters);
      completed += 1;
      if (outcome.screenshot != null) screenshot = outcome.screenshot;
      if (outcome.cursorPosition != null) cursorPosition = outcome.cursorPosition;
    }
    return new ComputerUseResult({
      result: {
        case: "success",
        value: new ComputerUseSuccess({
          actionCount: completed,
          durationMs: Date.now() - started,
          ...(screenshot == null ? {} : { screenshot: Buffer.from(screenshot).toString("base64") }),
          ...(cursorPosition == null ? {} : {
            cursorPosition: new Coordinate({ x: cursorPosition.x, y: cursorPosition.y }),
          }),
        }),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return new ComputerUseResult({
      result: {
        case: "error",
        value: new ComputerUseError({
          error: message,
          actionCount: completed,
          durationMs: Date.now() - started,
        }),
      },
    });
  }
}

export function createComputerUseExecutor(
  createBackend: () => DisplayBackend,
): ComputerUseExecutor {
  return {
    execute: args => executeComputerUse(args, createBackend()),
  };
}

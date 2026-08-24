export { DEFAULT_DISPLAY, SAND_DISPLAY_HEADER, displayEnv, normalizeDisplayName, readDisplayHeader, resolveDisplayName } from "./display.js";
export { parseModifierKeys, type DisplayBackend, type MouseButtonName, type PixelPoint, type ScrollDirectionName } from "./driver.js";
export {
  createComputerUseExecutor,
  dispatchComputerUseAction,
  executeComputerUse,
  type ComputerUseExecutor,
} from "./executor.js";
export { X11DisplayBackend, createX11DisplayBackend, mapX11Key, mapX11KeyChord, type CommandRunner, type X11DisplayBackendOptions } from "./x11-driver.js";

import type { ComputerUseArgs, ComputerUseResult } from "../proto/generated/agent/v1/computer_use_tool_pb.js";
import type { Context } from "../context/core.js";
import { resolveDisplayName } from "./display.js";
import { executeComputerUse } from "./executor.js";
import { createX11DisplayBackend, type CommandRunner } from "./x11-driver.js";

export interface PixelComputerUseOptions {
  readonly display?: string;
  readonly displayHeader?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly run?: CommandRunner;
}

export function executeComputerUseForDisplay(
  args: ComputerUseArgs,
  options: PixelComputerUseOptions = {},
): Promise<ComputerUseResult> {
  const display = resolveDisplayName(options.display ?? options.displayHeader, options.env);
  return executeComputerUse(args, createX11DisplayBackend({
    display,
    ...(options.run == null ? {} : { run: options.run }),
    ...(options.env == null ? {} : { env: options.env }),
  }));
}

export function createDisplayBackedComputerUseExecutor(options: PixelComputerUseOptions = {}) {
  return {
    execute(_context: Context | undefined, args: ComputerUseArgs): Promise<ComputerUseResult> {
      return executeComputerUseForDisplay(args, options);
    },
  };
}

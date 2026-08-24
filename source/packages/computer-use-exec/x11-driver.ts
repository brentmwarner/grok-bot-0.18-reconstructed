import { execFile, type ExecFileOptions } from "node:child_process";
import { promisify } from "node:util";

import { displayEnv } from "./display.js";
import type {
  DisplayBackend,
  MouseButtonName,
  PixelPoint,
  ScrollDirectionName,
} from "./driver.js";

const execFileAsync = promisify(execFile);

const BUTTON_NUMBER: Readonly<Record<MouseButtonName, number>> = {
  left: 1,
  middle: 2,
  right: 3,
  back: 8,
  forward: 9,
};

const SCROLL_BUTTON: Readonly<Record<ScrollDirectionName, number>> = {
  up: 4,
  down: 5,
  left: 6,
  right: 7,
};

const KEY_ALIASES: Readonly<Record<string, string>> = {
  enter: "Return",
  return: "Return",
  esc: "Escape",
  escape: "Escape",
  space: "space",
  tab: "Tab",
  backspace: "BackSpace",
  delete: "Delete",
  del: "Delete",
  up: "Up",
  down: "Down",
  left: "Left",
  right: "Right",
  home: "Home",
  end: "End",
  pageup: "Page_Up",
  pagedown: "Page_Down",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  shift: "shift",
  meta: "super",
  super: "super",
  cmd: "super",
  command: "super",
  win: "super",
};

export interface CommandRunner {
  (
    command: string,
    args: readonly string[],
    options?: ExecFileOptions & { encoding?: "utf8" | "buffer" },
  ): Promise<{ stdout: string | Buffer; stderr: string | Buffer }>;
}

export interface X11DisplayBackendOptions {
  readonly display: string;
  readonly run?: CommandRunner;
  readonly env?: NodeJS.ProcessEnv;
}

function defaultRunner(
  command: string,
  args: readonly string[],
  options?: ExecFileOptions & { encoding?: "utf8" | "buffer" },
): Promise<{ stdout: string | Buffer; stderr: string | Buffer }> {
  return execFileAsync(command, [...args], {
    timeout: 15_000,
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  }) as Promise<{ stdout: string | Buffer; stderr: string | Buffer }>;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function mapX11Key(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length === 0) return trimmed;
  const alias = KEY_ALIASES[trimmed.toLowerCase()];
  if (alias != null) return alias;
  if (trimmed.length === 1) return trimmed;
  return trimmed;
}

export function mapX11KeyChord(key: string): string {
  return key
    .split("+")
    .map(part => mapX11Key(part))
    .filter(part => part.length > 0)
    .join("+");
}

export class X11DisplayBackend implements DisplayBackend {
  readonly display: string;
  private readonly run: CommandRunner;
  private readonly env: NodeJS.ProcessEnv;

  constructor(options: X11DisplayBackendOptions) {
    this.display = options.display;
    this.run = options.run ?? defaultRunner;
    this.env = displayEnv(options.display, options.env ?? process.env);
  }

  async screenshot(): Promise<Uint8Array> {
    const geometry = await this.geometry();
    const { stdout } = await this.run("ffmpeg", [
      "-hide_banner",
      "-loglevel",
      "error",
      "-f",
      "x11grab",
      "-video_size",
      `${geometry.width}x${geometry.height}`,
      "-i",
      this.display,
      "-frames:v",
      "1",
      "-c:v",
      "libwebp",
      "-quality",
      "80",
      "-f",
      "webp",
      "pipe:1",
    ], { env: this.env, encoding: "buffer" });
    const bytes = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout);
    if (bytes.byteLength === 0) throw new Error(`ffmpeg produced an empty screenshot on ${this.display}`);
    return new Uint8Array(bytes);
  }

  async mouseMove(point: PixelPoint): Promise<void> {
    await this.xdotool("mousemove", "--sync", String(point.x), String(point.y));
  }

  async mouseDown(button: MouseButtonName): Promise<void> {
    await this.xdotool("mousedown", String(BUTTON_NUMBER[button]));
  }

  async mouseUp(button: MouseButtonName): Promise<void> {
    await this.xdotool("mouseup", String(BUTTON_NUMBER[button]));
  }

  async click(point: PixelPoint | undefined, button: MouseButtonName, count: number): Promise<void> {
    if (point != null) await this.mouseMove(point);
    const repeats = Math.max(1, count);
    await this.xdotool("click", "--repeat", String(repeats), "--delay", "40", String(BUTTON_NUMBER[button]));
  }

  async drag(path: readonly PixelPoint[], button: MouseButtonName): Promise<void> {
    if (path.length < 2) throw new Error("Drag requires a path with at least 2 points.");
    const start = path[0]!;
    await this.mouseMove(start);
    await this.mouseDown(button);
    try {
      for (const point of path.slice(1)) await this.mouseMove(point);
    } finally {
      await this.mouseUp(button);
    }
  }

  async scroll(
    point: PixelPoint | undefined,
    direction: ScrollDirectionName,
    amount: number,
  ): Promise<void> {
    if (point != null) await this.mouseMove(point);
    const clicks = Math.max(1, amount);
    await this.xdotool("click", "--repeat", String(clicks), "--delay", "20", String(SCROLL_BUTTON[direction]));
  }

  async typeText(text: string, bindUnmappedCharacters: boolean): Promise<void> {
    if (text.length === 0) return;
    if (bindUnmappedCharacters) {
      await this.xdotool("type", "--clearmodifiers", "--delay", "2", "--", text);
      return;
    }
    const mapped = [...text].filter(character => character.charCodeAt(0) < 128).join("");
    if (mapped.length === 0) return;
    await this.xdotool("type", "--clearmodifiers", "--delay", "2", "--", mapped);
  }

  async key(key: string, holdDurationMs: number | undefined): Promise<void> {
    const chord = mapX11KeyChord(key);
    if (chord.length === 0) throw new Error("Key action has an empty key.");
    if (holdDurationMs == null || holdDurationMs <= 0) {
      await this.xdotool("key", "--clearmodifiers", "--", chord);
      return;
    }
    await this.xdotool("keydown", "--clearmodifiers", "--", chord);
    await sleep(holdDurationMs);
    await this.xdotool("keyup", "--", chord);
  }

  async holdModifiers(modifiers: readonly string[]): Promise<void> {
    for (const modifier of modifiers) {
      await this.xdotool("keydown", "--", mapX11Key(modifier));
    }
  }

  async releaseModifiers(modifiers: readonly string[]): Promise<void> {
    for (const modifier of [...modifiers].reverse()) {
      await this.xdotool("keyup", "--", mapX11Key(modifier));
    }
  }

  async cursorPosition(): Promise<PixelPoint> {
    const stdout = String(await this.xdotool("getmouselocation", "--shell"));
    const x = Number.parseInt(/X=(\d+)/.exec(stdout)?.[1] ?? "", 10);
    const y = Number.parseInt(/Y=(\d+)/.exec(stdout)?.[1] ?? "", 10);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error(`Could not parse cursor position from xdotool: ${stdout.trim()}`);
    }
    return { x, y };
  }

  async wait(durationMs: number): Promise<void> {
    await sleep(Math.max(0, durationMs));
  }

  private async geometry(): Promise<{ width: number; height: number }> {
    const stdout = String(await this.xdotool("getdisplaygeometry"));
    const match = /(\d+)\s+(\d+)/.exec(stdout);
    if (match?.[1] == null || match[2] == null) {
      throw new Error(`Could not parse display geometry from xdotool: ${stdout.trim()}`);
    }
    return { width: Number.parseInt(match[1], 10), height: Number.parseInt(match[2], 10) };
  }

  private async xdotool(...args: string[]): Promise<string> {
    const { stdout } = await this.run("xdotool", args, { env: this.env, encoding: "utf8" });
    return typeof stdout === "string" ? stdout : stdout.toString("utf8");
  }
}

export function createX11DisplayBackend(options: X11DisplayBackendOptions): DisplayBackend {
  return new X11DisplayBackend(options);
}

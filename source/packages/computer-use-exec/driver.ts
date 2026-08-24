export type MouseButtonName = "left" | "right" | "middle" | "back" | "forward";
export type ScrollDirectionName = "up" | "down" | "left" | "right";

export interface PixelPoint {
  readonly x: number;
  readonly y: number;
}

export interface DisplayBackend {
  screenshot(): Promise<Uint8Array>;
  mouseMove(point: PixelPoint): Promise<void>;
  mouseDown(button: MouseButtonName): Promise<void>;
  mouseUp(button: MouseButtonName): Promise<void>;
  click(point: PixelPoint | undefined, button: MouseButtonName, count: number): Promise<void>;
  drag(path: readonly PixelPoint[], button: MouseButtonName): Promise<void>;
  scroll(
    point: PixelPoint | undefined,
    direction: ScrollDirectionName,
    amount: number,
  ): Promise<void>;
  typeText(text: string, bindUnmappedCharacters: boolean): Promise<void>;
  key(key: string, holdDurationMs: number | undefined): Promise<void>;
  holdModifiers(modifiers: readonly string[]): Promise<void>;
  releaseModifiers(modifiers: readonly string[]): Promise<void>;
  cursorPosition(): Promise<PixelPoint>;
  wait(durationMs: number): Promise<void>;
}

export function parseModifierKeys(raw: string | undefined): string[] {
  if (raw == null || raw.trim().length === 0) return [];
  return raw
    .split(/[+,\s]+/)
    .map(token => token.trim().toLowerCase())
    .filter(token => token.length > 0);
}

/**
 * Grok Bot computer shape: one OS, several X displays.
 * Fetch bots are virtual screens (`DISPLAY=:N`), not extra VMs.
 */
export const PRIMARY_DISPLAY_NUM = 1;

export interface DisplayPorts {
  readonly displayNum: number;
  readonly display: string;
  readonly vncPort: number;
  readonly execPort: number;
  readonly novncPort: number;
}

export function displayName(displayNum: number): string {
  if (!Number.isInteger(displayNum) || displayNum < 1) {
    throw new Error(`Invalid display number: ${displayNum}`);
  }
  return `:${displayNum}`;
}

export function portsForDisplay(displayNum: number): DisplayPorts {
  return {
    displayNum,
    display: displayName(displayNum),
    vncPort: displayNum === PRIMARY_DISPLAY_NUM ? 5900 : 5900 + displayNum,
    execPort: 14000 + displayNum,
    novncPort: displayNum === PRIMARY_DISPLAY_NUM ? 6080 : 6081,
  };
}

export function nextDisplayNum(liveDisplayNums: readonly number[]): number {
  const taken = new Set(liveDisplayNums);
  let displayNum = PRIMARY_DISPLAY_NUM;
  while (taken.has(displayNum)) displayNum += 1;
  return displayNum;
}

export function profileSlug(name: string, displayNum: number): string {
  const slug = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return `${slug.length === 0 ? "bot" : slug}-${displayNum}`;
}

const GUI_TURN = /\b(screenshot|watch|desktop|screen|click|chrome|browser|take over|look at|open )\b/i;

export function turnNeedsComputerUse(text: string): boolean {
  return GUI_TURN.test(text);
}

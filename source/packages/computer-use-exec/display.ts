export const SAND_DISPLAY_HEADER = "x-sand-display";
export const DEFAULT_DISPLAY = ":1";

export function normalizeDisplayName(value: string | undefined): string | undefined {
  if (value == null) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.startsWith(":")) {
    const rest = trimmed.slice(1);
    if (!/^\d+(?:\.\d+)?$/.test(rest)) throw new Error(`Invalid X11 display: ${value}`);
    return `:${rest.split(".")[0]}`;
  }
  if (/^\d+$/.test(trimmed)) return `:${trimmed}`;
  throw new Error(`Invalid X11 display: ${value}`);
}

/**
 * Extra monitors send `x-sand-display: N` (window index claiming X display `:N`).
 * The primary ExecService on :1337 has no header and uses DISPLAY, then `:1`.
 */
export function resolveDisplayName(
  headerValue?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return normalizeDisplayName(headerValue)
    ?? normalizeDisplayName(env.DISPLAY)
    ?? DEFAULT_DISPLAY;
}

export function displayEnv(
  display: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return { ...env, DISPLAY: display };
}

export function readDisplayHeader(
  headers: { get(name: string): string | null } | undefined,
): string | undefined {
  const raw = headers?.get(SAND_DISPLAY_HEADER) ?? headers?.get(SAND_DISPLAY_HEADER.toUpperCase());
  return raw == null || raw.trim().length === 0 ? undefined : raw;
}

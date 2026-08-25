import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outfile = path.join(repoRoot, ".cache", "fetch-cloud.mjs");

await mkdir(path.dirname(outfile), { recursive: true });
await build({
  entryPoints: [path.join(repoRoot, "source/fetch-cloud/main.ts")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  banner: {
    js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
  },
});

await import(pathToFileURL(outfile).href);

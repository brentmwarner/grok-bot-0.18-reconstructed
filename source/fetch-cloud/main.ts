import { FETCH_CLOUD_DEFAULT_PORT, startFetchCloudServer } from "./server.js";

const portText = process.env.PORT ?? process.env.FETCH_CLOUD_PORT ?? String(FETCH_CLOUD_DEFAULT_PORT);
const handle = await startFetchCloudServer({
  host: process.env.FETCH_CLOUD_HOST ?? "127.0.0.1",
  port: Number.parseInt(portText, 10),
});
process.stdout.write(`fetch-cloud ${handle.url} (grok-bot reconstruct)\n`);
const shutdown = async () => {
  await handle.stop();
  process.exitCode = 0;
};
process.once("SIGINT", () => { void shutdown(); });
process.once("SIGTERM", () => { void shutdown(); });

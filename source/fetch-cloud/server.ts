import { createServer, type Server } from "node:http";

import { createPixelComputerUseBridge } from "./computer.js";
import { createFetchCloudHandler, type FetchCloudRuntime } from "./http.js";
import { MemoryControlStore } from "./store.js";
import type { ComputerUseBridge } from "./types.js";

export const FETCH_CLOUD_DEFAULT_PORT = 8787;

export interface FetchCloudServerOptions {
  readonly host?: string;
  readonly port?: number;
  readonly computerUse?: ComputerUseBridge;
  readonly store?: MemoryControlStore;
  readonly now?: () => Date;
}

export interface StartedFetchCloudServer {
  readonly url: string;
  readonly port: number;
  readonly runtime: FetchCloudRuntime;
  stop(): Promise<void>;
}

export async function startFetchCloudServer(options: FetchCloudServerOptions = {}): Promise<StartedFetchCloudServer> {
  const runtime: FetchCloudRuntime = {
    store: options.store ?? new MemoryControlStore(),
    computerUse: options.computerUse ?? createPixelComputerUseBridge(),
    ...(options.now == null ? {} : { now: options.now }),
  };
  const handler = createFetchCloudHandler(runtime);
  const server = createServer((request, response) => {
    void handler(request, response);
  });
  const host = options.host ?? "127.0.0.1";
  const port = options.port ?? 0;
  await listen(server, port, host);
  const address = server.address();
  if (address == null || typeof address === "string") throw new Error("Fetch Cloud server failed to bind.");
  return {
    url: `http://${host}:${address.port}`,
    port: address.port,
    runtime,
    stop: () => new Promise((resolve, reject) => {
      server.close((error) => { error == null ? resolve() : reject(error); });
    }),
  };
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => { server.off("listening", onListening); reject(error); };
    const onListening = () => { server.off("error", onError); resolve(); };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, host);
  });
}

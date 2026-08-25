import type { ServerResponse } from "node:http";

import type { SseEvent } from "./types.js";

export function writeSseHeaders(response: ServerResponse): void {
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
}

export function writeSse(response: ServerResponse, event: SseEvent): void {
  response.write(`data: ${JSON.stringify(event)}\n\n`);
}

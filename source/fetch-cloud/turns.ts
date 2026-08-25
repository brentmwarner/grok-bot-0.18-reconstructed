import type { ServerResponse } from "node:http";

import { screenshotResult } from "./computer.js";
import { displayName, turnNeedsComputerUse } from "./displays.js";
import { BadRequestError } from "./errors.js";
import { writeSse, writeSseHeaders } from "./sse.js";
import type { MemoryControlStore } from "./store.js";
import type { ComputerUseBridge } from "./types.js";

export interface TurnRuntime {
  readonly store: MemoryControlStore;
  readonly computerUse: ComputerUseBridge;
  readonly now?: () => Date;
}

export async function streamAgentTurn(
  runtime: TurnRuntime,
  accountId: string,
  agentId: string,
  text: string,
  response: ServerResponse,
): Promise<void> {
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new BadRequestError("Send a message.");
  runtime.store.requireMachine(accountId);
  const agent = runtime.store.requireAgent(accountId, agentId);
  if (agent.state !== "running") throw new Error("This bot is not running.");
  const clock = runtime.now ?? (() => new Date());
  const at = clock().toISOString();
  runtime.store.appendMessage(agentId, { role: "user", text: trimmed, at });

  writeSseHeaders(response);
  writeSse(response, { type: "message.start", session_id: agent.id, payload: {} });

  const display = displayName(agent.displayNum);
  const wantsGui = turnNeedsComputerUse(trimmed);
  const toolId = `computer-${agent.id}`;
  if (wantsGui) {
    writeSse(response, {
      type: "tool.start",
      session_id: agent.id,
      payload: {
        tool_id: toolId,
        name: "computer_use",
        context: JSON.stringify({
          action: "watch",
          display,
          novnc_token: agent.novncToken,
          vnc_port: agent.vncPort,
          exec_port: agent.execPort,
        }),
      },
    });
    const capture = await runtime.computerUse.screenshot(display);
    writeSse(response, {
      type: "tool.complete",
      session_id: agent.id,
      payload: {
        tool_id: toolId,
        name: "computer_use",
        summary: agent.name,
        result: screenshotResult(capture, display, agent.novncToken),
      },
    });
  }

  const reply = wantsGui
    ? `Looked at ${display} with the Grok Bot pixel executor.`
    : `Fetch Cloud is this reconstruct. ${agent.name} is on ${display}.`;
  runtime.store.appendMessage(agentId, { role: "assistant", text: reply, at: clock().toISOString() });
  writeSse(response, { type: "message.delta", session_id: agent.id, payload: { text: reply } });
  writeSse(response, {
    type: "message.complete",
    session_id: agent.id,
    payload: { text: reply, usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0 } },
  });
  response.end();
}

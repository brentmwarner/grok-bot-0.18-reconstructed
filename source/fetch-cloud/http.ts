import type { IncomingMessage, ServerResponse } from "node:http";

import { resolveDevBearer } from "./auth.js";
import { MachineExistsError, statusFor } from "./errors.js";
import { toPublicAgent, type MemoryControlStore } from "./store.js";
import { streamAgentTurn } from "./turns.js";
import type { ComputerUseBridge } from "./types.js";

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(`${JSON.stringify(body)}\n`);
}

export interface FetchCloudRuntime {
  readonly store: MemoryControlStore;
  readonly computerUse: ComputerUseBridge;
  readonly now?: () => Date;
}

function accountFromAuth(runtime: FetchCloudRuntime, request: IncomingMessage) {
  const identity = resolveDevBearer(request.headers.authorization);
  return runtime.store.ensureAccount(identity.clerkUserId, {
    status: identity.planStatus,
    ...(identity.planSku == null ? {} : { sku: identity.planSku }),
  });
}

function paidAccount(runtime: FetchCloudRuntime, request: IncomingMessage) {
  const account = accountFromAuth(runtime, request);
  runtime.store.requirePaid(account);
  return account;
}

export function createFetchCloudHandler(runtime: FetchCloudRuntime) {
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    try {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const body = request.method === "GET" || request.method === "DELETE" ? {} : await readJson(request);

      if (request.method === "GET" && url.pathname === "/health") {
        send(response, 200, { ok: true, engine: "grok-bot-0.18-reconstructed" });
        return;
      }

      if (
        request.method === "POST" &&
        (url.pathname === "/v1/sessions" || url.pathname === "/v1/machines/ensure")
      ) {
        const account = paidAccount(runtime, request);
        try {
          const machine = runtime.store.createMachine(account.id);
          send(response, 201, { account, machine, session: { id: machine.id, accountId: account.id } });
        } catch (error) {
          if (!(error instanceof MachineExistsError)) throw error;
          const machine = runtime.store.getMachineByAccount(account.id);
          send(response, 200, { account, machine, session: { id: machine?.id, accountId: account.id } });
        }
        return;
      }

      if (request.method === "GET" && url.pathname === "/v1/agents") {
        const account = paidAccount(runtime, request);
        send(response, 200, { agents: runtime.store.listAgents(account.id).map(toPublicAgent) });
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/agents") {
        const account = paidAccount(runtime, request);
        const agent = runtime.store.createAgent(account.id, String(body.name ?? ""));
        send(response, 201, { agent: toPublicAgent(agent) });
        return;
      }

      const agentMatch = /^\/v1\/agents\/([^/]+)$/.exec(url.pathname);
      if (agentMatch != null && request.method === "GET") {
        const account = paidAccount(runtime, request);
        const agent = runtime.store.requireAgent(account.id, agentMatch[1] ?? "");
        send(response, 200, { agent: toPublicAgent(agent) });
        return;
      }
      if (agentMatch != null && request.method === "DELETE") {
        const account = paidAccount(runtime, request);
        const agent = runtime.store.removeAgent(account.id, agentMatch[1] ?? "");
        send(response, 200, { agent: toPublicAgent(agent) });
        return;
      }

      const sessionMatch = /^\/v1\/agents\/([^/]+)\/session$/.exec(url.pathname);
      if (sessionMatch != null && request.method === "GET") {
        const account = paidAccount(runtime, request);
        const agent = runtime.store.requireAgent(account.id, sessionMatch[1] ?? "");
        const chat = runtime.store.getChat(agent.id);
        send(response, 200, {
          session: {
            id: agent.id,
            title: "Bot Chat",
            profile: toPublicAgent(agent).profile,
            agentId: agent.id,
            name: agent.name,
            messages: chat.messages,
          },
        });
        return;
      }

      const turnMatch = /^\/v1\/agents\/([^/]+)\/turns$/.exec(url.pathname);
      if (turnMatch != null && request.method === "POST") {
        const account = paidAccount(runtime, request);
        await streamAgentTurn(runtime, account.id, turnMatch[1] ?? "", String(body.text ?? ""), response);
        return;
      }

      const steerMatch = /^\/v1\/agents\/([^/]+)\/steer$/.exec(url.pathname);
      if (steerMatch != null && request.method === "POST") {
        paidAccount(runtime, request);
        send(response, 200, { ok: true });
        return;
      }

      const interruptMatch = /^\/v1\/agents\/([^/]+)\/interrupt$/.exec(url.pathname);
      if (interruptMatch != null && request.method === "POST") {
        paidAccount(runtime, request);
        send(response, 200, { ok: true });
        return;
      }

      if (request.method === "POST" && url.pathname === "/v1/doctor") {
        const account = paidAccount(runtime, request);
        runtime.store.requireMachine(account.id);
        send(response, 200, { ok: true, stdout: "doctor: healthy (grok-bot reconstruct pixel executor)", stderr: "" });
        return;
      }

      send(response, 404, { error: "not_found" });
    } catch (error) {
      if (response.headersSent) {
        response.end();
        return;
      }
      send(response, statusFor(error), {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  };
}

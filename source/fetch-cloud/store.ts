import { randomBytes, randomUUID } from "node:crypto";

import { AgentNotFoundError, DisplayConflictError, MachineExistsError, MachineNotFoundError, PlanInactiveError } from "./errors.js";
import { nextDisplayNum, portsForDisplay, profileSlug } from "./displays.js";
import type {
  AccountRecord,
  AgentChatRecord,
  AgentRecord,
  ChatMessage,
  MachineRecord,
  PlanSku,
  PlanStatus,
  PublicAgent,
} from "./types.js";

function newId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function mintToken(): string {
  return randomBytes(18).toString("base64url");
}

export function toPublicAgent(agent: AgentRecord): PublicAgent {
  return {
    id: agent.id,
    name: agent.name,
    display: `:${agent.displayNum}`,
    display_num: agent.displayNum,
    vnc_port: agent.vncPort,
    exec_port: agent.execPort,
    chrome_profile: agent.chromeProfile,
    novnc_token: agent.novncToken,
    state: agent.state,
    profile: profileSlug(agent.name, agent.displayNum),
    chat: "Bot Chat",
  };
}

export class MemoryControlStore {
  readonly #accounts = new Map<string, AccountRecord>();
  readonly #accountsByClerk = new Map<string, string>();
  readonly #machines = new Map<string, MachineRecord>();
  readonly #machinesByAccount = new Map<string, string>();
  readonly #agents = new Map<string, AgentRecord>();
  readonly #chats = new Map<string, AgentChatRecord>();

  ensureAccount(clerkUserId: string, plan: { readonly status: PlanStatus; readonly sku?: PlanSku }): AccountRecord {
    const existingId = this.#accountsByClerk.get(clerkUserId);
    if (existingId != null) {
      const existing = this.#accounts.get(existingId);
      if (existing == null) throw new Error("Corrupt account index.");
      if (existing.planStatus === plan.status && existing.planSku === plan.sku) return existing;
      const updated: AccountRecord = {
        ...existing,
        planStatus: plan.status,
        planSku: plan.sku,
      };
      this.#accounts.set(existing.id, updated);
      return updated;
    }
    const account: AccountRecord = {
      id: newId("acct"),
      clerkUserId,
      planStatus: plan.status,
      planSku: plan.sku,
    };
    this.#accounts.set(account.id, account);
    this.#accountsByClerk.set(clerkUserId, account.id);
    return account;
  }

  getAccount(accountId: string): AccountRecord | undefined {
    return this.#accounts.get(accountId);
  }

  requirePaid(account: AccountRecord): void {
    if (account.planStatus !== "active") throw new PlanInactiveError();
  }

  createMachine(accountId: string): MachineRecord {
    const account = this.#accounts.get(accountId);
    if (account == null) throw new Error(`Unknown account ${accountId}`);
    this.requirePaid(account);
    if (this.#machinesByAccount.has(accountId)) throw new MachineExistsError(accountId);
    const machine: MachineRecord = {
      id: newId("mch"),
      accountId,
      provider: "local",
      providerMachineId: `local-${accountId}`,
      region: "iad",
      state: "running",
    };
    this.#machines.set(machine.id, machine);
    this.#machinesByAccount.set(accountId, machine.id);
    return machine;
  }

  getMachineByAccount(accountId: string): MachineRecord | undefined {
    const id = this.#machinesByAccount.get(accountId);
    return id == null ? undefined : this.#machines.get(id);
  }

  requireMachine(accountId: string): MachineRecord {
    const machine = this.getMachineByAccount(accountId);
    if (machine == null || machine.state === "destroyed") throw new MachineNotFoundError(accountId);
    return machine;
  }

  listAgents(accountId: string): AgentRecord[] {
    return [...this.#agents.values()].filter((agent) => agent.accountId === accountId && agent.state !== "stopped");
  }

  getAgent(agentId: string): AgentRecord | undefined {
    return this.#agents.get(agentId);
  }

  requireAgent(accountId: string, agentId: string): AgentRecord {
    const agent = this.#agents.get(agentId);
    if (agent == null || agent.accountId !== accountId) throw new AgentNotFoundError(agentId);
    return agent;
  }

  createAgent(accountId: string, name: string): AgentRecord {
    this.requireMachine(accountId);
    const live = this.listAgents(accountId).map((agent) => agent.displayNum);
    const displayNum = nextDisplayNum(live);
    if (live.includes(displayNum)) throw new DisplayConflictError(displayNum);
    const ports = portsForDisplay(displayNum);
    const trimmed = name.trim();
    const agent: AgentRecord = {
      id: newId("agt"),
      accountId,
      name: trimmed.length === 0 ? `Bot ${displayNum}` : trimmed,
      displayNum,
      vncPort: ports.vncPort,
      execPort: ports.execPort,
      novncPort: ports.novncPort,
      chromeProfile: displayNum === 1 ? "chrome-profile" : `chrome-profile-${displayNum}`,
      novncToken: mintToken(),
      state: "running",
    };
    this.#agents.set(agent.id, agent);
    this.#chats.set(agent.id, { agentId: agent.id, title: "Bot Chat", messages: [] });
    return agent;
  }

  removeAgent(accountId: string, agentId: string): AgentRecord {
    const agent = this.requireAgent(accountId, agentId);
    const stopped: AgentRecord = { ...agent, state: "stopped" };
    this.#agents.set(agentId, stopped);
    return stopped;
  }

  getChat(agentId: string): AgentChatRecord {
    return this.#chats.get(agentId) ?? { agentId, title: "Bot Chat", messages: [] };
  }

  appendMessage(agentId: string, message: ChatMessage): AgentChatRecord {
    const current = this.getChat(agentId);
    const next: AgentChatRecord = { ...current, messages: [...current.messages, message] };
    this.#chats.set(agentId, next);
    return next;
  }
}

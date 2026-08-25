export type PlanSku = "cloud_29" | "cloud_60";
export type PlanStatus = "none" | "inactive" | "active";
export type MachineState = "creating" | "running" | "sleeping" | "destroyed" | "error";
export type AgentState = "starting" | "running" | "stopped";

export interface AccountRecord {
  readonly id: string;
  readonly clerkUserId: string;
  readonly planStatus: PlanStatus;
  readonly planSku: PlanSku | undefined;
}

export interface MachineRecord {
  readonly id: string;
  readonly accountId: string;
  readonly provider: "local";
  readonly providerMachineId: string;
  readonly region: "iad";
  readonly state: MachineState;
}

export interface AgentRecord {
  readonly id: string;
  readonly accountId: string;
  readonly name: string;
  readonly displayNum: number;
  readonly vncPort: number;
  readonly execPort: number;
  readonly novncPort: number;
  readonly chromeProfile: string;
  readonly novncToken: string;
  readonly state: AgentState;
}

export interface ChatMessage {
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly at: string;
}

export interface AgentChatRecord {
  readonly agentId: string;
  readonly title: "Bot Chat";
  readonly messages: readonly ChatMessage[];
}

export interface PublicAgent {
  readonly id: string;
  readonly name: string;
  readonly display: string;
  readonly display_num: number;
  readonly vnc_port: number;
  readonly exec_port: number;
  readonly chrome_profile: string;
  readonly novnc_token: string;
  readonly state: string;
  readonly profile: string;
  readonly chat: "Bot Chat";
}

export interface SseEvent {
  readonly type: string;
  readonly session_id: string;
  readonly payload: Record<string, unknown>;
}

export interface ScreenshotCapture {
  readonly mimeType: string;
  readonly data: string;
}

export interface ComputerUseBridge {
  screenshot(display: string): Promise<ScreenshotCapture>;
}

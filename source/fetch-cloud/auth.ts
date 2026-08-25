import { UnauthorizedError } from "./errors.js";
import type { PlanSku, PlanStatus } from "./types.js";

export interface AuthIdentity {
  readonly clerkUserId: string;
  readonly planStatus: PlanStatus;
  readonly planSku: PlanSku | undefined;
}

export function resolveDevBearer(authorization: string | undefined): AuthIdentity {
  const raw = authorization?.trim() ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(raw);
  if (match == null) throw new UnauthorizedError();
  const token = match[1] ?? "";
  const unpaid = /^unpaid:(.+)$/.exec(token);
  if (unpaid != null) {
    const clerkUserId = unpaid[1]?.trim() ?? "";
    if (clerkUserId.length === 0) throw new UnauthorizedError();
    return { clerkUserId, planStatus: "none", planSku: undefined };
  }
  const paid = /^(?:dev:)?(.+)$/.exec(token);
  const clerkUserId = paid?.[1]?.trim() ?? "";
  if (clerkUserId.length === 0) throw new UnauthorizedError();
  return { clerkUserId, planStatus: "active", planSku: "cloud_29" };
}

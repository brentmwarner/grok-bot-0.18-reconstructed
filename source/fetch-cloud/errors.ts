export class UnauthorizedError extends Error {
  constructor(message = "unauthorized") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

export class BadRequestError extends Error {
  constructor(message = "bad request") {
    super(message);
    this.name = "BadRequestError";
  }
}

export class PlanInactiveError extends Error {
  constructor(message = "No paid Cloud plan.") {
    super(message);
    this.name = "PlanInactiveError";
  }
}

export class AgentNotFoundError extends Error {
  constructor(agentId: string) {
    super(`Agent ${agentId} was not found.`);
    this.name = "AgentNotFoundError";
  }
}

export class MachineNotFoundError extends Error {
  constructor(accountId: string) {
    super(`Machine for ${accountId} was not found.`);
    this.name = "MachineNotFoundError";
  }
}

export class MachineExistsError extends Error {
  constructor(accountId: string) {
    super(`Account ${accountId} already has a machine.`);
    this.name = "MachineExistsError";
  }
}

export class DisplayConflictError extends Error {
  constructor(displayNum: number) {
    super(`Display :${displayNum} is already live.`);
    this.name = "DisplayConflictError";
  }
}

export function statusFor(error: unknown): number {
  if (error instanceof UnauthorizedError) return 401;
  if (error instanceof PlanInactiveError) return 402;
  if (error instanceof BadRequestError || error instanceof SyntaxError) return 400;
  if (error instanceof AgentNotFoundError || error instanceof MachineNotFoundError) return 404;
  if (error instanceof DisplayConflictError || error instanceof MachineExistsError) return 409;
  return 500;
}

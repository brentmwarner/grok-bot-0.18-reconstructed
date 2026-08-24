import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadModule(entry, extra = {}) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-computer-use-"));
  const output = path.join(temporary, `${path.basename(entry, ".ts")}.mjs`);
  await build({
    entryPoints: [path.join(repoRoot, entry)],
    outfile: output,
    bundle: true,
    format: "esm",
    platform: "node",
    target: "node22",
    banner: {
      js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);',
    },
    ...extra,
  });
  const module = await import(`${pathToFileURL(output).href}?${Date.now()}`);
  return { module, dispose: () => rm(temporary, { recursive: true, force: true }) };
}

function recordingBackend() {
  const calls = [];
  return {
    calls,
    screenshot: async () => {
      calls.push({ op: "screenshot" });
      return new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    },
    mouseMove: async point => { calls.push({ op: "mouseMove", ...point }); },
    mouseDown: async button => { calls.push({ op: "mouseDown", button }); },
    mouseUp: async button => { calls.push({ op: "mouseUp", button }); },
    click: async (point, button, count) => { calls.push({ op: "click", point, button, count }); },
    drag: async (pathPoints, button) => { calls.push({ op: "drag", path: pathPoints, button }); },
    scroll: async (point, direction, amount) => { calls.push({ op: "scroll", point, direction, amount }); },
    typeText: async (text, bindUnmappedCharacters) => { calls.push({ op: "type", text, bindUnmappedCharacters }); },
    key: async (key, holdDurationMs) => { calls.push({ op: "key", key, holdDurationMs }); },
    holdModifiers: async modifiers => { calls.push({ op: "holdModifiers", modifiers }); },
    releaseModifiers: async modifiers => { calls.push({ op: "releaseModifiers", modifiers }); },
    cursorPosition: async () => {
      calls.push({ op: "cursorPosition" });
      return { x: 12, y: 34 };
    },
    wait: async durationMs => { calls.push({ op: "wait", durationMs }); },
  };
}

test("display selection honors x-sand-display, DISPLAY, and the primary :1 default", async () => {
  const loaded = await loadModule("source/packages/computer-use-exec/display.ts");
  try {
    const { resolveDisplayName, readDisplayHeader, normalizeDisplayName, DEFAULT_DISPLAY } = loaded.module;
    assert.equal(DEFAULT_DISPLAY, ":1");
    assert.equal(normalizeDisplayName("2"), ":2");
    assert.equal(normalizeDisplayName(":3.0"), ":3");
    assert.equal(resolveDisplayName("4", { DISPLAY: ":9" }), ":4");
    assert.equal(resolveDisplayName(undefined, { DISPLAY: ":0" }), ":0");
    assert.equal(resolveDisplayName(undefined, {}), ":1");
    assert.equal(readDisplayHeader({ get: name => name === "x-sand-display" ? "7" : null }), "7");
    assert.equal(readDisplayHeader({ get: () => null }), undefined);
    assert.throws(() => normalizeDisplayName("not-a-display"), /Invalid X11 display/);
  } finally {
    await loaded.dispose();
  }
});

test("host proto mapping projects model actions including modifiers, hold, and bindUnmappedCharacters", async () => {
  const tool = await loadModule("source/host/runner/tools/sand-computer-tool.ts");
  const host = await loadModule("source/host/runner/host-computer-tool-dependencies.ts");
  try {
    const { toAction } = tool.module;
    const { toGeneratedComputerUseArgs } = host.module;
    const args = toGeneratedComputerUseArgs({
      toolCallId: "call-1",
      bindUnmappedCharacters: true,
      description: "open settings",
      actions: [
        toAction({ action: "click", x: 10, y: 20, button: "right", count: 2 }),
        toAction({ action: "move", x: 30, y: 40 }),
        toAction({ action: "drag", x: 1, y: 2, x2: 3, y2: 4 }),
        toAction({ action: "type", text: "hello" }),
        toAction({ action: "key", key: "Return" }),
        toAction({ action: "scroll", x: 5, y: 6, direction: "up", amount: 4 }),
        toAction({ action: "wait", durationMs: 250 }),
        toAction({ action: "screenshot" }),
      ],
    });
    args.actions[0].action.value.modifierKeys = "ctrl+shift";
    args.actions[4].action.value.holdDurationMs = 150;
    assert.equal(args.toolCallId, "call-1");
    assert.equal(args.bindUnmappedCharacters, true);
    assert.equal(args.description, "open settings");
    assert.deepEqual(args.actions.map(action => action.action.case), [
      "click", "mouseMove", "drag", "type", "key", "scroll", "wait", "screenshot",
    ]);
    assert.equal(args.actions[0].action.value.coordinate.x, 10);
    assert.equal(args.actions[0].action.value.button, 2);
    assert.equal(args.actions[0].action.value.count, 2);
    assert.equal(args.actions[0].action.value.modifierKeys, "ctrl+shift");
    assert.equal(args.actions[1].action.case, "mouseMove");
    assert.equal(args.actions[2].action.value.path.length, 2);
    assert.equal(args.actions[4].action.value.holdDurationMs, 150);
    assert.equal(args.actions[5].action.value.direction, 1);
    assert.equal(args.actions[7].action.case, "screenshot");
  } finally {
    await tool.dispose();
    await host.dispose();
  }
});

test("executor dispatches proto actions onto a mock display backend", async () => {
  const loaded = await loadModule("source/packages/computer-use-exec/executor.ts");
  const proto = await loadModule("source/packages/proto/generated/agent/v1/computer_use_tool_pb.ts");
  try {
    const backend = recordingBackend();
    const {
      ComputerUseArgs, ComputerUseAction, ClickAction, MouseMoveAction, MouseDownAction,
      MouseUpAction, DragAction, ScrollAction, TypeAction, KeyAction, WaitAction,
      ScreenshotAction, CursorPositionAction, Coordinate, MouseButton, ScrollDirection,
    } = proto.module;
    const result = await loaded.module.executeComputerUse(new ComputerUseArgs({
      toolCallId: "t1",
      bindUnmappedCharacters: true,
      actions: [
        new ComputerUseAction({ action: { case: "mouseMove", value: new MouseMoveAction({ coordinate: new Coordinate({ x: 8, y: 9 }) }) } }),
        new ComputerUseAction({ action: { case: "click", value: new ClickAction({ coordinate: new Coordinate({ x: 1, y: 2 }), button: MouseButton.RIGHT, count: 2, modifierKeys: "ctrl" }) } }),
        new ComputerUseAction({ action: { case: "mouseDown", value: new MouseDownAction({ button: MouseButton.LEFT }) } }),
        new ComputerUseAction({ action: { case: "mouseUp", value: new MouseUpAction({ button: MouseButton.LEFT }) } }),
        new ComputerUseAction({ action: { case: "drag", value: new DragAction({ path: [new Coordinate({ x: 0, y: 0 }), new Coordinate({ x: 4, y: 5 })], button: MouseButton.LEFT, modifierKeys: "shift" }) } }),
        new ComputerUseAction({ action: { case: "scroll", value: new ScrollAction({ coordinate: new Coordinate({ x: 3, y: 3 }), direction: ScrollDirection.UP, amount: 4 }) } }),
        new ComputerUseAction({ action: { case: "type", value: new TypeAction({ text: "café" }) } }),
        new ComputerUseAction({ action: { case: "key", value: new KeyAction({ key: "Return", holdDurationMs: 80 }) } }),
        new ComputerUseAction({ action: { case: "wait", value: new WaitAction({ durationMs: 5 }) } }),
        new ComputerUseAction({ action: { case: "cursorPosition", value: new CursorPositionAction({}) } }),
        new ComputerUseAction({ action: { case: "screenshot", value: new ScreenshotAction({}) } }),
      ],
    }), backend);
    assert.equal(result.result.case, "success");
    assert.equal(result.result.value.actionCount, 11);
    assert.equal(result.result.value.screenshot, Buffer.from([0x52, 0x49, 0x46, 0x46]).toString("base64"));
    assert.equal(result.result.value.cursorPosition?.x, 12);
    assert.equal(result.result.value.cursorPosition?.y, 34);
    assert.deepEqual(backend.calls.map(call => call.op), [
      "mouseMove", "holdModifiers", "click", "releaseModifiers", "mouseDown", "mouseUp",
      "holdModifiers", "drag", "releaseModifiers", "scroll", "type", "key", "wait",
      "cursorPosition", "screenshot",
    ]);
    assert.deepEqual(backend.calls.find(call => call.op === "click"), {
      op: "click", point: { x: 1, y: 2 }, button: "right", count: 2,
    });
    assert.deepEqual(backend.calls.find(call => call.op === "type"), {
      op: "type", text: "café", bindUnmappedCharacters: true,
    });
    assert.deepEqual(backend.calls.find(call => call.op === "key"), {
      op: "key", key: "Return", holdDurationMs: 80,
    });
  } finally {
    await loaded.dispose();
    await proto.dispose();
  }
});

test("executor returns the proto error arm when the display backend fails", async () => {
  const loaded = await loadModule("source/packages/computer-use-exec/executor.ts");
  const proto = await loadModule("source/packages/proto/generated/agent/v1/computer_use_tool_pb.ts");
  try {
    const backend = recordingBackend();
    backend.mouseMove = async () => { throw new Error("display is gone"); };
    const { ComputerUseArgs, ComputerUseAction, MouseMoveAction, Coordinate } = proto.module;
    const result = await loaded.module.executeComputerUse(new ComputerUseArgs({
      actions: [
        new ComputerUseAction({ action: { case: "mouseMove", value: new MouseMoveAction({ coordinate: new Coordinate({ x: 1, y: 1 }) }) } }),
      ],
    }), backend);
    assert.equal(result.result.case, "error");
    assert.equal(result.result.value.error, "display is gone");
    assert.equal(result.result.value.actionCount, 0);
  } finally {
    await loaded.dispose();
    await proto.dispose();
  }
});

test("no-monitor overlay registers a real executor instead of the throw stub", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-no-monitor-entry-"));
  const entry = path.join(temporary, "entry.ts");
  await writeFile(entry, `
    export { createProductionBoxGeneratedPorts } from ${JSON.stringify(path.join(repoRoot, "source/host/box/generated-production.ts"))};
    export { noMonitorComputerUseExecutor } from ${JSON.stringify(path.join(repoRoot, "source/host/ports/box.ts"))};
    export { computerUseExecutorResource } from ${JSON.stringify(path.join(repoRoot, "source/packages/agent-exec/computer-use.ts"))};
  `);
  const loaded = await loadModule(path.relative(repoRoot, entry));
  try {
    const ports = loaded.module.createProductionBoxGeneratedPorts({
      createConnectTransport: () => ({}),
      createContextPropagatingClient: () => ({}),
      controlService: { typeName: "agent.v1.ControlService", methods: {} },
      execService: { typeName: "agent.v1.ExecService", methods: {} },
      PingRequest: class {},
      UpdateEnvironmentVariablesRequest: class {},
      LoadMcpServersRequest: class {},
    });
    const overlaid = ports.withNoMonitorComputerUse({ get() { return { kind: "remote" }; } });
    const executor = overlaid.get(loaded.module.computerUseExecutorResource);
    assert.notEqual(executor, loaded.module.noMonitorComputerUseExecutor);
    assert.equal(typeof executor.execute, "function");
  } finally {
    await loaded.dispose();
    await rm(temporary, { recursive: true, force: true });
  }
});

test("x11 key mapping and bindUnmappedCharacters typing", async () => {
  const loaded = await loadModule("source/packages/computer-use-exec/x11-driver.ts");
  try {
    const commands = [];
    const backend = new loaded.module.X11DisplayBackend({
      display: ":7",
      env: { DISPLAY: ":7", PATH: process.env.PATH },
      run: async (command, args) => {
        commands.push({ command, args });
        if (args[0] === "getdisplaygeometry") return { stdout: "800 600\n", stderr: "" };
        if (args[0] === "getmouselocation") return { stdout: "X=11\nY=22\nSCREEN=0\nWINDOW=1\n", stderr: "" };
        return { stdout: "", stderr: "" };
      },
    });
    assert.equal(loaded.module.mapX11KeyChord("ctrl+c"), "ctrl+c");
    assert.equal(loaded.module.mapX11Key("Enter"), "Return");
    await backend.typeText("ok", false);
    await backend.typeText("¥", false);
    await backend.typeText("¥", true);
    await backend.key("Escape", undefined);
    await backend.key("a", 12);
    const types = commands.filter(entry => entry.args[0] === "type");
    assert.equal(types.length, 2);
    assert.deepEqual(types[0].args.slice(-2), ["--", "ok"]);
    assert.deepEqual(types[1].args.slice(-2), ["--", "¥"]);
    assert.ok(commands.some(entry => entry.args[0] === "key" && entry.args.includes("Escape")));
    assert.ok(commands.some(entry => entry.args[0] === "keydown"));
    assert.ok(commands.some(entry => entry.args[0] === "keyup"));
  } finally {
    await loaded.dispose();
  }
});

test("reconstruct daemon advertises computer-use and returns proto results for computerUseArgs", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "grok-box-exec-entry-"));
  const entry = path.join(temporary, "entry.ts");
  await writeFile(entry, `
    export { startBoxExecDaemon } from ${JSON.stringify(path.join(repoRoot, "source/box-exec-daemon/server.ts"))};
    export { ControlService } from ${JSON.stringify(path.join(repoRoot, "source/packages/proto/generated/agent/v1/control_service_connect.ts"))};
    export { ExecService } from ${JSON.stringify(path.join(repoRoot, "source/packages/proto/generated/agent/v1/exec_service_connect.ts"))};
    export { GetCapabilitiesRequest } from ${JSON.stringify(path.join(repoRoot, "source/packages/proto/generated/agent/v1/control_service_pb.ts"))};
    export { ExecServerMessage } from ${JSON.stringify(path.join(repoRoot, "source/packages/proto/generated/agent/v1/exec_pb.ts"))};
    export {
      ComputerUseArgs, ComputerUseAction, ScreenshotAction, ComputerUseResult, ComputerUseSuccess, Coordinate,
    } from ${JSON.stringify(path.join(repoRoot, "source/packages/proto/generated/agent/v1/computer_use_tool_pb.ts"))};
  `);
  const loaded = await loadModule(path.relative(repoRoot, entry));
  const workspace = await mkdtemp(path.join(os.tmpdir(), "grok-box-exec-"));
  try {
    const {
      startBoxExecDaemon, ControlService, ExecService, GetCapabilitiesRequest, ExecServerMessage,
      ComputerUseArgs, ComputerUseAction, ScreenshotAction, ComputerUseResult, ComputerUseSuccess, Coordinate,
    } = loaded.module;
    const handle = await startBoxExecDaemon({
      workspaceRoot: workspace,
      port: 0,
      computerUse: async (args, displayHeader) => new ComputerUseResult({
        result: {
          case: "success",
          value: new ComputerUseSuccess({
            actionCount: args.actions.length,
            durationMs: 1,
            screenshot: "d2VicA==",
            cursorPosition: new Coordinate({ x: 9, y: 8 }),
            log: displayHeader ?? "",
          }),
        },
      }),
    });
    try {
      const { createClient } = await import("@connectrpc/connect");
      const { createConnectTransport } = await import("@connectrpc/connect-node");
      const transport = createConnectTransport({
        baseUrl: handle.url,
        httpVersion: "1.1",
        interceptors: [
          next => async request => {
            request.header.set("Authorization", "Bearer local");
            request.header.set("x-sand-display", "3");
            return next(request);
          },
        ],
      });
      const control = createClient(ControlService, transport);
      const capabilities = await control.getCapabilities(new GetCapabilitiesRequest());
      assert.equal(capabilities.computerUseSupported, true);
      const exec = createClient(ExecService, transport);
      const stream = exec.exec(new ExecServerMessage({
        id: 7,
        execId: "exec-1",
        message: {
          case: "computerUseArgs",
          value: new ComputerUseArgs({
            toolCallId: "shot",
            actions: [
              new ComputerUseAction({
                action: { case: "screenshot", value: new ScreenshotAction({}) },
              }),
            ],
          }),
        },
      }));
      const messages = [];
      for await (const element of stream) messages.push(element);
      const result = messages.find(item => item.element.case === "execClientMessage");
      assert.equal(result.element.value.message.case, "computerUseResult");
      assert.equal(result.element.value.message.value.result.case, "success");
      assert.equal(result.element.value.message.value.result.value.screenshot, "d2VicA==");
      assert.equal(result.element.value.message.value.result.value.log, "3");
    } finally {
      await handle.stop();
    }
  } finally {
    await loaded.dispose();
    await rm(workspace, { recursive: true, force: true });
    await rm(temporary, { recursive: true, force: true });
  }
});

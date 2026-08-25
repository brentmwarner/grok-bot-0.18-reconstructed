import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

import { build } from "esbuild";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadModule(entry, extra = {}) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "fetch-cloud-"));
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

function mockComputerUse() {
  const calls = [];
  return {
    calls,
    async screenshot(display) {
      calls.push(display);
      return { mimeType: "image/webp", data: Buffer.from("RIFFWEBP").toString("base64") };
    },
  };
}

function parseSse(body) {
  const events = [];
  for (const block of body.split("\n\n")) {
    const trimmed = block.trim();
    if (!trimmed.startsWith("data:")) continue;
    events.push(JSON.parse(trimmed.slice("data:".length).trim()));
  }
  return events;
}

async function jsonRequest(url, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token != null) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: response.status, json, text, contentType: response.headers.get("content-type") };
}

test("Grok Bot display ports match Fetch :N screens", async () => {
  const loaded = await loadModule("source/fetch-cloud/displays.ts");
  try {
    const { nextDisplayNum, portsForDisplay, profileSlug, turnNeedsComputerUse } = loaded.module;
    assert.deepEqual(portsForDisplay(1), {
      displayNum: 1,
      display: ":1",
      vncPort: 5900,
      execPort: 14001,
      novncPort: 6080,
    });
    assert.deepEqual(portsForDisplay(2), {
      displayNum: 2,
      display: ":2",
      vncPort: 5902,
      execPort: 14002,
      novncPort: 6081,
    });
    assert.equal(nextDisplayNum([]), 1);
    assert.equal(nextDisplayNum([1]), 2);
    assert.equal(profileSlug("Design Bot", 2), "design-bot-2");
    assert.equal(turnNeedsComputerUse("look at the desktop"), true);
    assert.equal(turnNeedsComputerUse("hello there"), false);
  } finally {
    await loaded.dispose();
  }
});

test("Fetch Cloud control plane: paid session, screens, SSE turns, unpaid 402", async () => {
  const loaded = await loadModule("source/fetch-cloud/server.ts");
  const computerUse = mockComputerUse();
  let handle;
  try {
    handle = await loaded.module.startFetchCloudServer({ computerUse, port: 0 });
    const { url } = handle;

    const health = await jsonRequest(`${url}/health`);
    assert.equal(health.status, 200);
    assert.equal(health.json.engine, "grok-bot-0.18-reconstructed");

    const denied = await jsonRequest(`${url}/v1/sessions`, { method: "POST" });
    assert.equal(denied.status, 401);

    const unpaid = await jsonRequest(`${url}/v1/sessions`, {
      method: "POST",
      token: "unpaid:user_free",
    });
    assert.equal(unpaid.status, 402);

    const created = await jsonRequest(`${url}/v1/sessions`, {
      method: "POST",
      token: "dev:user_paid",
    });
    assert.equal(created.status, 201);
    assert.match(created.json.account.id, /^acct_/);
    assert.match(created.json.machine.id, /^mch_/);
    assert.equal(created.json.account.planStatus, "active");
    assert.equal(created.json.account.planSku, "cloud_29");

    const existing = await jsonRequest(`${url}/v1/machines/ensure`, {
      method: "POST",
      token: "dev:user_paid",
    });
    assert.equal(existing.status, 200);
    assert.equal(existing.json.machine.id, created.json.machine.id);

    const first = await jsonRequest(`${url}/v1/agents`, {
      method: "POST",
      token: "dev:user_paid",
      body: { name: "Alpha" },
    });
    assert.equal(first.status, 201);
    assert.match(first.json.agent.id, /^agt_/);
    assert.equal(first.json.agent.display, ":1");
    assert.equal(first.json.agent.display_num, 1);
    assert.equal(first.json.agent.vnc_port, 5900);
    assert.equal(first.json.agent.exec_port, 14001);
    assert.equal(first.json.agent.chat, "Bot Chat");

    const second = await jsonRequest(`${url}/v1/agents`, {
      method: "POST",
      token: "dev:user_paid",
      body: { name: "Beta" },
    });
    assert.equal(second.status, 201);
    assert.equal(second.json.agent.display, ":2");
    assert.equal(second.json.agent.display_num, 2);
    assert.equal(second.json.agent.vnc_port, 5902);
    assert.equal(second.json.agent.exec_port, 14002);

    const listed = await jsonRequest(`${url}/v1/agents`, { token: "dev:user_paid" });
    assert.equal(listed.status, 200);
    assert.equal(listed.json.agents.length, 2);

    const textTurn = await jsonRequest(`${url}/v1/agents/${first.json.agent.id}/turns`, {
      method: "POST",
      token: "dev:user_paid",
      body: { text: "hello there" },
    });
    assert.equal(textTurn.status, 200);
    assert.match(textTurn.contentType ?? "", /text\/event-stream/);
    const textEvents = parseSse(textTurn.text);
    assert.deepEqual(textEvents.map(event => event.type), [
      "message.start",
      "message.delta",
      "message.complete",
    ]);
    assert.equal(textEvents[0].session_id, first.json.agent.id);
    assert.equal(computerUse.calls.length, 0);

    const guiTurn = await jsonRequest(`${url}/v1/agents/${second.json.agent.id}/turns`, {
      method: "POST",
      token: "dev:user_paid",
      body: { text: "look at the desktop" },
    });
    assert.equal(guiTurn.status, 200);
    const guiEvents = parseSse(guiTurn.text);
    assert.deepEqual(guiEvents.map(event => event.type), [
      "message.start",
      "tool.start",
      "tool.complete",
      "message.delta",
      "message.complete",
    ]);
    assert.equal(guiEvents[1].payload.name, "computer_use");
    assert.deepEqual(JSON.parse(guiEvents[1].payload.context), {
      action: "watch",
      display: ":2",
      novnc_token: second.json.agent.novnc_token,
      vnc_port: 5902,
      exec_port: 14002,
    });
    assert.equal(guiEvents[2].payload.name, "computer_use");
    assert.equal(guiEvents[2].payload.result.type, "screenshot");
    assert.equal(guiEvents[2].payload.result.display, ":2");
    assert.deepEqual(computerUse.calls, [":2"]);

    const session = await jsonRequest(`${url}/v1/agents/${second.json.agent.id}/session`, {
      token: "dev:user_paid",
    });
    assert.equal(session.status, 200);
    assert.equal(session.json.session.title, "Bot Chat");
    assert.equal(session.json.session.messages.length, 2);
    assert.equal(session.json.session.messages[0].role, "user");
    assert.equal(session.json.session.messages[1].role, "assistant");

    const doctor = await jsonRequest(`${url}/v1/doctor`, {
      method: "POST",
      token: "dev:user_paid",
    });
    assert.equal(doctor.status, 200);
    assert.equal(doctor.json.ok, true);

    const empty = await jsonRequest(`${url}/v1/agents/${first.json.agent.id}/turns`, {
      method: "POST",
      token: "dev:user_paid",
      body: { text: "   " },
    });
    assert.equal(empty.status, 400);

    const missing = await jsonRequest(`${url}/v1/agents/agt_missing/session`, {
      token: "dev:user_paid",
    });
    assert.equal(missing.status, 404);
  } finally {
    if (handle != null) await handle.stop();
    await loaded.dispose();
  }
});

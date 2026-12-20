#!/usr/bin/env node
/*
 * test-windows-provider-presets.mjs - every `jsonc preset-test=<name>` block
 * of docs/windows.md is a customModels provider entry users paste
 * into claude-desktop-extra.jsonc. This harness reads those blocks FROM THE
 * DOC (so doc and test cannot drift), and runs each one through the real
 * modules:
 *
 *   js/custom_models_main.js    - electron shimmed, a temp profile dir, the
 *                                 block written as the hand-owned .jsonc,
 *                                 the same way test-custom-models-main.mjs
 *                                 loads it: config validation, the picker
 *                                 entries, the session environment;
 *   js/custom_models_gateway.js - the in-app forwarder main starts (on win32
 *                                 127.0.0.1 behind a secret path), with its
 *                                 outbound hop recorded and answered on
 *                                 127.0.0.1: where a request for each listed
 *                                 id goes, with which headers and model id.
 *
 * No request leaves this machine. It proves the configurations, not the
 * providers. Runs in the repo as is (custom models load on win32 upstream).
 */
import { readFileSync, mkdtempSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import Module from "node:module";
import http from "node:http";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const DOC = join(ROOT, "docs/windows.md");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };

// The origin each documented entry must keep - pinned here independently of
// the doc, from the provider documentation / probes of 2026-12-15 listed in
// the doc's matrix. A typo in a doc URL fails here instead of in a session.
const EXPECTED_ORIGIN = {
  deepseek: "https://api.deepseek.com",
  kimi: "https://api.moonshot.ai",
  glm: "https://api.z.ai",
  minimax: "https://api.minimax.io",
  openrouter: "https://openrouter.ai",
  together: "https://api.together.ai",
  "nvidia-nim-litellm": "http://127.0.0.1:4000",
  "groq-litellm": "http://127.0.0.1:4000"
};
// Hosts that speak OpenAI only: no entry may point at them directly (the
// router would post Anthropic Messages to <host>/v1/messages - a 404).
const OPENAI_ONLY_HOSTS = ["integrate.api.nvidia.com", "api.groq.com"];
const PLACEHOLDER_RE = /^<YOUR_[A-Z0-9_]+>$/;
const TEST_KEY = (name) => "test-key-" + name + "-0123456789";

// ---- extract the blocks ------------------------------------------------------
const doc = readFileSync(DOC, "utf8");
const blocks = [];
for (const m of doc.matchAll(/^```jsonc preset-test=([a-z0-9-]+)\r?\n([\s\S]*?)\r?\n```/gm)) {
  blocks.push({ name: m[1], text: m[2] });
}
// The module's own JSONC rules (strings first, so a // in a URL survives).
function stripJsonc(s) {
  return s.replace(/("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m, q) => q || "")
    .replace(/("(?:[^"\\]|\\.)*")|,(\s*[}\]])/g, (m, q, c) => q || c);
}

const MATRIX = (doc.split(/^### Compatibility matrix\s*$/m)[1] || "").split(/^#{2,3} /m)[0];
ok(MATRIX.split("\n").filter((l) => l.startsWith("| ")).length >= 9, "the doc has its compatibility matrix");
console.log("blocks in docs/windows.md: " + blocks.map((b) => b.name).join(", "));
ok(blocks.length === Object.keys(EXPECTED_ORIGIN).length &&
   blocks.every((b) => EXPECTED_ORIGIN[b.name]),
   "the doc has exactly the pinned preset blocks (" + blocks.length + ")");
ok(new Set(blocks.map((b) => b.name)).size === blocks.length, "block names are unique");

// ---- the recording hop: the forwarder's outbound requests end here -----------
// requestUpstream is the gateway's transport seam: each provider or Anthropic
// hop is recorded (URL, headers, body) and answered by a server on 127.0.0.1.
const hops = [];
const recorder = http.createServer((req, res) => {
  const i = Number(req.url.split("/")[2]);
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    if (hops[i]) hops[i].body = Buffer.concat(chunks).toString("utf8");
    res.writeHead(200, { "content-type": "application/json" });
    res.end('{"id":"msg_x","type":"message","role":"assistant","content":[],"usage":{"input_tokens":1,"output_tokens":1}}');
  });
});
await new Promise((r) => recorder.listen(0, "127.0.0.1", r));
const REC_PORT = recorder.address().port;
function requestUpstream(url, o) {
  // The Anthropic hop passes the origin as url and the path separately.
  const i = hops.push({ url: o.path ? new URL(o.path, url).href : url.href, hop: o.hop, headers: o.headers }) - 1;
  return http.request({ host: "127.0.0.1", port: REC_PORT, path: "/rec/" + i, method: o.method, headers: o.headers });
}
const header = (hop, name) => {
  const h = (hop && hop.headers) || {};
  const k = Object.keys(h).find((x) => x.toLowerCase() === name.toLowerCase());
  return k === undefined ? undefined : String(h[k]);
};

// ---- module loaders (as test-custom-models-main.mjs) ---------------------------
function loadMain(profileDir) {
  const handlers = {};
  const diag = [];
  const electron = {
    app: { getPath: () => profileDir, on: () => {} },
    ipcMain: { handle: (ch, fn) => { handlers[ch] = fn; } }
  };
  const sandbox = {
    require: (m) => (m === "electron" ? electron : Module.createRequire(import.meta.url)(m)),
    process: { platform: "win32", env: {}, pid: 4242 }, console, Buffer, URL, AbortController, TextEncoder, TextDecoder,
    setTimeout, clearTimeout, setImmediate, clearImmediate, setInterval, clearInterval,
    fetch: () => Promise.reject(new Error("no network in this test"))
  };
  sandbox.globalThis = sandbox;
  sandbox.__cdbDiag = (l) => diag.push(l);
  const ctx = vm.createContext(sandbox);
  vm.runInContext(readFileSync(join(ROOT, "js/sender_guard.js"), "utf8"), ctx);
  // The build embeds the forwarder ahead of main; its hops go to the recorder.
  vm.runInContext(readFileSync(join(ROOT, "js/custom_models_gateway.js"), "utf8"), ctx);
  const G = sandbox.__cdbCmGateway;
  const gws = [];
  sandbox.__cdbCmGateway = { create: (o) => { const g = G.create(Object.assign({}, o, { requestUpstream })); gws.push(g); return g; } };
  vm.runInContext(readFileSync(join(ROOT, "js/custom_models_main.js"), "utf8"), ctx);
  return { h: handlers, api: sandbox.__cdbCustomModels, diag, gws };
}
const sender = { sender: { getURL: () => "https://claude.ai/code", isDestroyed: () => false } };
function bootstrap() {
  return {
    model_selector_config: [
      { id: "ccd", models: [{ id: "claude-opus-5", name: "Opus 5", section: "main", thinking: { type: "effort",
        effort_options: [{ id: "low", name: "Low" }, { id: "high", name: "High" }, { id: "max", name: "Max" }] } }] },
      { id: "code", models: [{ id: "claude-opus-5", name: "Opus 5", section: "main" }] }
    ],
    model_selector_state: [{ id: "ccd", model: "claude-opus-5" }, { id: "code", model: "claude-opus-5" }]
  };
}
const ANTHROPIC = "https://api.anthropic.com/v1/messages";
function messagesInit(model) {
  return {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01",
      "anthropic-beta": "oauth-2025-04-20,context-1m-2025-08-07",
      authorization: "Bearer sk-ant-oat-SUBSCRIPTION-TOKEN", "x-claude-code-session-id": "11111111-2222-3333-4444-555555555555" },
    body: JSON.stringify({ model, max_tokens: 1024, stream: false,
      messages: [{ role: "user", content: "hi" }],
      tools: [{ name: "Read", description: "reads", input_schema: { type: "object", properties: {} } }],
      tool_choice: { type: "auto" } })
  };
}

// Writes `providers` as the hand-owned .jsonc (with comments kept, the way a
// user pastes them) and returns everything the two halves produced.
async function runConfig(providerTexts, keys) {
  const dir = mkdtempSync(join(tmpdir(), "cdb-win-presets-"));
  let text = providerTexts.join(",\n");
  for (const [ph, key] of keys) text = text.split(ph).join(key);
  writeFileSync(join(dir, "claude-desktop-extra.jsonc"),
    "{\n  // pasted from docs/windows.md\n  \"customModels\": {\n    \"enabled\": true,\n    \"providers\": [\n" +
    text + "\n    ]\n  }\n}\n");
  const main = loadMain(dir);
  const read = await main.h["cdb-cm:pref-read"](sender);
  const cfg = main.api.readConfig();
  await main.api.whenRouting();
  // The session environment as the app builds it (cliEnv() is async).
  const base = { PATH: "C:\\Windows", ANTHROPIC_BASE_URL: "https://api.anthropic.com" };
  const env = Object.assign({}, base, await main.api.cliEnv(base));
  const gwEnv = main.gws.length ? main.gws[main.gws.length - 1].env() : {};
  const routesLeft = existsSync(join(dir, "custom-models", "routes.json"));
  const boot = main.api.enrichBootstrap(bootstrap(), cfg);
  return { dir, main, read, cfg, env, gwEnv, base: gwEnv.ANTHROPIC_BASE_URL, routesLeft, boot };
}
// One Messages request through the forwarder, as the CLI sends it.
async function send(r, model) {
  const before = hops.length;
  const res = await fetch(r.base + "/v1/messages?beta=true", messagesInit(model));
  await res.text();
  return { status: res.status, hop: hops[before] };
}
function done(r) {
  try { r.main.api.stopGateway(); } catch (e) {}
  rmSync(r.dir, { recursive: true, force: true });
}

// ---- each block alone ----------------------------------------------------------
const parsed = [];
for (const b of blocks) {
  console.log("\n--- " + b.name);
  let raw = null;
  try { raw = JSON.parse(stripJsonc(b.text)); } catch (e) { ok(false, b.name + ": block is valid JSONC (" + e.message + ")"); continue; }
  ok(raw && typeof raw === "object" && !Array.isArray(raw), b.name + ": block is one provider object");
  ok(typeof raw.apiKey === "string" && PLACEHOLDER_RE.test(raw.apiKey),
     b.name + ": the key is a <YOUR_...> placeholder, never a real key (" + raw.apiKey + ")");
  ok(!raw.headers || !Object.keys(raw.headers).some((k) => /^(authorization|x-api-key|cookie)$/i.test(k)),
     b.name + ": no credential is carried in headers");
  const host = (() => { try { return new URL(raw.baseUrl).host; } catch (e) { return ""; } })();
  ok(!OPENAI_ONLY_HOSTS.includes(host), b.name + ": does not point the Anthropic router at an OpenAI-only host (" + host + ")");
  // The matrix states the same base URL (a gateway entry: the matrix says
  // "through a gateway" for its provider).
  ok(raw.preset === "gateway" && host.startsWith("127.0.0.1") ? /through a gateway/.test(MATRIX)
     : MATRIX.includes("`" + raw.baseUrl + "`"),
     b.name + ": the compatibility matrix names its base URL");
  parsed.push({ b, raw });

  const key = TEST_KEY(b.name);
  const r = await runConfig([b.text], [[raw.apiKey, key]]);
  const warnings = r.main.diag.filter((l) => /\[custom-models\] config:/.test(l));
  ok(warnings.length === 0, b.name + ": the module's validation logs no warning" + (warnings.length ? " - " + warnings.join(" | ") : ""));
  ok(r.read.ok === true && r.read.enabled === true && r.read.configured === true && r.read.source === "jsonc-locked",
     b.name + ": pref-read reports it on, configured, locked by the .jsonc");
  const p = r.cfg.providers[0];
  ok(r.cfg.providers.length === 1 && p && p.id === raw.id, b.name + ": accepted as provider " + raw.id);
  if (!p) { rmSync(r.dir, { recursive: true, force: true }); continue; }
  ok(new URL(p.baseUrl).origin === EXPECTED_ORIGIN[b.name], b.name + ": base URL origin " + new URL(p.baseUrl).origin);
  ok(p.keySource === "value" && p.apiKey === key, b.name + ": the key is resolved from the entry");
  ok(!raw.preset || p.preset === raw.preset, b.name + ": preset " + (raw.preset || "(none)") + " is known to the module");
  ok(p.models.length === raw.models.length && p.shadowed.length === 0,
     b.name + ": all " + raw.models.length + " model(s) accepted, none shadow an Anthropic id");
  raw.models.forEach((m, i) => {
    const got = p.models[i];
    ok(got && got.id === m.id && got.webSearch === (m.webSearch !== false) && got.vision === (m.vision !== false),
       b.name + ": model " + m.id + " keeps its id, webSearch and vision flags");
  });
  if (raw.headers) {
    ok(Object.keys(raw.headers).every((k) => p.headers && p.headers[k] === raw.headers[k]),
       b.name + ": custom headers survive validation");
  }

  // Picker: every listed id is in both Code-tab surfaces.
  const listed = p.models.flatMap((m) => r.main.api.listedIds(m));
  const surf = (id) => (r.boot && r.boot.model_selector_config.find((s) => s.id === id) || { models: [] }).models.map((m) => m.id);
  ok(listed.length >= p.models.length && listed.every((id) => surf("ccd").includes(id) && surf("code").includes(id)),
     b.name + ": picker lists " + listed.join(", "));

  // Session env: on win32 the forwarder is a 127.0.0.1 base URL behind a
  // secret path; the key stays in the app (not in the env, not on disk).
  ok(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{64}$/.test(r.base || "") && !("ANTHROPIC_UNIX_SOCKET" in r.gwEnv),
     b.name + ": the local forwarder listens on 127.0.0.1 behind a secret path");
  const sess = await r.main.api.spawnEnv(Object.assign({}, r.env), { model: listed[0] });
  ok(sess && sess.ANTHROPIC_BASE_URL === r.base && !JSON.stringify(sess).includes(key),
     b.name + ": a session on " + listed[0] + " is pointed at the forwarder, without the key in its environment");
  ok(!r.routesLeft, b.name + ": no routes.json with the key in the profile");

  // Routing: a request for each listed id leaves for <baseUrl>/v1/messages.
  for (const m of p.models) {
    for (const id of r.main.api.listedIds(m)) {
      const { status, hop } = await send(r, id);
      const body = hop && hop.body ? JSON.parse(hop.body) : {};
      const url = hop ? hop.url.split("?")[0] : "";
      ok(status === 200 && hop && hop.hop === "provider" && url === p.baseUrl + "/v1/messages", b.name + ": " + id + " -> " + (hop && hop.url));
      ok(header(hop, "x-api-key") === key && header(hop, "authorization") === undefined &&
         !/oauth/.test(header(hop, "anthropic-beta") || ""),
         b.name + ": " + id + " carries the provider key, never the subscription's Authorization or oauth beta");
      ok(!raw.headers || Object.keys(raw.headers).every((k) => header(hop, k) === raw.headers[k]),
         b.name + ": " + id + " carries the entry's custom headers");
      ok(body.model === m.id && Array.isArray(body.tools) && body.tools[0].name === "Read" &&
         body.tool_choice && body.tool_choice.type === "auto",
         b.name + ": " + id + " reaches the provider as model " + body.model + " with its tools");
    }
  }
  // A Claude model in the same session still goes to Anthropic untouched.
  const c = await send(r, "claude-opus-5");
  ok(c.status === 200 && c.hop && c.hop.hop === "upstream" && c.hop.url.split("?")[0] === ANTHROPIC &&
     header(c.hop, "authorization") === "Bearer sk-ant-oat-SUBSCRIPTION-TOKEN" && JSON.parse(c.hop.body).model === "claude-opus-5",
     b.name + ": a Claude model in the same session still goes to Anthropic, unchanged");
  done(r);
}

// ---- all blocks together: several providers, one switch -------------------------
{
  console.log("\n--- all providers together");
  const keys = parsed.map(({ b, raw }) => [raw.apiKey, TEST_KEY(b.name)]);
  // Placeholders shared by two blocks (the LiteLLM key) get one stand-in.
  const uniq = [...new Map(keys).entries()];
  const r = await runConfig(parsed.map(({ b }) => b.text), uniq);
  // OpenRouter's moonshotai/kimi-k3.1-pro and Together's moonshotai/Kimi-K3.1-Pro
  // differ only by case, which the forwarder cannot tell apart: the second one
  // is skipped with a warning (docs/windows.md says so under Together).
  const CASE_TWIN = /provider together: moonshotai\/Kimi-K3\.1-Pro would be listed as .* only by case/;
  const totalModels = parsed.reduce((s, { raw }) => s + raw.models.length, 0) - 1;
  const warnings = r.main.diag.filter((l) => /\[custom-models\] config:/.test(l));
  ok(warnings.length === 1 && CASE_TWIN.test(warnings[0]),
     "with every provider loaded, the only warning is Together's case twin of OpenRouter's Kimi K3.1 Pro" +
     (warnings.length ? " - " + warnings.join(" | ") : ""));
  ok(r.cfg.providers.length === parsed.length, "all " + parsed.length + " providers accepted side by side");
  const aliases = r.cfg.providers.flatMap((p) => p.models.map((m) => m.alias));
  ok(aliases.length === totalModels && new Set(aliases).size === totalModels,
     "all " + totalModels + " models routed under distinct ids");
  const keyOf = new Map(uniq);
  let right = 0;
  for (const p of r.cfg.providers) {
    const { raw } = parsed.find((x) => x.raw.id === p.id);
    for (const m of p.models) {
      const { hop } = await send(r, r.main.api.listedIds(m)[0]);
      if (hop && hop.url.split("?")[0] === p.baseUrl + "/v1/messages" && header(hop, "x-api-key") === keyOf.get(raw.apiKey) &&
          JSON.parse(hop.body).model === m.id) right++;
    }
  }
  ok(right === totalModels, "switching between models: each one reaches its own provider with its own key (" + right + "/" + totalModels + ")");
  done(r);
}

// ---- why the OpenAI-only hosts are documented as "no" ----------------------------
{
  console.log("\n--- OpenAI-only base URLs (documented as not routable)");
  const r = await runConfig([JSON.stringify({ id: "nim-direct", baseUrl: "https://integrate.api.nvidia.com/v1",
    apiKey: "test-key-nim-direct-0123456789", models: [{ id: "moonshotai/kimi-k3.1-pro" }] })], []);
  const { hop } = await send(r, "claude-moonshotai/kimi-k3.1-pro[1m]");
  ok(hop && hop.url.split("?")[0] === "https://integrate.api.nvidia.com/v1/messages",
     "an OpenAI base URL loses its /v1 and gets Anthropic Messages at /v1/messages (" + (hop && hop.url) +
     ") - the route NVIDIA answers 404, hence the LiteLLM entry");
  done(r);
}

recorder.close();
console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);

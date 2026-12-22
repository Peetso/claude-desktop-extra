#!/usr/bin/env node
/*
 * test-windows-installer.mjs - packaging/windows/Install-ClaudeExtra.ps1
 * replacing an installed app while something still uses its files. Runs the
 * whole script in Windows PowerShell 5.1 (what Install.cmd starts) against a
 * throwaway install folder with a stand-in app:
 *   - a helper left running from app\ (Chrome keeps chrome-native-host.exe
 *     alive) is ended, even when something starts it again, and the same
 *     program running from another folder is left alone;
 *   - a file held open by anything else fails the install or uninstall with
 *     the installed app complete, never half deleted;
 *   - a running claude.exe is refused, and an install cut off between its two
 *     folder moves is put back.
 *
 * The script finds the Start Menu and Desktop through the shell, which no
 * environment variable redirects, so the copy under test has those two lines
 * replaced: the real shortcuts are never touched. Windows only (exit 3 = skip).
 */
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, copyFileSync, readdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

if (process.platform !== "win32") { console.log("  SKIP the installer runs on Windows only"); process.exit(3); }

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const PS = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
const PROGRAM = join(process.env.SystemRoot, "System32/ping.exe");   // any small program that keeps running
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); }
  else { fail++; console.log("  FAIL " + n); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (c) => c.exitCode === null && c.signalCode === null;

const scratch = mkdtempSync(join(tmpdir(), "cdb-inst-"));
const children = new Set();
const start = (exe, args = ["-n", "300", "127.0.0.1"]) => {
  const c = spawn(exe, args, { stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
  c.on("error", () => {});
  children.add(c);
  return c;
};

// The smallest asar the installer accepts: a header with index.pre.js, and
// that file carrying the profile module's name.
function asar(file, text) {
  const body = Buffer.from(text);
  const json = Buffer.from(JSON.stringify({ files: { ".vite": { files: { build: { files: {
    "index.pre.js": { size: body.length, offset: "0" } } } } } } }));
  const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4)]);
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(padded.length + 8, 4);
  head.writeUInt32LE(padded.length + 4, 8); head.writeUInt32LE(json.length, 12);
  writeFileSync(file, Buffer.concat([head, padded, body]));
}
function makeApp(dir, version) {
  mkdirSync(join(dir, "resources"), { recursive: true });
  copyFileSync(PROGRAM, join(dir, "claude.exe"));
  copyFileSync(PROGRAM, join(dir, "resources/chrome-native-host.exe"));
  asar(join(dir, "resources/app.asar"), "globalThis.__cdbWinProfileDir");
  for (const f of ["a.txt", "resources/m.txt", "z.txt"]) writeFileSync(join(dir, f), version);
}
const FILES = ["a.txt", "claude.exe", "resources/app.asar", "resources/chrome-native-host.exe", "resources/m.txt", "z.txt"];

let source = readFileSync(join(ROOT, "packaging/windows/Install-ClaudeExtra.ps1"), "utf8");
for (const [name, line] of [
  ["Programs", "$StartMenuDir = Join-Path ([Environment]::GetFolderPath('Programs')) $AppName"],
  ["Desktop", "$DesktopDir = [Environment]::GetFolderPath('Desktop')"]]) {
  if (source.split(line).length !== 2) { console.log("  FAIL installer line moved, cannot isolate the test: " + line); process.exit(1); }
  source = source.replace(line, () => line.replace(`[Environment]::GetFolderPath('${name}')`, `(Join-Path $env:APPDATA '${name}')`));
}
if (/GetFolderPath/.test(source)) { console.log("  FAIL the installer reads another shell folder: isolate it here first"); process.exit(1); }

let n = 0;
function setup() {
  const base = join(scratch, "c" + ++n);
  const c = { base, inst: join(base, "inst"), app: join(base, "inst/app"), pkg: join(base, "pkg"), roaming: join(base, "roaming") };
  makeApp(c.app, "old"); makeApp(join(c.pkg, "app"), "new");
  mkdirSync(join(c.roaming, "Desktop"), { recursive: true });
  writeFileSync(join(c.pkg, "Install-ClaudeExtra.ps1"), source);
  c.run = (...args) => new Promise((done) => {
    const p = spawn(PS, ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(c.pkg, "Install-ClaudeExtra.ps1"), "-InstallDir", c.inst, ...args],
      { env: { ...process.env, APPDATA: c.roaming, LOCALAPPDATA: join(base, "local") }, windowsHide: true });
    let out = ""; p.stdout.on("data", (d) => out += d); p.stderr.on("data", (d) => out += d);
    p.on("close", (status) => done({ status, out: out.replace(/\s+/g, " ") }));
  });
  c.complete = (v) => FILES.every((f) => existsSync(join(c.app, f))) && ["a.txt", "resources/m.txt", "z.txt"].every((f) => readFileSync(join(c.app, f), "utf8") === v);
  c.leftovers = () => readdirSync(c.inst).filter((f) => /^app\./.test(f));
  return c;
}

const cases = {
  async "helper left running"() {
    const c = setup();
    const helper = start(join(c.app, "resources/chrome-native-host.exe"));
    const other = join(c.base, "official"); makeApp(other, "official");
    const theirs = start(join(other, "resources/chrome-native-host.exe"));
    await sleep(300);
    ok(alive(helper) && alive(theirs), "helper: both stand-ins are running before the install");
    const r = await c.run();
    ok(r.status === 0 && c.complete("new"), "helper: the update installs");
    ok(!alive(helper), "helper: the one from the install folder was ended");
    ok(alive(theirs), "helper: the same program from another folder still runs");
    ok(c.leftovers().length === 0, "helper: no app.new / app.old left");
    if (r.status !== 0) console.log(r.out);
  },
  async "helper started again"() {
    const c = setup();
    let on = true, starts = 0;
    const exe = join(c.app, "resources/chrome-native-host.exe");
    const again = () => { if (!on || !existsSync(exe) || readFileSync(join(c.app, "a.txt"), "utf8") !== "old") return;
      starts++; start(exe).on("exit", () => setTimeout(() => { try { again(); } catch {} }, 5)); };
    again(); await sleep(300);
    const r = await c.run(); on = false;
    ok(starts >= 1 && r.status === 0 && c.complete("new"), "restarted helper: the update installs");
    if (r.status !== 0) console.log(r.out);
  },
  async "file in use"() {
    const c = setup();
    const lock = start(PS, ["-NoProfile", "-Command", `$f=[IO.File]::Open('${join(c.app, "resources/m.txt")}','Open','Read','Read'); 'locked'; Start-Sleep 300`]);
    await new Promise((r) => lock.stdout.once("data", r));
    const r = await c.run();
    ok(r.status !== 0 && /in use/.test(r.out) && /Nothing was changed/.test(r.out), "file in use: the install stops and says why");
    ok(c.complete("old"), "file in use: the installed app is complete");
    ok(c.leftovers().length === 0, "file in use: no app.new / app.old left");
    mkdirSync(join(c.roaming, "Programs/Claude Desktop Extra"), { recursive: true });
    const u = await c.run("-Uninstall");
    ok(u.status !== 0 && c.complete("old") && existsSync(join(c.roaming, "Programs/Claude Desktop Extra")), "file in use: the uninstall stops with everything in place");
    const gone = new Promise((done) => lock.on("exit", done)); lock.kill(); await gone;
    const again = await c.run();
    ok(again.status === 0 && c.complete("new"), "file in use: the next run installs once it is free");
  },
  async "app running"() {
    const c = setup();
    const app = start(join(c.app, "claude.exe"));
    const helper = start(join(c.app, "resources/chrome-native-host.exe"));
    await sleep(300);
    const r = await c.run();
    ok(r.status !== 0 && /is running from/.test(r.out) && c.complete("old"), "app running: refused, nothing changed");
    ok(alive(app) && alive(helper), "app running: neither the app nor its helper was ended");
  },
  async "cut off and uninstall"() {
    const c = setup();
    renameSync(c.app, join(c.inst, "app.old"));
    asar(join(c.pkg, "app/resources/app.asar"), "no extra code");
    const r = await c.run();
    ok(r.status !== 0 && c.complete("old"), "cut-off install: the old app is put back before a bad package is refused");
    const helper = start(join(c.app, "resources/chrome-native-host.exe"));
    await sleep(300);
    ok(alive(helper), "uninstall: the helper is running before it");
    const u = await c.run("-Uninstall");
    ok(u.status === 0 && !existsSync(c.inst) && !alive(helper), "uninstall: removes the app with a helper running");
    if (u.status !== 0) console.log(u.out);
  },
};

try {
  // Each case has its own folder, so they run side by side.
  await Promise.all(Object.entries(cases).map(([name, f]) => f().catch((e) => ok(false, name + ": " + (e.stack || e)))));
} finally {
  for (const c of children) if (alive(c)) c.kill();
  await sleep(500);
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

#!/usr/bin/env node
/*
 * test-windows-v19-layout.mjs - the shapes Anthropic's Windows 19.9903.1 moved
 * that the overlay re-fits (upstream's patches match v18.19841.1):
 *
 *   core/add_growthbook_overrides        the features-store setter builds a
 *     changed-key Set and reads a flag between the key count and the log line;
 *   community/add_feature_jira_tracker   (B) the session-manager accessor
 *     peeks a store and waits for LocalSessionManager first;
 *   community/add_feature_auto_archive_grace (G) the worktree inspection is a
 *     module call `await i.n(t.o,[a],{timeoutMs:p,classifyDirt:!0})`;
 *   community/add_feature_allow_non_anthropic_models (E) the Setup window's
 *     feature map is a member call (`JSON.stringify(v3o.supportedFeatures())`);
 *   community/add_feature_auto_archive_grace_ion  `var` declarations and the
 *     chunk-top `var local=import,...` alias list (real ion-dist only; the
 *     earlier shapes stay covered by scripts/tests/community/
 *     test-auto-archive-grace.mjs);
 *   community/add_feature_files_quick_open  a member call named like the
 *     fork wrapper is not a fork site.
 *
 * Synthetic fixtures (the other five) always run. With CDB_WIN_APP (a pristine app.asar.contents
 * of the Windows build) and CDB_ION_DIST (its extracted ion-dist) the patches
 * also run on the real bundle: staged like apply_patches.py, exit 0, node
 * --check, and a second run that changes nothing.
 *
 * Needs the compiled patches (make in patches/) of the overlaid sources
 * (scripts/windows/prepare-sources.sh) and python 3.10+ for the real staging.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, cpSync, readdirSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const P = (n) => join(ROOT, "patches", n);
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); } else { fail++; console.log("  FAIL " + n); } };
const run = (bin, file) => { const r = spawnSync(bin, [file], { encoding: "utf8" }); return { status: r.status, out: (r.stdout || "") + (r.stderr || "") }; };
for (const n of ["core/add_growthbook_overrides", "community/add_feature_jira_tracker", "community/add_feature_auto_archive_grace",
  "community/add_feature_allow_non_anthropic_models", "community/add_feature_auto_archive_grace_ion", "community/add_feature_files_quick_open", "windows/add_windows_profiles"]) {
  if (!existsSync(P(n))) { console.log("  FAIL patch binary missing (run make in patches/): " + P(n)); process.exit(1); }
}
const scratch = mkdtempSync(join(tmpdir(), "cdb-v19-"));
const onFile = (text, fn) => { const f = join(scratch, "f" + Math.random().toString(36).slice(2) + ".js"); writeFileSync(f, text); try { return fn(f); } finally { rmSync(f, { force: true }); } };
const check = (file) => spawnSync(process.execPath, ["--check", file]).status === 0;

try {
  // ------------------------------------------------------------- growthbook
  {
    const SETTER = 'function O4t(e,t,n=null){ug=t,K2t=n;let r=lg;lg=x4t(e);let i=Object.keys(lg).length,a=new Set(Object.entries(lg).filter((([e,t])=>w4t(r[e],t))).map((([e])=>e))),o=Object.keys(r).filter((e=>!(e in lg))),s=Ag("3808318891")!=="off";if([...a,...o].some((e=>!s||gg.has(e)))&&(E4t+=1),L.info("[growthbook] loaded %d features (%d changed)",i,a.size))void 0}';
    const OLD = 'function RZt(e,t,n=null){X_=t,cZt=n;let r=Y_;Y_=NZt(e);let i=Object.keys(Y_).length,a=0;L.info("[growthbook] loaded %d features (%d changed)",i,a)}';
    const PRE = "var ug,K2t,lg={},gg=new Set,E4t=0,L={info(){}},Ag=()=>\"on\",w4t=()=>!0,x4t=e=>e;";
    for (const [label, body] of [["19.9903.1 setter", SETTER], ["v6 setter", OLD]]) {
      onFile(PRE + body, (f) => {
        const r = run(P("core/add_growthbook_overrides"), f), t = readFileSync(f, "utf8");
        ok(r.status === 0 && t.split("=(globalThis.__cdbApplyGbOverrides||function(x){return x})(").length === 2 && check(f),
           "growthbook: " + label + " hooked once, parses" + (r.status === 0 ? "" : ": " + r.out.trim().split("\n").pop()));
        const again = run(P("core/add_growthbook_overrides"), f);
        ok(again.status === 0 && readFileSync(f, "utf8") === t && /already hooked/.test(again.out), "growthbook: " + label + " second run changes nothing");
      });
    }
    onFile(PRE + SETTER + SETTER.replace("O4t", "O5t"), (f) => {
      const r = run(P("core/add_growthbook_overrides"), f);
      ok(r.status !== 0 && /2 matches, expected 1/.test(r.out) && !readFileSync(f, "utf8").includes("__cdbApplyGbOverrides||"),
         "growthbook fails closed: two setters");
    });
    onFile(PRE + SETTER.replace("lg=x4t(e)", "lg=x4t(t)"), (f) => {
      const r = run(P("core/add_growthbook_overrides"), f);
      ok(r.status !== 0 && /0 matches/.test(r.out), "growthbook fails closed: the transform does not take the first parameter");
    });
  }

  // ------------------------------------------------------------- jira B
  {
    const B19 = 'async function QZ(){let e=fws.peek();if(e)return e;let t=ows("LocalSessionManager");t&&await t;let{claudeCodeSessionManager:n}=await Promise.resolve({claudeCodeSessionManager:{}});return pws(n),n}';
    const C = 'function CNn(e){return SNn.add(e),()=>{SNn.delete(e)}}';
    const body = (b) => '"use strict";var fws={peek(){}},ows=()=>null,pws=()=>{},SNn=new Set;var X={getClaudeCodeSessionManager:()=>QZ};' + b + ';var Y={onNativeViewAttached:()=>CNn};' + C + ";";
    onFile(body(B19), (f) => {
      const r = run(P("community/add_feature_jira_tracker"), f), t = readFileSync(f, "utf8");
      ok(r.status === 0 && t.includes(";globalThis.__cdbJiraSessions=QZ;async function QZ(){let e=fws.peek();") && check(f),
         "jira B: the 19.9903.1 accessor is captured" + (r.status === 0 ? "" : ": " + r.out.trim().split("\n").pop()));
      const again = run(P("community/add_feature_jira_tracker"), f);
      ok(again.status === 0 && readFileSync(f, "utf8") === t, "jira B: second run changes nothing");
    });
    for (const [label, b] of [
      ["returns another name than it checks", B19.replace("if(e)return e;", "if(e)return n;")],
      ["waits on another service", B19.replace("LocalSessionManager", "OtherManager")],
    ]) onFile(body(b), (f) => {
      const r = run(P("community/add_feature_jira_tracker"), f);
      ok(r.status !== 0 && /\[FAIL\] jira tracker: B/.test(r.out) && !readFileSync(f, "utf8").includes("__cdbJiraSessions="), "jira B fails closed: " + label);
    });
  }

  // ------------------------------------------------------------- archive grace G
  {
    const src = readFileSync(join(ROOT, "scripts/tests/community/test-auto-archive-grace.mjs"), "utf8");
    // upstream's 19.9903.1-shape fixture (named fixtureOld since v19.28495.1)
    const m = /const fixture(?:Old)? = `([\s\S]*?)`;\n/.exec(src);
    const OLD_CALL = "let v$=await i$.inspectSessionWorktree(null,r$);";
    ok(m && m[1].includes(OLD_CALL) && m[1].includes("i$={inspectSessionWorktree:async()=>null}"), "archive grace G: upstream's engine fixture found");
    if (m) {
      const v19 = m[1].replace("i$={inspectSessionWorktree:async()=>null}", "i$={n:async()=>null},w$={o:null},p$=5e3")
        .replace(OLD_CALL, "let v$=await i$.n(w$.o,[r$],{timeoutMs:p$,classifyDirt:!0});");
      onFile(v19, (f) => {
        const r = run(P("community/add_feature_auto_archive_grace"), f), t = readFileSync(f, "utf8");
        ok(r.status === 0 && /applied \(7\/7\)/.test(r.out) && check(f) &&
           /&&await this\.__cdbGrace\(\)\.wait\(r\$,d\$\)\)return;let v\$=await i\$\.n\(w\$\.o,\[r\$\],\{timeoutMs:p\$,classifyDirt:!0\}\)/.test(t),
           "archive grace G: the late gate sits in front of the 19.9903.1 worktree inspection" + (r.status === 0 ? "" : ": " + r.out.trim().split("\n").pop()));
        const again = run(P("community/add_feature_auto_archive_grace"), f);
        ok(again.status === 0 && readFileSync(f, "utf8") === t, "archive grace G: second run changes nothing");
      });
      onFile(v19.replace("classifyDirt:!0", "classifyDirt:!1"), (f) => {
        const r = run(P("community/add_feature_auto_archive_grace"), f);
        ok(r.status !== 0 && !readFileSync(f, "utf8").includes("__cdbGrace"), "archive grace G fails closed: another call after the PR block");
      });
    }
  }

  // ------------------------------------------------------------- profiles
  // 19.9903.1 deletes CLAUDE_USER_DATA_DIR in packaged builds before upstream's
  // handler reads it. The patch puts the profile folder (from --profile only)
  // back right after that cleanup; a folder from the environment stays dropped.
  {
    const STRIP = 'var Ye="ignoredUserDataDirEnv";function Xe(e){let t=globalThis;e.CLAUDE_USER_DATA_DIR&&t[Ye]===void 0&&(t[Ye]=e.CLAUDE_USER_DATA_DIR),delete e.CLAUDE_USER_DATA_DIR,delete e.SSLKEYLOGFILE}';
    const HANDLER = 'if(process.env.CLAUDE_USER_DATA_DIR){let e=process.env.CLAUDE_USER_DATA_DIR;y.app.setPath("userData",e),y.app.setPath("logs",e)}' +
      'if(!process.env.CLAUDE_USER_DATA_DIR){y.app.setPath("userData","C:\\\\L\\\\Claude-3p")}';
    const V19 = '"use strict";var y=require("electron");' + STRIP + 'y.app.isPackaged&&!0&&Xe(process.env),void 0;' + HANDLER;
    // Runs a patched index.pre.js with electron stubbed; returns the final paths.
    const boot = (file, argv, env) => {
      const paths = { appData: "C:\\R", userData: "C:\\R\\Claude" };
      const app = { isPackaged: true, getPath: (n) => paths[n], setPath: (n, v) => { paths[n] = v; }, exit() {} };
      const electron = { app, dialog: { showErrorBox() {} }, shell: { openExternal() {} } };
      const proc = { platform: "win32", argv: ["claude.exe"].concat(argv), env: Object.assign({ LOCALAPPDATA: scratch }, env) };
      // path.win32, as in the Windows app: the harness also runs on Linux (CI).
      const sb = { require: (m) => (m === "electron" ? electron : m === "path" ? require("path").win32 : require(m)),
        process: proc, console, Date, Math, String, JSON };
      sb.globalThis = sb;
      vm.runInNewContext(readFileSync(file, "utf8"), vm.createContext(sb));
      return { paths, env: proc.env, g: sb };
    };
    onFile(V19, (f) => {
      const r = run(P("windows/add_windows_profiles"), f), t = readFileSync(f, "utf8");
      ok(r.status === 0 && t.includes("Xe(process.env),/*__CDB_WIN_PROFILE_DIR__*/(globalThis.__cdbWinProfileDir&&") && check(f),
         "profiles: the restore sits right after the 19.9903.1 env cleanup call" + (r.status === 0 ? "" : ": " + r.out.trim().split("\n").pop()));
      const again = run(P("windows/add_windows_profiles"), f);
      ok(again.status === 0 && readFileSync(f, "utf8") === t && /restore already follows/.test(again.out), "profiles: second run changes nothing");
      const a = boot(f, ["--profile=work"], {});
      ok(a.paths.userData === "C:\\R\\Claude-work" && a.paths.logs === "C:\\R\\Claude-work" && a.env.CLAUDE_USER_DATA_DIR === "C:\\R\\Claude-work",
         "profiles: --profile=work ends in %APPDATA%\\Claude-work, logs too, not the default 3P folder");
      const b = boot(f, [], {});
      ok(b.paths.userData === "C:\\L\\Claude-3p" && !("CLAUDE_USER_DATA_DIR" in b.env), "profiles: no profile runs as shipped (upstream's own folder)");
      const c = boot(f, [], { CLAUDE_USER_DATA_DIR: "C:\\evil" });
      ok(c.paths.userData === "C:\\L\\Claude-3p" && !("CLAUDE_USER_DATA_DIR" in c.env) && c.g.ignoredUserDataDirEnv === "C:\\evil",
         "profiles: a CLAUDE_USER_DATA_DIR from the environment is still dropped (upstream's protection kept)");
      const d = boot(f, ["--profile=work"], { CLAUDE_USER_DATA_DIR: "C:\\evil" });
      ok(d.paths.userData === "C:\\R\\Claude-work", "profiles: with --profile, the environment's folder is still ignored");
    });
    for (const [label, text] of [
      ["two cleanup calls", V19.replace("void 0;", "Xe(process.env);")],
      ["cleanup call after the handler", '"use strict";var y=require("electron");' + STRIP + HANDLER + "Xe(process.env);"],
      ["two cleanup functions", V19.replace("var Ye=", 'function Xf(e){delete e.CLAUDE_USER_DATA_DIR}var Ye=')],
    ]) onFile(text, (f) => {
      const r = run(P("windows/add_windows_profiles"), f);
      ok(r.status === 1 && !readFileSync(f, "utf8").includes("__CDB_WIN_PROFILE"), "profiles fails closed: " + label);
    });
    onFile('"use strict";var y=require("electron");' + HANDLER, (f) => {
      const r = run(P("windows/add_windows_profiles"), f);
      ok(r.status === 0 && check(f) && boot(f, ["--profile=work"], {}).paths.userData === "C:\\R\\Claude-work",
         "profiles: a bundle without the cleanup (v7 shape) still isolates the profile");
      const t = readFileSync(f, "utf8"), again = run(P("windows/add_windows_profiles"), f);
      ok(again.status === 0 && readFileSync(f, "utf8") === t, "profiles: v7 shape second run changes nothing");
    });
    if (process.env.CDB_WIN_APP) {
      const pre = join(process.env.CDB_WIN_APP, ".vite", "build", "index.pre.js");
      onFile(readFileSync(pre, "latin1"), (f) => {
        const r = run(P("windows/add_windows_profiles"), f);
        ok(r.status === 0 && /restored after upstream's env cleanup `[\w$]+\(process\.env\)`/.test(r.out) && check(f),
           "real 19.9903.1 index.pre.js: profile restore applied, parses" + (r.status === 0 ? "" : ": " + r.out.trim().split("\n").pop()));
      });
    }
  }

  // ------------------------------------------------------------- files quick open
  {
    const W = 'function Gun(e,t,n,{exitsOnSigterm:r=!1}={}){return u.utilityProcess.fork(e,t,n)}';
    const H = 'let o=Gun(r,[],{serviceName:t,stdio:"pipe",...this.opts.env&&{env:this.opts.env()}},n);';
    onFile('"use strict";' + W + H.replace("o=Gun(", "o=x.Gun("), (f) => {
      const r = run(P("community/add_feature_files_quick_open"), f);
      ok(r.status !== 0 && !readFileSync(f, "utf8").includes("env:Object.assign({},process.env)"), "files quick open fails closed: `x.Gun(` is not the wrapper");
    });
    onFile('"use strict";' + W + H, (f) => {
      const r = run(P("community/add_feature_files_quick_open"), f);
      ok(r.status === 0 && readFileSync(f, "utf8").includes('o=Gun(r,[],{serviceName:t,stdio:"pipe",env:Object.assign({},process.env),'), "files quick open: the wrapper call itself is patched");
    });
  }

  // ------------------------------------------------------------- the real bundle
  const APP = process.env.CDB_WIN_APP, ION = process.env.CDB_ION_DIST;
  const PY = [process.env.PYTHON3, "python3", "python"].filter(Boolean).find((p) =>
    spawnSync(p, ["-c", "import sys; sys.exit(sys.version_info < (3, 10))"]).status === 0);
  if (!APP || !existsSync(join(APP, ".vite/build/index.js")) || !PY) console.log("  SKIP real bundle: set CDB_WIN_APP to a pristine app.asar.contents (and have python 3.10+)");
  else {
    const staged = join(scratch, "staged.js");
    const st = spawnSync(PY, ["-I", "-c", "import sys;sys.path.insert(0,sys.argv[1]);import apply_patches as ap;from pathlib import Path;" +
      "t=Path(sys.argv[2]);p=ap.chunk_parts(t);Path(sys.argv[3]).write_bytes(ap.concat_parts(p) if p else t.read_bytes())",
      join(ROOT, "scripts"), join(APP, ".vite/build/index.js"), staged], { encoding: "utf8" });
    ok(st.status === 0, "real bundle: index.js staged with its chunks" + (st.status === 0 ? "" : ": " + st.stderr));
    if (readFileSync(staged, "latin1").includes("__cdb")) console.log("  SKIP real bundle: " + APP + " is already patched");
    else for (const n of ["core/add_growthbook_overrides", "community/add_feature_jira_tracker", "community/add_feature_auto_archive_grace",
      "community/add_feature_allow_non_anthropic_models"]) {
      const f = join(scratch, "real.js"); cpSync(staged, f);
      const r = run(P(n), f), t = readFileSync(f);
      ok(r.status === 0 && !t.equals(readFileSync(staged)), "real bundle: " + n + " applies" + (r.status === 0 ? "" : ": " + r.out.trim().split("\n").filter((l) => /FAIL|rror/.test(l)).join(" | ")));
      const again = run(P(n), f);
      ok(again.status === 0 && readFileSync(f).equals(t), "real bundle: " + n + " second run changes nothing");
      rmSync(f, { force: true });
    }
  }
  if (!ION || !existsSync(join(ION, "assets/v1"))) console.log("  SKIP real ion-dist: set CDB_ION_DIST to an extracted ion-dist");
  else {
    const dir = join(scratch, "ion-real");
    // The patch reads only assets/v1/*.js (and index.html marks an ion-dist).
    mkdirSync(join(dir, "assets/v1"), { recursive: true }); cpSync(join(ION, "index.html"), join(dir, "index.html"));
    for (const n of readdirSync(join(ION, "assets/v1"))) if (n.endsWith(".js")) cpSync(join(ION, "assets/v1", n), join(dir, "assets/v1", n));
    const before = new Map(readdirSync(join(dir, "assets/v1")).map((n) => [n, readFileSync(join(dir, "assets/v1", n))]));
    if ([...before.values()].some((b) => b.includes("cdb-archive-grace-ui"))) console.log("  SKIP real ion-dist: already patched");
    else {
      const r = run(P("community/add_feature_auto_archive_grace_ion"), dir);
      const changed = [...before.keys()].filter((n) => !readFileSync(join(dir, "assets/v1", n)).equals(before.get(n)));
      ok(r.status === 0 && changed.length === 2 && changed.every((n) => check(join(dir, "assets/v1", n))),
         "real ion-dist: archive grace UI patches the notice and the rail chunk, both parse: " + (r.status === 0 ? changed.join(", ") : r.out.trim()));
      const snap = changed.map((n) => readFileSync(join(dir, "assets/v1", n)));
      const again = run(P("community/add_feature_auto_archive_grace_ion"), dir);
      ok(again.status === 0 && changed.every((n, i) => readFileSync(join(dir, "assets/v1", n)).equals(snap[i])), "real ion-dist: second run changes nothing");
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

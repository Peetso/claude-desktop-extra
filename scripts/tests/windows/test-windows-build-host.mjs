#!/usr/bin/env node
/*
 * test-windows-build-host.mjs - the host side of the Windows build, which runs
 * on Linux (CI) and in Git Bash on Windows:
 *   - scripts/windows/prepare-sources.sh: the overlay applies to a fresh copy,
 *     the copy holds git's normalized bytes (no CRLF from a core.autocrlf=true
 *     checkout, a blob committed with CRLF kept as committed), and
 *     `git -C DEST diff` gives the overlay back byte for byte;
 *   - scripts/windows/zip_tree.py, the stand-in for `zip -qr -X [-n EXT]` when
 *     there is no zip binary: the archive holds the tree with zip's names,
 *     stores the -n suffix, deflates the rest, and the helper fails closed;
 *   - scripts/windows/build-windows.sh routes both archives through it and
 *     no longer calls python3 / make / zip directly.
 *
 * Runs from the repo or from a prepared copy (it reads scripts/windows/ next
 * to it). Needs bash, git and python 3.10+ (python3 or python).
 */
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync, existsSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const WIN = join(ROOT, "scripts/windows");
let pass = 0, fail = 0;
const ok = (c, n) => { if (c) { pass++; console.log("  ok   " + n); }
  else { fail++; console.log("  FAIL " + n); } };
const slash = (p) => p.replace(/\\/g, "/");
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: "utf8", ...opts });

const PYTHON = [process.env.PYTHON3, "python3", "python"].filter(Boolean).find((p) =>
  run(p, ["-c", "import sys; sys.exit(sys.version_info < (3, 10))"]).status === 0);
for (const [tool, args] of [["bash", ["-c", "true"]], ["git", ["--version"]]]) {
  if (run(tool, args).status !== 0) { console.log("  SKIP " + tool + " is not available"); process.exit(3); }
}
if (!PYTHON) { console.log("  SKIP no python 3.10+ (python3 or python)"); process.exit(3); }

const scratch = mkdtempSync(join(tmpdir(), "cdb-win-host-"));
try {
  // ---------------------------------------------------------------- prepare-sources.sh
  // From the repo: prepare a fresh copy and check it. From a prepared copy
  // (its one commit is the pristine copy, made by prepare-sources.sh) the copy
  // itself is checked: prepare-sources.sh cannot run from it, its working tree
  // already carries the overlay.
  {
    const subject = run("git", ["-C", ROOT, "log", "-1", "--format=%s %ae"]).stdout.trim();
    const count = run("git", ["-C", ROOT, "rev-list", "--count", "HEAD"]).stdout.trim();
    const prepared = subject === "pristine overlay@localhost" && count === "1";
    let dest = ROOT;
    if (!prepared) {
      dest = join(scratch, "src");
      const r = run("bash", [slash(join(WIN, "prepare-sources.sh")), slash(dest)]);
      ok(r.status === 0 && /Windows overlay applied/.test(r.stdout), "prepare-sources: the overlay applies to a fresh copy" +
         (r.status === 0 ? "" : ": " + r.stderr.trim().split("\n").slice(-3).join(" | ")));
      const again = run("bash", [slash(join(WIN, "prepare-sources.sh")), slash(dest)]);
      ok(again.status !== 0 && /is not empty/.test(again.stderr), "prepare-sources: refuses a folder that is not empty");
    } else console.log("  (prepared copy: checking it in place; run from the repo to prepare a fresh one)");
    const overlay = readFileSync(join(WIN, "upstream-overlay.patch"));
    const diff = run("git", ["-C", dest, "diff"], { encoding: "buffer", maxBuffer: 64 << 20 });
    ok(diff.status === 0 && Buffer.compare(diff.stdout, overlay) === 0, "prepare-sources: `git -C DEST diff` is the overlay, byte for byte");
    // Files the overlay leaves alone hold their committed bytes; none of the
    // checked text files has CRLF line ends (Install.cmd is committed with them).
    for (const f of ["patches/Makefile", "scripts/apply_patches.py", "scripts/run-feature-tests.sh", "scripts/windows/build-windows.sh",
      "scripts/windows/prepare-sources.sh", "js/extra_settings_main.js", "packaging/windows/Install.cmd"]) {
      const inDest = readFileSync(join(dest, f));
      const blob = run("git", ["-C", dest, "cat-file", "blob", "HEAD:" + f], { encoding: "buffer", maxBuffer: 64 << 20 });
      const changed = run("git", ["-C", dest, "diff", "--quiet", "--", f]).status !== 0;
      const crlf = inDest.includes(Buffer.from("\r\n"));
      ok(blob.status === 0 && (changed || Buffer.compare(inDest, blob.stdout) === 0) &&
         (f.endsWith(".cmd") ? crlf === blob.stdout.includes(Buffer.from("\r\n")) : !crlf),
         "prepare-sources: " + f + (changed ? " (overlaid)" : "") + " holds git's bytes, " + (f.endsWith(".cmd") ? "line ends as committed" : "LF line ends"));
    }
    // The overlaid Makefile: on Windows nim writes NAME.exe, and NAME (what the
    // orchestrator, the probe and the harnesses run) is a copy of it.
    const mk = readFileSync(join(dest, "patches/Makefile"), "utf8");
    ok(/ifeq \(\$\(OS\),Windows_NT\)\nEXE  := \.exe/.test(mk) && /-o:\$@\$\(EXE\) \$< /.test(mk) &&
       /ifneq \(\$\(EXE\),\)\n\t@\$\(NODE\) -e "require\('fs'\)\.copyFileSync\(process\.argv\[1\], process\.argv\[2\]\)" \$@\$\(EXE\) \$@\nendif/.test(mk),
       "prepare-sources: the Makefile builds NAME.exe on Windows and copies it to the extensionless NAME");
    const make = ["make", "mingw32-make"].find((m) => run(m, ["--version"]).status === 0);
    if (make && process.platform === "win32" && run("nim", ["--version"]).status === 0) {
      const t = "windows/add_windows_update_notice";
      const r = run(make, ["-C", slash(join(dest, "patches")), t]);
      const bin = join(dest, "patches", t);
      ok(r.status === 0 && existsSync(bin) && existsSync(bin + ".exe") &&
         Buffer.compare(readFileSync(bin), readFileSync(bin + ".exe")) === 0 &&
         run(bin, []).status === 1 && /Usage/.test(run(bin, []).stdout),
         "Makefile on Windows: " + t + " and " + t + ".exe are the same binary, and the extensionless one runs" +
         (r.status === 0 ? "" : ": " + r.stderr.trim().split("\n").slice(-2).join(" | ")));
    } else console.log("  SKIP Makefile build check: needs Windows, nim and make/mingw32-make");
  }

  // ---------------------------------------------------------------- zip_tree.py
  const ZIP = join(WIN, "zip_tree.py");
  const tree = join(scratch, "tree");
  mkdirSync(join(tree, "app/resources/app.asar.unpacked/node_modules/x"), { recursive: true });
  mkdirSync(join(tree, "app/empty"), { recursive: true });
  writeFileSync(join(tree, "app/claude.exe"), Buffer.alloc(4096, 7));
  writeFileSync(join(tree, "app/resources/app.asar"), "asar ".repeat(1000));
  writeFileSync(join(tree, "app/resources/app.asar.unpacked/node_modules/x/a.node"), "native");
  writeFileSync(join(tree, "inner.zip"), "PK not really");
  writeFileSync(join(tree, "README.txt"), "readme\r\n");
  const inspect = (file) => {
    const r = run(PYTHON, ["-I", "-c",
      "import sys,json,zipfile\nz=zipfile.ZipFile(sys.argv[1])\n" +
      "print(json.dumps({'bad':z.testzip(),'e':[[i.filename,i.compress_type,i.file_size,len(i.extra)] for i in z.infolist()]}))", file]);
    return r.status === 0 ? JSON.parse(r.stdout) : null;
  };
  {
    const out = join(scratch, "app.zip");
    const r = run(PYTHON, ["-I", ZIP, out, join(tree, "app"), "."]);
    const z = r.status === 0 ? inspect(out) : null;
    ok(r.status === 0 && z && z.bad === null, "zip_tree: `zip -qr -X OUT .` equivalent writes a valid archive" + (r.status === 0 ? "" : ": " + r.stderr));
    const names = z ? z.e.map((e) => e[0]) : [];
    ok(JSON.stringify(names) === JSON.stringify(["claude.exe", "empty/", "resources/", "resources/app.asar", "resources/app.asar.unpacked/",
      "resources/app.asar.unpacked/node_modules/", "resources/app.asar.unpacked/node_modules/x/", "resources/app.asar.unpacked/node_modules/x/a.node"]),
       "zip_tree: names relative to DIR, forward slashes, directories included, no ./ entry: " + JSON.stringify(names));
    ok(z && z.e.filter((e) => !e[0].endsWith("/")).every((e) => e[1] === 8 && e[3] === 0), "zip_tree: files deflated, no extra fields (-X)");
    ok(z && z.e.find((e) => e[0] === "claude.exe")[2] === 4096, "zip_tree: sizes kept");
    if (run("unzip", ["-v"]).status === 0) {
      const t = run("unzip", ["-tq", slash(out)]);
      ok(t.status === 0, "zip_tree: unzip -t accepts the archive: " + t.stdout.trim());
    }
    const twice = run(PYTHON, ["-I", ZIP, out, join(tree, "app"), "."]);
    ok(twice.status !== 0 && /exists/.test(twice.stderr), "zip_tree: refuses to add to an existing archive");
  }
  {
    const out = join(scratch, "outer.zip");
    const r = run(PYTHON, ["-I", ZIP, "--store", ".zip", out, scratch, "tree"]);
    const z = r.status === 0 ? inspect(out) : null;
    const inner = z && z.e.find((e) => e[0] === "tree/inner.zip"), readme = z && z.e.find((e) => e[0] === "tree/README.txt");
    ok(r.status === 0 && z.e[0][0] === "tree/", "zip_tree: `zip -qr -X -n .zip OUT NAME` equivalent keeps NAME/ as the top folder");
    ok(inner && inner[1] === 0 && readme && readme[1] === 8, "zip_tree: the --store suffix is stored, other files deflated");
  }
  for (const [label, args] of [
    ["an entry outside DIR", [join(scratch, "bad1.zip"), tree, "../src"]],
    ["a missing entry", [join(scratch, "bad2.zip"), tree, "nope"]],
    ["a DIR that is not a folder", [join(scratch, "bad3.zip"), join(tree, "README.txt"), "."]],
    ["OUT inside the tree", [join(tree, "app", "self.zip"), tree, "."]],
  ]) {
    const r = run(PYTHON, ["-I", ZIP, ...args]);
    ok(r.status === 1 && /\[zip_tree\] ERROR/.test(r.stderr) && !existsSync(args[0]), "zip_tree fails closed: " + label);
  }
  {
    let linked = false;
    try { symlinkSync(join(tree, "README.txt"), join(tree, "app", "link.txt")); linked = true; } catch { /* no symlink right on Windows */ }
    if (linked) {
      const out = join(scratch, "link.zip");
      const r = run(PYTHON, ["-I", ZIP, out, join(tree, "app"), "."]);
      ok(r.status === 1 && /symlink/.test(r.stderr), "zip_tree fails closed: a symlink in the tree");
      rmSync(join(tree, "app", "link.txt"));
    } else console.log("  SKIP zip_tree symlink case: cannot create a symlink here");
  }

  // ---------------------------------------------------------------- build-windows.sh
  {
    const src = readFileSync(join(WIN, "build-windows.sh"), "utf8").replace(/\r\n/g, "\n");
    const code = src.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
    ok(run("bash", ["-n", slash(join(WIN, "build-windows.sh"))]).status === 0, "build-windows.sh: parses (bash -n)");
    ok(!/(^|[\s;(|&])python3 /m.test(code.replace(/for cand in [^\n]*python3 python; do/, "").replace(/"python3 \(3\.10[^"]*"/, "")),
       "build-windows.sh: python runs through the detected interpreter, not a bare python3");
    ok(!/(^|[\s;(|&])zip -/m.test(code.replace(/\( cd "\$dir" && zip -qr -X \$\{store:\+-n "\$store"\} "\$out" "\$@" \)/, "")),
       "build-windows.sh: both archives go through zip_tree (zip, or zip_tree.py without it)");
    ok(/zip_tree "\$STAGE\/app\.zip" "\$APP_TREE" "" \./.test(code) && /zip_tree "\$ZIP" "\$WORK" \.zip "\$NAME"/.test(code),
       "build-windows.sh: app.zip and the package zip keep zip's -X / -n .zip layout");
    ok(/"\$MAKE_CMD" -C "\$SRC\/patches"/.test(code) && !/(^|[\s;(|&])make -C/m.test(code), "build-windows.sh: make is the detected make (make or mingw32-make)");
    ok(!/<\(py/.test(code) && !/<\(python/.test(code), "build-windows.sh: no process substitution handed to node (Windows node cannot open /dev/fd)");
    ok(/'lib\/net45\/\*\*'/.test(code) && /want_files/.test(code), "build-windows.sh: the nupkg extract is complete and checked against the archive's list");
    ok(/if \[ "\$HOST_WINDOWS" = 1 \]; then\n\s*tr -d '\\r' < "\$WORK\/ion-dist\.list" \| tr '\\\\' '\/'/.test(code) &&
       /grep -qx 'pack \*: \/index\.html' "\$WORK\/ion-dist\.list"/.test(code),
       "build-windows.sh: on Windows asar's backslash paths in the ion-dist read-back become slashes before the checks");
    ok(!/grep -[A-Za-z]*(i[A-Za-z]*F|F[A-Za-z]*i)/.test(code) && /awk 'tolower\(\$0\) == "ion-dist\.asar"'/.test(code),
       "build-windows.sh: no grep -i with -F (Git for Windows' grep 3.0 aborts on it); the ion-dist.asar record is matched case-blind by awk");
    ok(/PKG_DIR="\$SRC\/packaging\/windows"\ncp "\$PKG_DIR\/Install-ClaudeExtra\.ps1"/.test(code) && !/PKG_DIR="\$REPO_DIR/.test(code),
       "build-windows.sh: the installer files come from the prepared sources (git's bytes), not the checkout's working files");
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

console.log(`\n  ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

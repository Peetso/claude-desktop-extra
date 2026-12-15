# @patch-target: app.asar.contents/.vite/build/index.pre.js
# @patch-type: nim
#
# Windows build only (patches/windows/ is applied by
# scripts/windows/build-windows.sh, never by the Linux packages).
#
# Multi-profile on Windows: prefix js/windows_profiles_main.js after
# "use strict"; of index.pre.js - package.json's `main`, which reads
# CLAUDE_USER_DATA_DIR, sets userData and logs, and takes the single-instance
# lock BEFORE it requires index.js, so index.js (where the other patches
# inject) would be too late. It does the Linux launcher's job for a Start Menu shortcut
# that runs `claude.exe --profile=NAME`: points CLAUDE_USER_DATA_DIR (which
# upstream reads itself), CLAUDE_CONFIG_DIR and CLAUDE_PROFILE at the profile,
# and routes claude:// sign-in callbacks to the profile that opened the auth
# page. See the header of the JS file.
#
# Break risk: LOW - the "use strict"; anchor, upstream's CLAUDE_USER_DATA_DIR
# handler in index.pre.js, and (19.9903.1+) the call to upstream's env cleanup
# function, all asserted below. To find them again:
#   grep -ao 'process.env.CLAUDE_USER_DATA_DIR){.\{0,80\}' index.pre.js
#   grep -ao '.\{60\}delete [a-zA-Z_]*.CLAUDE_USER_DATA_DIR' index.pre.js

import std/[os, strutils]
import regex

const PROFILES_JS = staticRead("../../js/windows_profiles_main.js")
const MARKER = "/*__CDB_WIN_PROFILES__*/"
# Upstream moves userData (and logs) to CLAUDE_USER_DATA_DIR when it is set:
# `if(...,process.env.CLAUDE_USER_DATA_DIR){let e=process.env.CLAUDE_USER_DATA_DIR;
# E.app.setPath("userData",e),...}`. The profile switch depends on it, so its
# absence fails the build. Groups 0 and 1 must be the same identifier.
let upstreamSiteRe =
  re2"""process\.env\.CLAUDE_USER_DATA_DIR\)\{let ([\w$]+)=process\.env\.CLAUDE_USER_DATA_DIR;[\w$]+\.app\.setPath\("userData",([\w$]+)\)"""

proc upstreamSites(s: string): int =
  for m in s.findAll(upstreamSiteRe):
    if s[m.group(0)] == s[m.group(1)]:
      inc result

# From 19.9903.1 a packaged build deletes CLAUDE_USER_DATA_DIR from its
# environment at startup, before the handler above reads it:
# `function Xe(e){...delete e.CLAUDE_USER_DATA_DIR,...}` called as
# `y.app.isPackaged&&!A9&&Xe(process.env)` ("signed builds ignore it"). That
# protection stays: a folder handed in through the environment is still
# dropped. The profile module never takes the folder from the environment; it
# derives it from the validated --profile name (%APPDATA%\Claude-NAME) and
# keeps it in globalThis.__cdbWinProfileDir. Sub-patch B puts that value into
# CLAUDE_USER_DATA_DIR directly AFTER upstream's cleanup call, so upstream's
# own handler (and every later `process.env.CLAUDE_USER_DATA_DIR` check that
# skips the 3P / MSIX folder switching) sees the profile. With no profile the
# expression does nothing and the app runs exactly as shipped.
let stripDefRe = re2"""function ([\w$]+)\(([\w$]+)\)\{[^{}]*?delete ([\w$]+)\.CLAUDE_USER_DATA_DIR[,;}]"""
let envStripRe = re2"""delete [\w$]+\.CLAUDE_USER_DATA_DIR[,;})]"""
const RESTORE_MARKER = "/*__CDB_WIN_PROFILE_DIR__*/"
const RESTORE = RESTORE_MARKER &
  "(globalThis.__cdbWinProfileDir&&(process.env.CLAUDE_USER_DATA_DIR=globalThis.__cdbWinProfileDir))"

proc envStripSites(s: string): int =
  for _ in s.findAll(envStripRe):
    inc result

const EXPECTED_PATCHES = 3 # A (upstream handler asserted), B (restore after cleanup), C (injection)

proc apply*(input: string): string =
  result = input
  var patchesApplied = 0

  # A. Precondition: upstream still moves userData to CLAUDE_USER_DATA_DIR,
  # in this file, exactly once.
  let sites = upstreamSites(result)
  if sites == 1:
    echo "  [OK] upstream sets userData from CLAUDE_USER_DATA_DIR in index.pre.js (1 site)"
    inc patchesApplied
  else:
    echo "  [FAIL] expected 1 `if(process.env.CLAUDE_USER_DATA_DIR){let e=...;app.setPath(\"userData\",e)` " &
      "in index.pre.js, found " & $sites &
      " - the profile switch would not move userData; re-audit windows_profiles_main.js"

  # B. Restore the profile folder after upstream's environment cleanup.
  let restoreCount = result.count(RESTORE_MARKER)
  if restoreCount == 1:
    # Positive end-state: the expression sits right after a call to the
    # cleanup function (or, with no cleanup in this bundle, right after our
    # module), and that call comes before upstream's handler.
    let at = result.find(RESTORE_MARKER)
    let handlerAt = result.find("process.env.CLAUDE_USER_DATA_DIR){let ")
    var placed = false
    for m in result.findAll(stripDefRe):
      if result[m.group(1)] == result[m.group(2)]:
        let call = result[m.group(0)] & "(process.env),"
        if at >= call.len and result[at - call.len ..< at] == call:
          placed = true
    if envStripSites(result) == 0 and at >= PROFILES_JS.len and
        result[at - PROFILES_JS.len ..< at] == PROFILES_JS:
      placed = true
    if placed and handlerAt > at:
      echo "  [OK] profile folder restore already follows upstream's env cleanup (idempotent)"
      inc patchesApplied
    else:
      echo "  [FAIL] profile folder restore present but not directly after the cleanup call, " &
        "or after upstream's handler"
  elif restoreCount > 1:
    echo "  [FAIL] profile folder restore found " & $restoreCount & " times, expected 1"
  else:
    let strips = envStripSites(result)
    var defs: seq[string] = @[]
    for m in result.findAll(stripDefRe):
      if result[m.group(1)] == result[m.group(2)]:
        defs.add(result[m.group(0)])
    if strips == 0:
      # No cleanup in this bundle (v7 shape): restore right after our module,
      # inserted by C below. Recorded here, applied there.
      echo "  [OK] no env cleanup in this bundle; the restore follows the profiles module"
      inc patchesApplied
    elif strips != 1 or defs.len != 1:
      echo "  [FAIL] expected 1 function deleting CLAUDE_USER_DATA_DIR, found " & $strips &
        " delete site(s) and " & $defs.len & " matching function(s); re-audit index.pre.js"
    else:
      let call = defs[0] & "(process.env)"
      let n = result.count(call)
      let handlerAt = result.find("process.env.CLAUDE_USER_DATA_DIR){let ")
      let callAt = result.find(call)
      if n != 1:
        echo "  [FAIL] expected 1 call `" & call & "`, found " & $n
      elif handlerAt < 0 or callAt > handlerAt:
        echo "  [FAIL] `" & call & "` does not come before upstream's CLAUDE_USER_DATA_DIR handler"
      elif result[callAt + call.len] notin {',', ';'}:
        echo "  [FAIL] `" & call & "` is not followed by ',' or ';' - unexpected expression shape"
      else:
        # `X(process.env),<restore>` keeps the original ',' or ';' after it.
        let insertAt = callAt + call.len
        result = result[0 ..< insertAt] & "," & RESTORE & result[insertAt .. ^1]
        if result.count(RESTORE_MARKER) == 1:
          echo "  [OK] profile folder restored after upstream's env cleanup `" & call & "`"
          inc patchesApplied
        else:
          echo "  [FAIL] profile folder restore not present after insertion"

  # C. Injection. Idempotency: our marker present (positive end-state).
  if MARKER in result:
    echo "  [OK] Windows profiles module already present (idempotent)"
    inc patchesApplied
  else:
    if MARKER notin PROFILES_JS:
      echo "  [FAIL] windows_profiles_main.js lost its marker"
    else:
      # With no env cleanup in the bundle, the restore follows the module.
      let tail = if RESTORE_MARKER in result: "" else: RESTORE & ";"
      let strictPrefix = "\"use strict\";"
      if result.startsWith(strictPrefix):
        result = strictPrefix & PROFILES_JS & tail & result[strictPrefix.len .. ^1]
        echo "  [OK] Windows profiles module injected after \"use strict\""
      else:
        result = PROFILES_JS & tail & result
        echo "  [OK] Windows profiles module prepended"
      if MARKER in result and result.count(RESTORE_MARKER) == 1:
        inc patchesApplied
      else:
        echo "  [FAIL] Windows profiles module or folder restore not present after injection"

  if patchesApplied < EXPECTED_PATCHES:
    echo "  [FAIL] Only " & $patchesApplied & "/" & $EXPECTED_PATCHES &
      " patches applied"
    quit(1)

when isMainModule:
  if paramCount() != 1:
    echo "Usage: add_windows_profiles <path_to_index.pre.js>"
    quit(1)
  let filePath = paramStr(1)
  echo "=== Patch: add_windows_profiles ==="
  echo "  Target: " & filePath
  if not fileExists(filePath):
    echo "  [FAIL] File not found: " & filePath
    quit(1)
  let input = readFile(filePath)
  let output = apply(input)
  if output != input:
    writeFile(filePath, output)
    echo "  [PASS] Windows profiles installed"
  else:
    echo "  [OK] Already applied (no changes needed)"

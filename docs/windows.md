# Windows 11 (experimental)

A portable Windows build of Anthropic's official Claude Desktop with this project's extras:

- **Profiles**: several separate Claude instances side by side, each with its own sign-in, settings and Claude Code configuration.
- **Settings → Extra**, with these panels:
  - **Themes**: the [theme engine](themes.md), its bundled palettes and the <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>T</kbd> picker.
  - **Community**: the opt-in features. They are diff view modes, panel tabs and files quick open (<kbd>Ctrl</kbd>+<kbd>P</kbd>) in the [Code tab](code-tab.md); load large sessions in full; allow non-Anthropic models (3P gateways); the theme picker; developer tools; the [Jira issue tracker](jira-tracker.md) (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>J</kbd>); and the [auto-archive delay](auto-archive-grace.md) after a PR merges or closes.
  - **Models**: [custom models](custom-models.md) from other providers in the Code tab's picker.
  - **Anthropic**: [feature flag overrides](feature-flags.md).

Everything else is Anthropic's Windows app as shipped. Left out because Windows has its own, or they are Linux plumbing:

- the Linux fixes;
- Computer Use bridges, and with them Escape stops Computer Use (it runs a Linux bridge watcher in place of the X11 Escape grab);
- window controls, native titlebar and transparent window;
- the Quick Entry socket and `--toggle`/`--reload-theme` (Windows has its own Quick Entry shortcut; theme files are re-read when they change);
- the Deployment panel (Windows takes managed settings from the registry, `SOFTWARE\Policies\Claude`).

## Install

1. Download `claude-desktop-extra-<version>-windows-x64.zip` (or `-arm64`) from a `windows-v<version>` release, or from the artifacts of a **Build Windows** workflow run.
2. Unzip it and double-click **Install.cmd**. It unpacks the app (`app.zip` in the download) to `%LOCALAPPDATA%\Programs\Claude Desktop Extra` and adds **Claude (Extra)** to the Start Menu. No administrator rights are needed.
3. Windows may show "Windows protected your PC" for `Install.cmd`: click **More info → Run anyway**. See [Code signing](#code-signing) for why.

The app ships zipped inside the download because its deepest files are about 100 characters below the app folder. Unzipped by Explorer under a download folder, they can pass Windows' 260-character path limit ("Error 0x80010135: Path too long"); the installer unpacks them under its own short folder instead.

To update, quit Claude (Extra) and install the next zip the same way; data and sign-in are kept. Chrome may still be running the old version's `chrome-native-host.exe` for the browser extension: the installer ends it, and Chrome starts the new one when it needs it. If another program holds a file of the app, the installer stops and leaves the installed version as it was. The app does not update itself, but it tells you when there is a newer build: about a minute after start, then every 12 hours, it reads this repository's release list on GitHub, and when a `windows-v<version>` release is newer than the installed version it shows one dialog whose **Open download page** opens that release. It asks once per version (remembered in `claude-desktop-extra-update.json` in the profile's data folder), never downloads anything, and logs its checks to `claude-patches.log` (`[win-update]`). `CDB_UPDATE_NOTICE=0` in the environment turns it off. `Install.cmd -Uninstall` removes the app and its shortcuts and keeps the data.

**With the official app installed too:** the default profile uses the same data folder (`%APPDATA%\Claude`), so you stay signed in, but only one of the two runs at a time - quit the official app first. Sign-in links (`claude://`) may open either app; quit the one you are not signing in to.

**Sharing the Microsoft Store (MSIX) app's data:** Anthropic's installer keeps the official app's data in `%LOCALAPPDATA%\Claude-Data\claude_<id>`, so its local sessions, local projects and scheduled tasks do not show in this build. `Install.cmd -ShareOfficialData` links `%APPDATA%\Claude-official` to that folder and makes **Claude (Extra)** start profile `official`; that profile keeps Claude Code's default folder (`%USERPROFILE%\.claude`), the one the official app uses. The two apps cannot have the folder open together: the app locks it (`lockfile`, opened without sharing), and the lock holds through the link, so the second app quits at start. Local items do not sync between running apps; switch by quitting one. `Install.cmd -SeparateData` removes the link (never the data) and points the shortcut back at the build's own folder. Cowork sessions are listed but still run only in the official app.

## Code signing

Anthropic signs `claude.exe`. The build has to change it (see [How it is built](#how-it-is-built)), so its signature no longer verifies, and the build is not signed by anyone else. What that means:

- **SmartScreen.** Files from a downloaded zip carry the "downloaded from the internet" mark, so Windows may warn once when you run `Install.cmd`. The installer clears the mark, and the app it unpacks never had it, so starting Claude afterwards should not warn.
- **Smart App Control.** If it is on (Windows Security → App & browser control), Windows blocks apps whose signature is missing or broken, so this build will not start. Smart App Control has no per-app exception.
- **Antivirus** may look harder at an exe whose signature does not verify. The build changes only the 64-character asar hash inside it; `scripts/windows/asar_integrity.py` checks the old value before replacing it.

A signature of our own would need a code-signing certificate (an OV certificate from a certificate authority, or Microsoft's Artifact Signing, which only organizations or US/Canadian individuals can get) and the right to distribute Anthropic's app under that name. Even then SmartScreen and Smart App Control trust a new publisher only after it builds a reputation. The build is not signed for now; a signing step can be added to the **Build Windows** workflow if a project identity with a certificate exists.

## Profiles

```bat
Install.cmd -Profile work            :: adds "Claude (work)" to the Start Menu
Install.cmd -Profile work -Desktop   :: and to the desktop
Install.cmd -RemoveProfile work      :: removes the shortcut, keeps the data
```

A shortcut runs `claude.exe --profile=work`; `CLAUDE_PROFILE=work` in the environment does the same.

| | Default profile | Profile `work` |
|---|---|---|
| App data (sign-in, settings, logs, `claude-desktop-extra.json`) | `%APPDATA%\Claude` | `%APPDATA%\Claude-work` |
| Claude Code configuration | `%USERPROFILE%\.claude` | `%USERPROFILE%\.claude-work` |
| Window title | `Claude` | `Claude (work)` |

Names use letters, digits, `-` and `_`; an invalid name shows an error instead of starting the default profile. Each profile is its own instance (Electron's single-instance lock is per data folder). The folder comes from the profile name only. Since 19.9903.1 the app deletes a `CLAUDE_USER_DATA_DIR` it finds in the environment at startup (Anthropic's own protection; the build keeps it), so that variable cannot pick a data folder; the profile switch hands its folder to the app right after that cleanup.

**Signing in.** `claude://` callbacks always start `claude.exe` without a profile. As on Linux, a profile that opens a sign-in page in the browser leaves a timestamped marker in `%LOCALAPPDATA%\claude-desktop-extra\`; a callback that arrives within 5 minutes goes to the profile with the newest marker. Start one sign-in at a time.

Known limits: **Start at login** starts the default profile; all profiles share one taskbar group (tell them apart by the title); a named profile ignores the 3P (`Claude-3p`) data folder switch, because it pins its own folder.

## Custom models

Identical to Linux ([custom-models.md](custom-models.md)), with the Windows paths above. Tested provider entries (DeepSeek, Kimi, GLM, MiniMax, OpenRouter, Together, NVIDIA NIM and Groq) are in [Model providers](#model-providers-for-custom-models-windows-build) below.

Since Claude Code 2.1.339 the CLI loads no preload, so the routing runs in the app itself. A local forwarder (upstream's `js/custom_models_gateway.js`) listens on `127.0.0.1` behind a random secret path, and each local Code session gets `ANTHROPIC_BASE_URL=http://127.0.0.1:<port>/<secret>`. A space in the user folder no longer matters. When the forwarder is up, `claude-patches.log` shows `routing: local forwarder listening (127.0.0.1)`.

## Settings files

The extras keep their settings in the profile folder (`%APPDATA%\Claude`, or `%APPDATA%\Claude-<name>`):

- `claude-desktop-extra.json` is written by Settings → Extra.
- `claude-desktop-extra.jsonc` is yours to edit. Its keys are those of [docs/claude-desktop-extra.jsonc](claude-desktop-extra.jsonc).
- Your own themes go in `themes.d\`.

Save hand-edited files as **UTF-8 without a byte-order mark**: Notepad's default, or `Set-Content -Encoding utf8NoBOM` in PowerShell 7. Windows PowerShell 5.1's `>` and `Set-Content -Encoding UTF8` write encodings that some of these readers cannot parse.

## Logs

`%APPDATA%\Claude\logs\` (or `%APPDATA%\Claude-<name>\logs\`): `claude-patches.log` holds our lines (`[win-profiles]`, `[ExtraSettings]`, `[CustomThemes]`, `[custom-models]`, `[DiffViews]`, ...), `custom-models.log` the routed requests, `main.log` the app's own log.

## How it is built

`scripts/windows/build-windows.sh` runs on Linux, like the other packages, and in Git Bash on Windows (see [Building on Windows](#building-on-windows)):

1. Reads `https://downloads.claude.ai/releases/win32/<arch>/RELEASES` (what the official installer reads), downloads the full Squirrel `.nupkg` and checks its size and SHA1 against it.
2. Prepares the sources: `scripts/windows/prepare-sources.sh` copies the repo to a temp folder and applies `scripts/windows/upstream-overlay.patch` there (see [Staying in sync with upstream](#staying-in-sync-with-upstream)).
3. Extracts `app.asar` and the 3P setup window, and runs upstream's absorption probe (`scripts/check-upstream-absorbed.py`) on the pristine files over the Windows patch set only: a patch that changes nothing there means Anthropic now ships that feature on Windows itself, and the build fails until it is audited and taken out of `WINDOWS_PATCH_SET` (AGENTS.md Rule 4). Then it applies the Windows patch set from that copy:
   - `apply_patches.py --windows` runs the shared patches listed in `WINDOWS_PATCH_SET` (every core and community feature except the Linux window handling, the Quick Entry socket and the Linux profile URL routing), then everything in `patches/windows/`;
   - the allow-non-Anthropic-models patch of the 3P setup window runs on its files: since v4.29.0 they ship as `resources/ion-dist.asar`, which is extracted, patched and repacked to its place (older packages have a `resources/ion-dist` folder, patched in place). The strictness rules are the same as on Linux: a patch that does not match fails the build, and so does a layout that is neither of the two.
4. Repacks `app.asar` (same unpacked file set as Anthropic's, checked) and rewrites the asar integrity hash in `claude.exe`. On Windows, Electron's `EnableEmbeddedAsarIntegrityValidation` fuse is enforced, unlike on Linux: the exe refuses an archive whose header hash differs from the one it carries. `scripts/windows/asar_integrity.py` replaces that fixed-length hash in place, after checking that the old value matches the original archive. With the fuse on, Electron also aborts when it opens any other archive below the exe's folder whose record is missing or stale, so `ion-dist.asar`'s record is rewritten the same way (a package whose exe has none fails the build), and the build checks at the end that every record names its archive's hash. The exe is otherwise byte-identical; its Authenticode signature no longer verifies.
5. Drops the Squirrel updater (the build is portable and does not auto-update), checks that no path in the app is longer than 150 characters, packs the app as `app.zip` and zips it with `Install.cmd`, `Install-ClaudeExtra.ps1`, `README-Windows.txt` and `VERSION.txt`.

```bash
scripts/windows/build-windows.sh                    # current release, x64
scripts/windows/build-windows.sh --arch arm64
scripts/windows/build-windows.sh --nupkg AnthropicClaude-3.6556.2-full.nupkg --sha1 <SHA1>
```

Needs Node 24+, Nim with the `regex` package, `asar` (or `npx`), `curl`, `unzip` and `zip`. The **Build Windows** workflow (`.github/workflows/build-windows.yml`) builds both architectures, boots each on a Windows runner of its own architecture (x64 on `windows-latest`, arm64 on `windows-11-arm`) with a test profile (checking that the patched bundle loads and logs its startup lines), and publishes a release when run with `publish`.

### Building on Windows

The same script runs in Git Bash (MSYS) with the same checks; only the way each tool is found differs:

- **python**: the first of `$PYTHON3`, `python3`, `python` that is Python 3.10 or newer and actually runs (Windows' `python3` is often the Microsoft Store stub). It runs in UTF-8 mode and the CRs Windows Python writes to a pipe are dropped.
- **make**: `make`, else `mingw32-make`. On Windows nim writes `NAME.exe`; the overlaid `patches/Makefile` copies it to the extensionless `NAME` the orchestrator, the absorption probe and the test harnesses run.
- **zip**: Git Bash has `unzip` but no `zip`; `scripts/windows/zip_tree.py` writes the same layout (`zip -qr -X`, `-n .zip`) and reads the archive back, failing on any mismatch.
- **work folder**: `mktemp` under `$TMPDIR`. Set it to a short folder: the build stops if the work folder is longer than 60 characters, to stay under Windows' 260-character path limit.
- **sources**: `prepare-sources.sh` writes git's normalized bytes (LF) even from a `core.autocrlf=true` checkout, so the overlay applies.

```bash
export TMPDIR=C:/cdbt   # short
scripts/windows/build-windows.sh --nupkg AnthropicClaude-<version>-full.nupkg --sha1 <SHA1> --out dist
```

The absorption probe copies the 3P setup window (about 7,000 files) per ion patch; on Windows with real-time antivirus scanning this step takes several minutes.

The Windows version stream is not the Linux one (Windows usually ships first), so a Windows build can meet a bundle the patches were not yet re-fitted to; the build then fails like a Linux build would.

## Staying in sync with upstream

This fork follows [patrickjaja/claude-desktop-extra](https://github.com/patrickjaja/claude-desktop-extra), which ships the Linux packages.

- **The fork only adds files.** Its few edits to upstream files are kept in `scripts/windows/upstream-overlay.patch` and applied to a copy at build time, never committed in place:
  - the `win32` gates of the shipped features;
  - the Windows Settings → Extra nav and Community list (`js/extra_settings_page.js`);
  - Windows fixes:
    - git resolved from PATH only, with no console window, in diff views;
    - native path joins in files quick open;
    - drive-letter project folders (`C:\work`, `C:/work`) in the Jira tracker;
    - the theme caption colors, BOM-tolerant config reads, and no app menu in the theme picker;
    - the Windows 3P folder;
  - re-fits of upstream patches to shapes Anthropic's Windows build moved before the Linux one (19.9903.1): the GrowthBook features-store setter (`add_growthbook_overrides`), the Jira tracker's session-manager accessor, the archive-grace worktree-inspection anchor and its 3P UI chunks (`var` locals, chunk-top import aliases, an aside without capture handlers), the Setup window's feature map in allow-non-Anthropic-models, and a member call named like the fork wrapper in files quick open (not a fork site); `scripts/tests/windows/test-windows-v19-layout.mjs` covers each;
  - `apply_patches.py --windows`, the `windows` category of `scripts/run-feature-tests.sh`, the `patches/windows` Makefile rule and the Makefile's `NAME.exe` copy on Windows;
  - the Windows cases in the Extra settings DOM test.

  Custom models need no overlay any more: upstream took the fork's Windows changes for them (the `win32` gate and the 8.3 short path in [patrickjaja/claude-desktop-extra#295](https://github.com/patrickjaja/claude-desktop-extra/pull/295), the router accepting `claude.exe` in [#296](https://github.com/patrickjaja/claude-desktop-extra/pull/296)).

  So syncing master with upstream never conflicts. If upstream rewrites one of those lines, `prepare-sources.sh` fails loudly instead.
- **Automation:** the **Upstream Sync** workflow (`.github/workflows/upstream-sync.yml`) runs every 6 hours (04:51, 10:51, 16:51 and 22:51 UTC):
  1. syncs master with GitHub's "Sync fork";
  2. compares Anthropic's current Windows version with the newest `windows-v` release;
  3. when either moved, or an "Automatic update failed" issue is still open, runs Build Windows with `publish`.

  A failed check publishes nothing. The failure is reported in an issue (when Issues are enabled on the repo, otherwise in the run summary; GitHub also emails failed scheduled runs), with a ready-to-paste prompt for fixing it with Claude. While that issue is open, every run retries the build, so a fix merged to master ships on the next run, and a failure that persists comments on the issue at most once a day. A successful run closes the issue.

  The upstream **Version Check** workflow is for the Linux packages, which this fork does not publish; it is disabled in the Actions tab (a repository setting, so the sync does not turn it back on). New Windows versions are found by Upstream Sync.
- **Workflow files:** syncing upstream commits that change `.github/workflows/` needs a token with the workflow permission. Add a fine-grained personal access token as the `SYNC_TOKEN` repository secret (this repository only; Contents and Workflows: read and write).
- **Changing the overlay:**
  1. run `scripts/windows/prepare-sources.sh /tmp/src`;
  2. edit the files in `/tmp/src`;
  3. run `git -C /tmp/src diff > scripts/windows/upstream-overlay.patch`.

## Model providers for custom models (Windows build)

This page covers the providers people ask about most for [custom models](custom-models.md): NVIDIA NIM, OpenRouter, MiniMax, Moonshot Kimi, Zhipu GLM (Z.ai), DeepSeek, Groq and Together. For each one it gives:

- whether the current router can reach it,
- a `customModels.providers` entry you can paste into `claude-desktop-extra.jsonc`,
- the sign-in methods the provider officially supports,
- the known limitations.

It is a fork-only page. The feature itself is upstream's (`js/custom_models_main.js`, `js/custom_models_gateway.js`) and runs unchanged in the Windows build.

Last checked 2026-12-15. Each claim comes either from the provider's own documentation (linked) or from a request sent without a key, or with a deliberately invalid one, to the endpoint on that date ("probe"). No real key was used. Model ids change from month to month. Treat the ids below as examples and use **Fetch models** on the provider's card in Settings → Extra → Models to get the current list.

`node scripts/tests/windows/test-windows-provider-presets.mjs` reads every `jsonc preset-test=…` block on this page and feeds it through the real module. See [Verification](#verification).

### What the router supports today

The facts below come from the code, not from upstream's documentation.

| Capability | Today | Where |
|---|---|---|
| Wire protocol | **Anthropic Messages only.** Every routed request is `POST <baseUrl>/v1/messages`. There is no OpenAI `chat/completions` or `responses` adapter. | `js/custom_models_gateway.js` (`target = providerBase(p) + "/v1/messages"`) |
| Base URL | Any `http(s)` URL. A trailing `/`, `/v1` or `/v1/messages` is removed, so `https://host/v1` becomes `https://host` and requests go to `https://host/v1/messages`. | `normaliseProvider()` in `js/custom_models_main.js` |
| Auth sent to the provider | `x-api-key: <key>` only. The subscription's `Authorization` header and `oauth-*` betas never leave for another provider. | `outHeaders()` / `nativeHeaders()` in the forwarder |
| Where the key comes from | In this order: `apiKey` (inline), `apiKeyEnv` (a variable in the app's environment), `apiKeyFile` (`~/` or `~\` is expanded on Windows), then a key saved from the Settings page (`custom-models\secrets.json`). | `resolveKey()` |
| Key confinement | A saved key and saved headers go only to the origin they were saved for. `modelsUrl` must be on the same host. Redirects to another host are refused. | `sameOrigin()`, the forwarder's redirect check |
| Custom headers | `headers: { name: value }`, validated as HTTP tokens and added to every request. Plus `userAgent`, `sessionHeader` and `stripBillingHeader`. | `normaliseProvider()`, `applyProviderHeaders()` |
| Model ids | Any id matching `[A-Za-z0-9][A-Za-z0-9._:/-]{0,120}` (slashes are allowed, as in `moonshotai/kimi-k3.1-pro`). Each is listed to the CLI as `claude-<id>`, or `claude-<id>[1m]` for a 1M window. | `ID_RE`, `aliasFor()`, `listedIds()` |
| Several providers | Yes, any number. When two providers list the same id, each copy is listed as `claude-<provider>-<id>`. | `sharedAliases()` |
| Switching | Pick the model in the Code tab's picker, or use it as a sub-agent type (`Agent(subagent_type: "<name>")`). Routes apply live: the forwarder reads them from memory on every request. | `syncRoutes()` |

**Windows key storage.** `secrets.json` is written with mode `0600` inside a `0700` folder (the forwarder keeps the routes in memory; a `routes.json` left by an older build is deleted at start). On Windows those mode bits do nothing: Node maps them to the read-only attribute only. The real protection is the ACL of `%APPDATA%\Claude`, which by default gives access to your user, SYSTEM and Administrators. The same is true of an `apiKeyFile`. Neither is encrypted (nothing uses DPAPI or Electron `safeStorage`). Keep keys out of folders that sync to the cloud. Prefer the Settings page or `apiKeyFile` over an inline `apiKey` in the `.jsonc`, because people paste that file into bug reports.

### Compatibility matrix

| Provider | Protocol for this router | Base URL (`baseUrl`) | Auth | Works with current router | Why |
|---|---|---|---|---|---|
| DeepSeek | Anthropic Messages | `https://api.deepseek.com/anthropic` | API key (`x-api-key` or Bearer) | **yes** | Documented Anthropic API ([DeepSeek](https://api-docs.deepseek.com/guides/anthropic_api)). Upstream preset `deepseek`. |
| Moonshot Kimi | Anthropic Messages | `https://api.moonshot.ai/anthropic` (China: `https://api.moonshot.cn/anthropic`) | API key | **yes** | Documented for Claude Code ([Kimi](https://platform.kimi.ai/docs/guide/claude-code-kimi)). Probe: `x-api-key` is read. Upstream preset `kimi`. |
| Zhipu GLM (Z.ai) | Anthropic Messages | `https://api.z.ai/api/anthropic` (China: `https://open.bigmodel.cn/api/anthropic`) | API key | **yes** with a pay-as-you-go key; **partial** with a Coding Plan key | Endpoint documented ([Z.ai FAQ](https://docs.z.ai/devpack/faq)). Probe: `x-api-key` is read. The Coding Plan is "strictly limited to use within officially supported tools and products" (same page). Upstream presets `glm` / `glm-cn`. |
| MiniMax | Anthropic Messages | `https://api.minimax.io/anthropic` (China: `https://api.minimaxi.com/anthropic`) | API key | **partial** | Documented ([MiniMax](https://platform.minimax.io/docs/api-reference/text-anthropic-api)). Probe: the API asks for `X-Api-Key`. Only `tool_choice: auto` works, and `thinking: disabled` is refused on M4 / M3.1-Flash. Upstream preset `minimax`. |
| OpenRouter | Anthropic Messages | `https://openrouter.ai/api` | API key (`sk-or-v1-…`), Bearer or `x-api-key`. A key from OAuth PKCE works the same way. | **yes** | `/api/v1/messages` is documented ([OpenRouter](https://openrouter.ai/docs/api/api-reference/anthropic-messages/create-messages)). "For clients built on the Anthropic SDK, you can also send an API key … in the `x-api-key` header" ([auth](https://openrouter.ai/docs/api/reference/authentication)). Probe: `x-api-key` with a key in `sk-or-v1-` format reaches the user lookup. Upstream preset `openrouter`. |
| Together | Anthropic Messages | `https://api.together.ai` | API key (`x-api-key` or Bearer) | **partial** | Documented ([Together](https://docs.together.ai/docs/inference/messages-api)). Server tools (`web_search`, …) return 400 or are dropped, `cache_control` has no effect, and PDF blocks return 400. Set `"webSearch": false` on its models. No upstream preset: use the entry below. |
| NVIDIA NIM (hosted, `integrate.api.nvidia.com`) | OpenAI chat/completions | `https://integrate.api.nvidia.com/v1` (OpenAI) | API key (`nvapi-…`), Bearer | **no** directly; **partial** through a gateway (tool use untested) | The hosted catalog documents `POST /v1/chat/completions` only ([NVIDIA LLM APIs](https://docs.api.nvidia.com/nim/reference/llm-apis)). Probe: `/v1/messages` answers an Anthropic-shaped `404 model not found` for every catalog id, with or without a key header. That route is undocumented and unusable. Use LiteLLM (below). |
| NVIDIA NIM (self-hosted container) | Anthropic Messages | `http://<host>:8000` | Whatever you put in front of it | **yes** | NIM "exposes vLLM's Anthropic-compatible server at `/v1/messages`" ([NIM API reference](https://docs.nvidia.com/nim/large-language-models/reference/api-reference)). |
| Groq | OpenAI chat/completions | `https://api.groq.com/openai/v1` (OpenAI) | API key, Bearer | **no** directly; **partial** through a gateway (tool use untested) | Groq documents OpenAI compatibility only ([Groq](https://console.groq.com/docs/openai)). Probe: `/v1/messages`, `/openai/v1/messages` and `/anthropic/v1/messages` all return `404 Unknown request URL`. Use LiteLLM (below). |

"Partial" means it works, but with a documented restriction you have to configure around, listed in that provider's section.

#### Tool calling

Claude Code's turns send Anthropic `tools` with `tool_choice: {"type": "auto"}`. What each provider documents for that:

| Provider | Tool calling | Source |
|---|---|---|
| DeepSeek | Client tools supported. `auto` and `none` work. `any` and `tool` return 400 in thinking mode. | [DeepSeek](https://api-docs.deepseek.com/guides/anthropic_api) |
| Moonshot Kimi | Not covered by the Claude Code guide. Kimi documents the endpoint for Claude Code, which depends on tools. | [Kimi](https://platform.kimi.ai/docs/guide/claude-code-kimi) |
| Zhipu GLM (Z.ai) | The endpoint is documented as Claude Code's base URL, which depends on tools. No per-field list. | [Z.ai FAQ](https://docs.z.ai/devpack/faq) |
| MiniMax | `tool_choice` supports only `auto`. | [MiniMax](https://platform.minimax.io/docs/api-reference/text-anthropic-api) |
| OpenRouter | Per model: a model supports tools when `supported_parameters` in `/api/v1/models` contains `tools`. All three example models had it on 2026-12-15. | [OpenRouter models API](https://openrouter.ai/api/v1/models) |
| Together | `auto`, `any`, `tool` and `none`. Server tools return 400. | [Together](https://docs.together.ai/docs/inference/messages-api) |
| NVIDIA NIM | OpenAI `tools` on chat/completions, per model (check the model card). A self-hosted NIM needs `--enable-auto-tool-choice` and a `--tool-call-parser`, or `auto` returns 400. | [NIM tool calling](https://docs.nvidia.com/nim/large-language-models/latest/advanced-use-cases/tool-calling-and-mcp.html) |
| Groq | "All models hosted on Groq support tool use", as OpenAI function tools. | [Groq tool use](https://console.groq.com/docs/tool-use) |

Through LiteLLM, the `/v1/messages` endpoint takes Anthropic `tools` and `tool_choice` and can answer with `tool_use` blocks ([LiteLLM](https://docs.litellm.ai/docs/anthropic_unified)). That page does not say how it translates tool calls for each OpenAI-shaped provider, and this fork has not run that path end to end. Treat NVIDIA hosted and Groq tool use through the gateway as untested until you have run a session that calls a tool.

### Ready-to-paste entries

Each block below is one element of `customModels.providers` in `%APPDATA%\Claude\claude-desktop-extra.jsonc` (or `%APPDATA%\Claude-<profile>\…`). A full file looks like this:

```jsonc
{
  "customModels": {
    "enabled": true,
    "providers": [
      // paste one or more of the blocks below here, separated by commas
    ]
  }
}
```

Replace each `<YOUR_…>` placeholder. The key can also be given any of these ways instead:

- `"apiKeyEnv": "DEEPSEEK_API_KEY"`, a user environment variable that must be set before the app starts,
- `"apiKeyFile": "~\\.config\\deepseek.key"`,
- in Settings → Extra → Models. A provider defined in the `.jsonc` is locked on that page, so for a key saved from the page, add the provider there instead.

A provider in the `.jsonc` wins over one with the same `id` added on the page.

#### DeepSeek

Tools are supported. With thinking on, `tool_choice` `any` and `tool` return 400 ([source](https://api-docs.deepseek.com/guides/anthropic_api)). Claude Code's turns send `auto`, which works. `budget_tokens` is ignored. Anthropic's `web_search` tool runs server-side. `deepseek-v4-pro` does not read images.

```jsonc preset-test=deepseek
{
  "id": "deepseek",
  "preset": "deepseek",                       // effort low/high/max, 1M window
  "baseUrl": "https://api.deepseek.com/anthropic",
  "apiKey": "<YOUR_DEEPSEEK_API_KEY>",
  "modelsUrl": "https://api.deepseek.com/v1/models",
  "models": [
    { "id": "deepseek-flash", "name": "DeepSeek Flash" },
    { "id": "deepseek-v4-pro", "name": "DeepSeek V4 Pro", "vision": false }
  ]
}
```

#### Moonshot Kimi

Kimi's guide recommends `kimi-k3[1m]` for Claude Code. K3 "always reasons" ([source](https://platform.kimi.ai/docs/guide/claude-code-kimi)), so leave `thinking` at its default rather than `false`. For accounts in China, use `https://api.moonshot.cn/anthropic` (probe: same API, answers 401 without a key).

```jsonc preset-test=kimi
{
  "id": "kimi",
  "preset": "kimi",
  "baseUrl": "https://api.moonshot.ai/anthropic",
  "apiKey": "<YOUR_MOONSHOT_API_KEY>",
  "modelsUrl": "https://api.moonshot.ai/v1/models",
  "context": "1m",
  "models": [
    { "id": "kimi-k3", "name": "Kimi K3", "webSearch": false }
  ]
}
```

#### Zhipu GLM (Z.ai)

Use a **pay-as-you-go API key**. A GLM Coding Plan key reaches the same endpoint, but Z.ai limits the plan to "officially supported tools and products" ([FAQ](https://docs.z.ai/devpack/faq)), and this app is not on its list. The FAQ names GLM-5.4, GLM-5.3 and GLM-5.3-Flash as the plan's callable models. Z.ai's own examples spell the ids in lower case (`glm-4.7`, [source](https://docs.z.ai/scenario-example/develop-tools/claude)). Use **Fetch models** to confirm them. For mainland China, use `https://open.bigmodel.cn/api/anthropic` with a bigmodel.cn key.

```jsonc preset-test=glm
{
  "id": "glm",
  "preset": "glm",
  "baseUrl": "https://api.z.ai/api/anthropic",
  "apiKey": "<YOUR_ZAI_API_KEY>",
  "context": "1m",                            // OpenRouter lists GLM 5.x at ~1M (2026-12-15)
  "models": [
    { "id": "glm-5.4", "name": "GLM 5.4", "webSearch": false },
    { "id": "glm-5.3-flash", "name": "GLM 5.3 Flash", "webSearch": false }
  ]
}
```

#### MiniMax

The documented restrictions ([source](https://platform.minimax.io/docs/api-reference/text-anthropic-api)):

- `tool_choice` supports only `auto`. Claude Code's turns use `auto`, but a CLI feature that forces a specific tool fails on this provider.
- `thinking.type = "disabled"` is refused (error 2013) on MiniMax-M4, M4-Highspeed and M3.1-Flash. Never set `"thinking": false` on those models, and do not pick mode Off.
- `temperature` and `top_p` are fixed.

For mainland China, use `https://api.minimaxi.com/anthropic`.

```jsonc preset-test=minimax
{
  "id": "minimax",
  "preset": "minimax",
  "baseUrl": "https://api.minimax.io/anthropic",
  "apiKey": "<YOUR_MINIMAX_API_KEY>",
  "context": "1m",
  "models": [
    { "id": "MiniMax-M4", "name": "MiniMax M4", "webSearch": false },
    { "id": "MiniMax-M3.1-Flash", "name": "MiniMax M3.1 Flash", "webSearch": false }
  ]
}
```

#### OpenRouter

One key reaches many models. **Fetch models** sets each model's window from OpenRouter's public list, which also flags tool support (`supported_parameters` contains `tools`). `HTTP-Referer` and `X-OpenRouter-Title` are OpenRouter's optional attribution headers ([source](https://openrouter.ai/docs/api/reference/authentication)): leave them out if you do not want the app named. The key can come from an [OAuth PKCE sign-in](#openrouter-oauth-pkce) instead of the keys page.

```jsonc preset-test=openrouter
{
  "id": "openrouter",
  "preset": "openrouter",
  "baseUrl": "https://openrouter.ai/api",
  "apiKey": "<YOUR_OPENROUTER_API_KEY>",
  "modelsUrl": "https://openrouter.ai/api/v1/models",
  "headers": { "X-OpenRouter-Title": "Claude Desktop Extra" },   // optional attribution
  "models": [
    { "id": "moonshotai/kimi-k3.1-pro", "name": "Kimi K3.1 Pro (OpenRouter)", "context": "1m" },
    { "id": "z-ai/glm-5.4", "name": "GLM 5.4 (OpenRouter)", "context": "1m" },
    { "id": "minimax/minimax-m4", "name": "MiniMax M4 (OpenRouter)", "context": "1m" }
  ]
}
```

#### Together

The Anthropic endpoint is on `api.together.ai`, not `api.together.xyz` ([source](https://docs.together.ai/docs/inference/messages-api)). It does not run the server tools (`web_search`, `web_fetch`, `code_execution`), so every model is marked `"webSearch": false`. Pick a **Web search model** on another provider, or a Claude model, so that searches still work from these sessions. `cache_control` has no effect and PDF `document` blocks return 400. Images work on GLM-5.3 Flash, DeepSeek V4.1 Flash and Kimi K3.1 Pro only. `GET https://api.together.ai/v1/models` answers 401 without a key (probe), so **Fetch models** can use it. If you also use the OpenRouter entry above, the app skips Together's `moonshotai/Kimi-K3.1-Pro` and logs a warning: its id differs from OpenRouter's `moonshotai/kimi-k3.1-pro` only by case, and the forwarder cannot tell the two apart. Keep the one you want.

```jsonc preset-test=together
{
  "id": "together",
  "preset": "gateway",
  "baseUrl": "https://api.together.ai",
  "apiKey": "<YOUR_TOGETHER_API_KEY>",
  "modelsUrl": "https://api.together.ai/v1/models",
  "context": "200k",
  "models": [
    { "id": "moonshotai/Kimi-K3.1-Pro", "name": "Kimi K3.1 Pro (Together)", "webSearch": false },
    { "id": "zai-org/GLM-5.3", "name": "GLM 5.3 (Together)", "webSearch": false, "vision": false },
    { "id": "deepseek-ai/DeepSeek-V4.1-Flash-1017", "name": "DeepSeek V4.1 Flash (Together)", "webSearch": false }
  ]
}
```

#### NVIDIA NIM (hosted) and Groq, through a local LiteLLM gateway

Neither offers an Anthropic Messages endpoint (see the matrix), and the router speaks nothing else. So put [LiteLLM](https://docs.litellm.ai/docs/anthropic_unified) in between. It serves `POST /v1/messages` "for all LiteLLM supported providers" and translates to their OpenAI APIs. `nvidia_nim/…` reads `NVIDIA_NIM_API_KEY` and defaults to `https://integrate.api.nvidia.com/v1/` ([source](https://docs.litellm.ai/docs/providers/nvidia_nim)). `groq/…` reads `GROQ_API_KEY` ([source](https://docs.litellm.ai/docs/providers/groq)). The keys stay in the gateway's environment, and the app holds only the gateway's own key.

`litellm_config.yaml`, with the NVIDIA ids taken from `GET https://integrate.api.nvidia.com/v1/models` on 2026-12-15:

```yaml
model_list:
  - model_name: nim-kimi-k3.1-pro
    litellm_params: { model: nvidia_nim/moonshotai/kimi-k3.1-pro, api_key: os.environ/NVIDIA_NIM_API_KEY }
  - model_name: nim-glm-5.3-flash
    litellm_params: { model: nvidia_nim/z-ai/glm-5.3-flash, api_key: os.environ/NVIDIA_NIM_API_KEY }
  - model_name: nim-nemotron-3-ultra
    litellm_params: { model: nvidia_nim/nvidia/nemotron-3-ultra-550b-a55b, api_key: os.environ/NVIDIA_NIM_API_KEY }
  - model_name: groq-llama-3.3-70b
    litellm_params: { model: groq/llama-3.3-70b-versatile, api_key: os.environ/GROQ_API_KEY }   # other ids: https://console.groq.com/docs/models
general_settings:
  master_key: os.environ/LITELLM_MASTER_KEY
```

Start it with `litellm --config litellm_config.yaml --host 127.0.0.1 --port 4000`. Bind it to the loopback address only, so the gateway's key is the only thing between the network and your NVIDIA or Groq credit. Then add these providers:

```jsonc preset-test=nvidia-nim-litellm
{
  "id": "nvidia",
  "preset": "gateway",                        // Fetch models also reads LiteLLM's /v1/model/info
  "baseUrl": "http://127.0.0.1:4000",
  "apiKey": "<YOUR_LITELLM_MASTER_KEY>",
  "context": "200k",
  "models": [
    { "id": "nim-kimi-k3.1-pro", "name": "Kimi K3.1 Pro (NVIDIA)", "webSearch": false },
    { "id": "nim-glm-5.3-flash", "name": "GLM 5.3 Flash (NVIDIA)", "webSearch": false },
    { "id": "nim-nemotron-3-ultra", "name": "Nemotron 3 Ultra (NVIDIA)", "webSearch": false, "vision": false }
  ]
}
```

```jsonc preset-test=groq-litellm
{
  "id": "groq",
  "preset": "gateway",
  "baseUrl": "http://127.0.0.1:4000",
  "apiKey": "<YOUR_LITELLM_MASTER_KEY>",
  "context": "200k",
  "models": [
    { "id": "groq-llama-3.3-70b", "name": "Llama 3.3 70B (Groq)", "webSearch": false }
  ]
}
```

Both gateway entries point at the same LiteLLM instance. They are two provider ids only so that the picker groups the models by name. One provider listing all four models works as well. `"webSearch": false` is set because neither the NVIDIA nor the Groq API runs Anthropic's server-side `web_search` tool. With a self-hosted NIM container, which serves `/v1/messages` itself, set `baseUrl` to the container (`http://<host>:8000`) and drop LiteLLM.

Do not point `baseUrl` at `https://integrate.api.nvidia.com/v1` or `https://api.groq.com/openai/v1`. The router strips the `/v1` and posts to `<host>/v1/messages`, which those hosts do not serve: NVIDIA answers `404 model not found`, Groq `404 Unknown request URL`.

### Account sign-in: what is officially supported

The table records what each vendor's own documents allow. This fork reuses no first-party client ID (Codex CLI, Gemini CLI) and sends no Claude subscription token to anything but Anthropic.

| Vendor | Third-party account sign-in that is officially offered | Usable by this router | Source |
|---|---|---|---|
| OpenRouter | **Yes: OAuth PKCE.** It issues a user-controlled API key (`sk-or-v1-…`). No app registration is needed, and localhost callbacks work on any port. | **Yes.** The key is an ordinary API key and `x-api-key` accepts it. See below. | [OpenRouter OAuth](https://openrouter.ai/docs/guides/overview/auth/oauth) |
| OpenAI / ChatGPT | **Yes, for open-source and selected clients: "Sign in with ChatGPT".** "ChatGPT plan usage is available to all open-source partners and selected private clients." An open-source client registers its own agent client (no client secret, no partner API key) and uses PKCE. The credentials are issued "for eligible Responses API requests". Plan usage is a separate opt-in by the user, on Go, Plus, Pro or Business plans. | **No.** The router speaks only Anthropic Messages. It would need a Responses API adapter, which is an upstream change and outside this page's provider list. | [Quickstart](https://developers.openai.com/siwc/quickstart), [open-source clients](https://developers.openai.com/siwc/token-sharing-open-source), [help](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites) |
| Google Gemini | **No** for subscriptions. Gemini CLI's terms say that "using third-party software … (for example, using OpenClaw with Gemini CLI OAuth) is a violation". Third-party apps use a Gemini API key. | Not applicable (an API key through a gateway) | [Gemini CLI ToS](https://www.geminicli.com/docs/resources/tos-privacy) |
| Anthropic | **No.** OAuth is "designed to support ordinary use of Claude Code and other native Anthropic applications". "Anthropic does not permit third-party developers to offer Claude.ai login … or to route requests through Free, Pro, Max, or Ultra plan credentials". Developers use API keys. | The **Anthropic API** preset takes an API key. The router removes the subscription's `Authorization` header from every request it reroutes. | [Claude Code legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) |
| Z.ai (GLM Coding Plan) | **No** outside the tools Z.ai lists. The plan is "strictly limited to use within officially supported tools and products". | Use a pay-as-you-go API key | [Z.ai FAQ](https://docs.z.ai/devpack/faq) |
| NVIDIA, Groq, Together, DeepSeek, MiniMax, Moonshot | None found in the documents linked above: API keys only. | API key | the provider links in the matrix |

#### OpenRouter OAuth PKCE

This is the only officially sanctioned account flow on the list that the router can use as it is. What it would take, without changing an upstream file:

1. **Flow** ([source](https://openrouter.ai/docs/guides/overview/auth/oauth)):
   - Create a random `code_verifier` and set `code_challenge = base64url(sha256(verifier))`.
   - Open the system browser at `https://openrouter.ai/auth?callback_url=http://localhost:<port>/callback&code_challenge=<challenge>&code_challenge_method=S256&state=<random>`. `key_label`, `limit` and `expiration` can prefill the key's settings.
   - Receive `?code=…&state=…` on a loopback listener and check `state`. The code is single-use and valid for 10 minutes.
   - `POST https://openrouter.ai/api/v1/auth/keys` with `{"code","code_verifier","code_challenge_method":"S256"}`. The response's `key` is the API key.
2. **Storage.** Write the key to a file only your user can read, then point the provider at it with `"apiKeyFile": "~\\.config\\openrouter.key"`. That file is the documented way to hand the router a key. The router's file watcher applies the change to open sessions on their next request.
3. **Where it can live.** As a fork-only helper (for example `scripts/windows/openrouter-signin.mjs`) run by hand, it needs no upstream change and no new dependency (Node's `crypto`, `http` and `fetch`). A **Sign in with OpenRouter** button on the Models page needs upstream changes: the page and its IPC (`cdb-cm:*`) live in upstream's `js/custom_models_*` and the settings panel. That change would belong upstream: an IPC handler that runs the loopback flow in the main process, so the page never sees the key, and saves the key through the existing `writeSecrets()` path.
4. **What it is not.** It is not a subscription login. The key draws on the OpenRouter credit and limits the user chose on the consent screen, and the user can revoke it on openrouter.ai.

None of this is implemented yet. It is described here so that it can be built against the documented flow.

### Known limitations (all providers)

- Only Anthropic Messages endpoints, or a gateway that translates to them, can be routed. OpenAI-only APIs (NVIDIA hosted, Groq, Gemini, OpenAI) need LiteLLM or a similar gateway.
- Prompt caching (`cache_control`), beta headers, MCP toolsets and PDF documents are dropped from routed requests (see [custom-models.md](custom-models.md#what-reaches-the-provider)). Caching a provider applies on its own side (Together, for example) is unaffected.
- The Anthropic `web_search` tool works only where the provider runs it: DeepSeek and OpenRouter (upstream's note, September 2026). The other entries on this page are marked `"webSearch": false`, which is the safe default for a provider whose support is not confirmed. Set a **Web search model** (DeepSeek, OpenRouter or a Claude model) so that searches from those sessions still run.
- Custom models appear only in local Code sessions with a claude.ai login. Cowork, Dispatch, SSH/WSL sessions and 3P mode keep Anthropic's models (upstream's [limits](custom-models.md#limits)).
- Keys are not encrypted at rest on Windows (see [What the router supports today](#what-the-router-supports-today)).

### Verification

```bash
node scripts/tests/windows/test-windows-provider-presets.mjs
```

The test runs the real `js/custom_models_main.js` and `js/custom_models_gateway.js` with Electron stubbed, as `scripts/tests/community/test-custom-models-main.mjs` does. For every `jsonc preset-test=…` block on this page, it checks that:

- the block is valid JSONC whose key is a `<YOUR_…>` placeholder,
- the config validation accepts it with no warning, and the base URL keeps its expected origin,
- every model is listed in the Code tab's bootstrap surfaces,
- the forwarder listens on `127.0.0.1` behind a secret path, a session's environment points at it without the key, and no `routes.json` is written,
- a request for each listed id leaves the forwarder for `<baseUrl>/v1/messages` with `x-api-key`, the block's headers and the provider's own model id, and no OAuth header, while a Claude model still goes to Anthropic unchanged.

It then loads all the blocks together and checks that they coexist. It proves the configurations, not the providers: the forwarder's outbound requests go to a recording server on `127.0.0.1`, so no request leaves the machine.

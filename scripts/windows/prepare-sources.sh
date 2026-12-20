#!/usr/bin/env bash
# Copy this repo's tracked files to DEST and apply the Windows overlay there.
#
# The fork never edits upstream files in place (that is what keeps the scheduled
# upstream sync conflict-free). The upstream files the Windows build needs
# changed - the win32 gates of the shipped features, the Windows Settings ->
# Extra nav and Community list, Windows fixes (diff views git resolution,
# quick open path joins, theme engine details, the 3P folder),
# apply_patches.py --windows, the windows category of run-feature-tests.sh, the
# patches/windows Makefile rule and the Windows test cases - live in
# scripts/windows/upstream-overlay.patch and
# are applied to a copy at build time. If upstream moved the lines it touches,
# `git apply` fails here, loudly, instead of the sync conflicting.
#
# Usage: scripts/windows/prepare-sources.sh DEST
#
# To change the overlay: edit the files in a prepared copy, then regenerate
# the patch from that copy with `git -C DEST diff > upstream-overlay.patch`
# (DEST is a git repo whose first commit is the pristine copy).

set -euo pipefail

DEST="${1:?usage: prepare-sources.sh DEST}"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*) REPO_DIR="$(cygpath -m "$REPO_DIR")" ;;
esac
OVERLAY="$REPO_DIR/scripts/windows/upstream-overlay.patch"

[ -f "$OVERLAY" ] || { echo "[prepare-sources] missing $OVERLAY" >&2; exit 1; }
mkdir -p "$DEST"
[ -z "$(ls -A "$DEST")" ] || { echo "[prepare-sources] $DEST is not empty" >&2; exit 1; }

# Tracked files only, as they are in the working tree, with git's line-ending
# normalization applied: a checkout with core.autocrlf=true (Git for Windows'
# default) has CRLF working files, and copied verbatim they would put CRLF
# into the patches, the injected JS and the shell scripts, and stop the overlay
# from applying. The working tree is staged into a temporary index (the repo's
# own index is not touched) and that index is written out to DEST byte for
# byte; on a Linux checkout this is the same as copying the files.
DEST_ABS="$(cd "$DEST" && { pwd -W 2>/dev/null || pwd; })"
TMP_INDEX="$(mktemp "${TMPDIR:-/tmp}/cdb-prepare-index.XXXXXX")"
trap 'rm -f "$TMP_INDEX"' EXIT
# Start from the real index (staged files count as tracked), then stage the
# working tree over it.
cp "$(git -C "$REPO_DIR" rev-parse --absolute-git-dir)/index" "$TMP_INDEX"
GIT_INDEX_FILE="$TMP_INDEX" git -C "$REPO_DIR" add -u
GIT_INDEX_FILE="$TMP_INDEX" git -C "$REPO_DIR" -c core.autocrlf=false -c core.eol=lf \
    checkout-index -a -f --prefix="$DEST_ABS/"
[ -n "$(ls -A "$DEST")" ] || { echo "[prepare-sources] nothing was copied to $DEST" >&2; exit 1; }

# A throwaway repo, so git apply works on DEST and nowhere else, and
# `git -C DEST diff` shows the overlay afterwards. core.autocrlf off, so the
# files stay as written there and the regenerated overlay is byte-exact.
git -C "$DEST" init -q
git -C "$DEST" config core.autocrlf false
git -C "$DEST" add -A
git -C "$DEST" -c user.name=overlay -c user.email=overlay@localhost commit -qm pristine

OVERLAY_APPLY="$OVERLAY"
if [[ "$(uname -s)" == MINGW* || "$(uname -s)" == MSYS* || "$(uname -s)" == CYGWIN* ]]; then
    OVERLAY_APPLY="$DEST/.upstream-overlay.patch"
    tr -d '\r' < "$OVERLAY" > "$OVERLAY_APPLY"
fi
if ! git -C "$DEST" apply --check "$OVERLAY_APPLY" 2>"$DEST/.overlay-error"; then
    echo "[prepare-sources] ERROR: scripts/windows/upstream-overlay.patch no longer applies:" >&2
    cat "$DEST/.overlay-error" >&2
    echo "[prepare-sources] Upstream changed lines the Windows build edits. Re-fit the overlay (see the header of this script)." >&2
    exit 1
fi
git -C "$DEST" apply "$OVERLAY_APPLY"
[ "$OVERLAY_APPLY" = "$OVERLAY" ] || rm -f "$OVERLAY_APPLY"
echo "[prepare-sources] Windows overlay applied: $(git -C "$DEST" diff --stat | tail -1)"

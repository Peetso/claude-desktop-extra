#!/usr/bin/env python3
"""Zip a folder tree the way `cd DIR && zip -qr -X [-n EXT] OUT ENTRY...` does.

The fallback scripts/windows/build-windows.sh uses when there is no `zip`
binary (Git Bash on Windows ships unzip but not zip). Like zip -r it adds each
ENTRY under DIR recursively, directories included, with names relative to DIR
and forward slashes; like -X it writes no extra fields; files whose name ends
in a --store suffix (zip's -n) are stored, everything else is deflated at
zip's default level 6.

Strict: a symlink, a name that leaves DIR, an existing OUT or an archive that
does not read back with the same entries and CRCs is an error (exit 1).

Usage: zip_tree.py [--store .EXT]... OUT DIR ENTRY...
"""

import argparse
import os
import sys
import zipfile
import zlib


def fail(msg: str) -> "None":
    print(f"[zip_tree] ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def collect(base: str, entry: str) -> list[tuple[str, str]]:
    """(path on disk, archive name) for ENTRY and everything below it, in a
    stable order: a directory before its contents, names sorted."""
    top = os.path.normpath(os.path.join(base, entry))
    rel_top = os.path.relpath(top, base)
    if rel_top == os.pardir or rel_top.startswith(os.pardir + os.sep) or os.path.isabs(rel_top):
        fail(f"{entry} is outside {base}")
    if os.path.islink(top):
        fail(f"symlink: {top}")
    if not os.path.exists(top):
        fail(f"no such file or directory: {top}")
    out = []

    def name_of(path: str, is_dir: bool) -> str | None:
        rel = os.path.relpath(path, base)
        if rel == os.curdir:
            return None  # zip -r . adds the contents, not "./"
        rel = rel.replace(os.sep, "/")
        return rel + "/" if is_dir else rel

    if os.path.isfile(top):
        return [(top, name_of(top, False))]
    for root, dirs, files in os.walk(top):
        dirs.sort()
        name = name_of(root, True)
        if name is not None:
            out.append((root, name))
        for d in dirs:
            if os.path.islink(os.path.join(root, d)):
                fail(f"symlink: {os.path.join(root, d)}")
        for f in sorted(files):
            path = os.path.join(root, f)
            if os.path.islink(path):
                fail(f"symlink: {path}")
            if not os.path.isfile(path):
                fail(f"not a regular file: {path}")
            out.append((path, name_of(path, False)))
    return out


def crc_of(path: str) -> int:
    crc = 0
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            crc = zlib.crc32(block, crc)
    return crc


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--store", action="append", default=[], metavar=".EXT",
                    help="store (do not compress) files with this suffix, like zip -n")
    ap.add_argument("out")
    ap.add_argument("dir")
    ap.add_argument("entries", nargs="+")
    a = ap.parse_args()

    if os.path.exists(a.out):
        fail(f"{a.out} exists")  # zip would add to it; the build never wants that
    if not os.path.isdir(a.dir):
        fail(f"not a directory: {a.dir}")
    store = tuple(s.lower() for s in a.store)
    items = []
    for entry in a.entries:
        items.extend(collect(a.dir, entry))
    names = [n for _, n in items]
    if len(set(names)) != len(names):
        fail("duplicate archive names")
    out_abs = os.path.abspath(a.out)
    for entry in a.entries:
        top = os.path.abspath(os.path.join(a.dir, entry))
        if os.path.commonpath([out_abs, top]) == top:
            fail(f"{a.out} is inside the tree being zipped ({entry})")

    expect = {}
    with zipfile.ZipFile(a.out, "x", zipfile.ZIP_DEFLATED, compresslevel=6,
                         strict_timestamps=False) as z:
        for path, name in items:
            if name.endswith("/"):
                z.write(path, name)
                continue
            method = zipfile.ZIP_STORED if name.lower().endswith(store) else zipfile.ZIP_DEFLATED
            z.write(path, name, compress_type=method)
            expect[name] = (os.path.getsize(path), crc_of(path))

    # Read it back: every file there, same size and CRC, every member intact.
    with zipfile.ZipFile(a.out) as z:
        bad = z.testzip()
        if bad is not None:
            fail(f"{a.out}: {bad} does not read back")
        got = {i.filename: (i.file_size, i.CRC) for i in z.infolist() if not i.is_dir()}
        if got != expect:
            fail(f"{a.out}: the archive does not hold the files that were added")
        if [i.filename for i in z.infolist()] != names:
            fail(f"{a.out}: unexpected entry list")


if __name__ == "__main__":
    main()

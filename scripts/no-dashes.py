"""Fail if any tracked text file contains an em dash or an en dash."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BAD = ("\u2014", "\u2013")
TEXT_SUFFIXES = {
    "",
    ".css",
    ".html",
    ".js",
    ".json",
    ".md",
    ".mjs",
    ".mts",
    ".py",
    ".sql",
    ".svg",
    ".ts",
    ".tsx",
    ".txt",
    ".yml",
    ".yaml",
}
SKIP_NAMES = {"LICENSE"}


def tracked_files() -> list[Path]:
    listed = subprocess.check_output(
        ["git", "ls-files", "-z", "-c", "-o", "--exclude-standard"],
        cwd=ROOT,
    )
    paths: list[Path] = []
    for raw in listed.split(b"\0"):
        if not raw:
            continue
        path = ROOT / raw.decode()
        if path.suffix.lower() not in TEXT_SUFFIXES and path.name not in SKIP_NAMES:
            continue
        if path.name in SKIP_NAMES or path.suffix.lower() in TEXT_SUFFIXES:
            paths.append(path)
    return paths


def main() -> None:
    hits: list[str] = []
    scanned = 0
    for path in tracked_files():
        if not path.is_file():
            continue
        scanned += 1
        text = path.read_text(encoding="utf-8", errors="replace")
        for needle in BAD:
            if needle in text:
                hits.append(f"{path.relative_to(ROOT)} contains U+{ord(needle):04X}")
                break
    if hits:
        print("dash scan failed:", file=sys.stderr)
        print("\n".join(hits), file=sys.stderr)
        raise SystemExit(1)
    print(f"dash scan ok ({scanned} tracked text files)")


if __name__ == "__main__":
    main()

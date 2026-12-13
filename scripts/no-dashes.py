"""Fail if project-authored files contain em dashes or en dashes."""

from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROOTS = [
    ROOT / "src" / "wesendrift",
    ROOT / "src" / "ml",
    ROOT / "ml",
    ROOT / "shared",
    ROOT / "tests",
    ROOT / "public" / "models",
    ROOT / ".github",
]
FILES = [
    ROOT / "README.md",
    ROOT / "MODEL_CARD.md",
    ROOT / "DATA_CARD.md",
    ROOT / "NOTICE",
    ROOT / "LICENSE",
]
SKIP = {"__pycache__", "data"}
BAD = ("\u2014", "\u2013")


def main() -> None:
    hits: list[str] = []
    paths = list(FILES)
    for root in ROOTS:
        if not root.exists():
            continue
        for path in root.rglob("*"):
            if not path.is_file() or any(part in SKIP for part in path.parts):
                continue
            if path.suffix.lower() not in {".py", ".ts", ".tsx", ".md", ".json", ".yml", ".css", ".txt", ""}:
                continue
            paths.append(path)
    for path in paths:
        if not path.exists() or not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for needle in BAD:
            if needle in text:
                hits.append(f"{path.relative_to(ROOT)} contains U+{ord(needle):04X}")
                break
    if hits:
        raise SystemExit("dash scan failed:\n" + "\n".join(hits))
    print(f"dash scan ok ({len(paths)} files)")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Build a clean production deployment archive at dist/tripo3d-deploy.zip."""

from pathlib import Path
import zipfile

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "dist" / "tripo3d-deploy.zip"

EXCLUDED_DIRS = {".git", "node_modules", "dist", "coverage", ".ssh", ".aws"}
EXCLUDED_REL_DIRS = {Path("deploy/dist")}
EXCLUDED_FILES = {".DS_Store", "data.json"}
EXCLUDED_SUFFIXES = {".log", ".pem", ".key"}


def should_include(path: Path) -> bool:
    rel = path.relative_to(ROOT)
    if any(part in EXCLUDED_DIRS for part in rel.parts):
        return False
    if any(rel.is_relative_to(d) for d in EXCLUDED_REL_DIRS):
        return False
    name = path.name
    if name in EXCLUDED_FILES:
        return False
    if name == ".env" or (name.startswith(".env.") and name != ".env.example"):
        return False
    if path.suffix.lower() in EXCLUDED_SUFFIXES:
        return False
    return True


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    files = sorted(p for p in ROOT.rglob("*") if p.is_file() and should_include(p))
    with zipfile.ZipFile(OUT, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for file_path in files:
            zf.write(file_path, file_path.relative_to(ROOT).as_posix())
    print(f"Created {OUT.relative_to(ROOT)} ({len(files)} files, {OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()

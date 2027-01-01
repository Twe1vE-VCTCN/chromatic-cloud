#!/usr/bin/env python3
"""Build Chromatic Cloud release artifacts: portable ZIP + Inno Setup installer."""
import argparse
import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "dist" / "ChromaticCloud"
OUT = ROOT / "build" / "release"
STAGE_ROOT = OUT / "stage"
PORTABLE_DIR_NAME = "Chromatic Cloud"

PORTABLE_CONFIG = """\
# Chromatic Cloud 便携版启动器配置（UTF-8）
# target 留空时启动器自动定位网易云音乐（正在运行的实例 → 注册表 → 常见路径）；
# 全部失败时弹窗让你选择 cloudmusic.exe，选择后保存到这里并永久记住。
target=
args=
dll=ChromaticCloud.dll
watch_children=1
poll_ms=15
"""


def find_iscc() -> Path:
    candidates = [
        os.environ.get("ISCC", ""),
        str(Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Inno Setup 6" / "ISCC.exe"),
        r"C:\Program Files (x86)\Inno Setup 6\ISCC.exe",
        r"C:\Program Files\Inno Setup 6\ISCC.exe",
        str(ROOT / "build" / "tools" / "Inno Setup 6" / "ISCC.exe"),
    ]
    for c in candidates:
        if c and Path(c).is_file():
            return Path(c)
    raise SystemExit("ISCC.exe not found; install Inno Setup 6 or set the ISCC env var")


def stage_portable() -> Path:
    dest = STAGE_ROOT / PORTABLE_DIR_NAME
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir(parents=True)

    def ignore(directory, names):
        ignored = []
        for n in names:
            if n.lower() in ("config.ini",) or n.lower().endswith(".log"):
                ignored.append(n)
        return ignored

    shutil.copytree(SRC, dest, dirs_exist_ok=True, ignore=ignore)
    shutil.copy2(ROOT / "README.md", dest / "README.md")
    shutil.copy2(ROOT / "DESIGN.md", dest / "DESIGN.md")
    shutil.copy2(ROOT / "LICENSE", dest / "LICENSE")
    # Ship the curated third-party compat patches alongside the portable bundle.
    patches = ROOT / "compat-patches"
    if patches.is_dir():
        stage_patches = dest / "compat-patches"
        stage_patches.mkdir(exist_ok=True)
        for p in patches.iterdir():
            if p.is_file() and (p.suffix == ".plugin" or p.name == "README.md"):
                shutil.copy2(p, stage_patches / p.name)
    (dest / "config.ini").write_text(PORTABLE_CONFIG, encoding="utf-8", newline="\r\n")
    return dest


def sync_version(version: str, staged: Path) -> None:
    """Keep the in-app version and installer default aligned with the build."""
    import re
    host = staged / "scripts" / "00_plugin_host.js"
    if host.is_file():
        text = host.read_text(encoding="utf-8")
        text, count = re.subn(
            r'(const CHROMATIC_CLOUD_VERSION = ")[^"]*(")',
            lambda m: m.group(1) + version + m.group(2),
            text,
            count=1,
        )
        if count:
            host.write_text(text, encoding="utf-8", newline="\n")
    iss = ROOT / "installer" / "ChromaticCloud.iss"
    if iss.is_file():
        raw = iss.read_bytes()
        has_bom = raw.startswith(b"\xef\xbb\xbf")
        text = raw.decode("utf-8-sig")
        text, count = re.subn(
            r'(#define MyAppVersion ")[^"]*(")',
            lambda m: m.group(1) + version + m.group(2),
            text,
            count=1,
        )
        if count:
            out = text.encode("utf-8")
            iss.write_bytes((b"\xef\xbb\xbf" if has_bom else b"") + out)


def build_portable_zip(version: str, staged: Path) -> Path:
    zip_path = OUT / f"ChromaticCloud-v{version}-Portable.zip"
    if zip_path.exists():
        zip_path.unlink()
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for path in sorted(staged.rglob("*")):
            if path.is_file():
                arc = Path(PORTABLE_DIR_NAME) / path.relative_to(staged)
                zf.write(path, arc.as_posix())
    return zip_path


def build_installer(version: str, iscc: Path) -> Path:
    script = ROOT / "installer" / "ChromaticCloud.iss"
    # Inno needs UTF-8 BOM for non-ASCII strings in the script
    raw = script.read_bytes()
    if not raw.startswith(b"\xef\xbb\xbf"):
        script.write_bytes(b"\xef\xbb\xbf" + raw)
    cmd = [str(iscc), f"/DMyAppVersion={version}", str(script)]
    print("+", subprocess.list2cmdline(cmd))
    res = subprocess.run(cmd, cwd=str(ROOT), capture_output=True, text=True, encoding="utf-8", errors="replace")
    if res.stdout:
        print(res.stdout)
    if res.stderr:
        print(res.stderr, file=sys.stderr)
    if res.returncode != 0:
        raise SystemExit(f"ISCC failed with exit code {res.returncode}")
    exe = OUT / f"ChromaticCloud-v{version}-Setup.exe"
    if not exe.is_file():
        raise SystemExit(f"installer not found: {exe}")
    return exe


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("version", help="release version, e.g. 0.3.0")
    ap.add_argument("--skip-installer", action="store_true")
    args = ap.parse_args()
    version = args.version.lstrip("v")
    OUT.mkdir(parents=True, exist_ok=True)

    staged = stage_portable()
    sync_version(version, staged)
    zip_path = build_portable_zip(version, staged)
    print(f"portable: {zip_path} ({zip_path.stat().st_size / 1024 / 1024:.2f} MB)")

    if not args.skip_installer:
        iscc = find_iscc()
        exe = build_installer(version, iscc)
        print(f"installer: {exe} ({exe.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()

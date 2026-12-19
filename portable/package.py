"""Create the portable release from a small explicit list of distribution files."""
from hashlib import sha256
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
PACKAGE = "Local-AI-Desk-Windows-Linux-1.8-preview.3.zip"
FILES = {
    "LICENSE": "LICENSE",
    "RELEASE.md": "docs/RELEASE-1.8-preview.3.md",
    "Start Here.txt": "portable/Start Here.txt",
    "SETUP.md": "docs/PORTABLE.md",
    "Start Windows.cmd": "Start Windows.cmd",
    "start-linux.sh": "start-linux.sh",
    "portable/server.py": "portable/server.py",
    "portable/bridge.js": "portable/bridge.js",
    "portable/browser.css": "portable/browser.css",
}
for asset in ("index.html", "mark.svg", "style.css", "workspace.css", "agents.css", "help.css",
              "formatting.js", "workspace.js", "agents.js", "sources.js", "help.js", "desk.js"):
    FILES["src/" + asset] = "src/" + asset


def package(folder):
    folder.mkdir(exist_ok=True, parents=True)
    target = folder / PACKAGE
    sidecar = target.with_suffix(".zip.sha256")
    if target.exists() or sidecar.exists():
        sys.exit("Choose an empty output folder to preserve the previous package.")
    contents = {}
    for dest, name in FILES.items():
        path = ROOT / name
        if not path.is_file() or path.resolve() != path:
            sys.exit("Missing or linked distribution file: " + name)
        text = path.read_text(encoding="utf-8")
        if dest.endswith((".cmd", ".txt")):
            text = text.replace("\n", "\r\n")
        contents[dest] = text.encode("utf-8")
    with ZipFile(target, "x") as archive:
        for name, payload in contents.items():
            entry = ZipInfo("Local AI Desk/" + name)
            entry.create_system = 3
            entry.external_attr = (0o100755 if name.endswith(".sh") else 0o100644) << 16
            archive.writestr(entry, payload, compress_type=ZIP_DEFLATED, compresslevel=9)
    digest = sha256(target.read_bytes()).hexdigest()
    with sidecar.open("x", encoding="ascii", newline="\n") as out:
        out.write(digest + "  " + target.name + "\n")
    print(digest, target.name)


if __name__ == "__main__":
    package(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")

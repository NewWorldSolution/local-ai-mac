"""Archive the existing public Mac build locally. No build, launch or upload."""
from hashlib import sha256
import os
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parent
MAC_PACKAGE = "Local-AI-Mac-1.8-preview.3.zip"


def package(root=ROOT):
    app = root / "build" / "Local AI Mac.app"
    target = root / "dist" / MAC_PACKAGE
    sidecar = target.with_suffix(".zip.sha256")
    if target.exists() or sidecar.exists() or target.is_symlink() or sidecar.is_symlink():
        raise FileExistsError("Keep the previous package and checksum in a separate folder first.")
    if app.parent.is_symlink() or app.is_symlink() or not app.is_dir():
        raise ValueError("Expected build/Local AI Mac.app from build.sh.")
    files = []
    for path in sorted(app.rglob("*")):
        if path.is_symlink() or path.name.startswith("."):
            raise ValueError("Use a clean Mac build without links or hidden files.")
        if path.is_dir():
            continue
        if not path.is_file():
            raise ValueError("Unexpected item in the Mac build.")
        files.append(path)
    for name in ("Info.plist", "MacOS/LocalAI", "_CodeSignature/CodeResources"):
        if app / "Contents" / name not in files:
            raise ValueError("Incomplete Mac app. Check the build and its local signature first.")

    target.parent.mkdir(exist_ok=True)
    # Record ownership only after each exclusive open succeeds. If the second
    # file fails, the ZIP alone would prevent an immediate retry.
    created = []
    try:
        with target.open("x+b") as data:
            created.append((target, os.fstat(data.fileno())))
            with ZipFile(data, "w", compression=ZIP_DEFLATED, compresslevel=9) as archive:
                for path in files:
                    archive.write(path, path.relative_to(app.parent).as_posix())
            data.seek(0)
            digest = sha256(data.read()).hexdigest()
        with sidecar.open("x", encoding="ascii", newline="\n") as out:
            created.append((sidecar, os.fstat(out.fileno())))
            out.write(digest + "  " + target.name + "\n")
    except BaseException as error:
        for path, original in reversed(created):
            try:
                # A different file may have taken this name during the write.
                if os.path.samestat(path.lstat(), original):
                    path.unlink()
            except FileNotFoundError:
                pass
            except OSError as cleanup_error:
                if hasattr(error, "add_note"):
                    error.add_note(f"Could not remove partial {path.name}: {cleanup_error}")
        raise
    return target, sidecar


if __name__ == "__main__":
    for output in package():
        print(output)

"""Build Firefox and Chrome extensions from local source and JSON data."""

import argparse
import base64
import json
from pathlib import Path
import subprocess
import tempfile
import zipfile
import zlib

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
STATIC = (
    "manifest.json", "background.js", "destination.js", "source.js", "pobfavicon.svg",
    "preferences.js", "button.js", "options.html", "options.css", "options.js",
    "guide-background.js", "guide-form.js",
)


def pack_lookup(name):
    data = json.loads((ROOT / "data" / f"{name}.json").read_text("utf-8"))
    raw = json.dumps(data, separators=(",", ":")).encode()
    if name == "poe2":
        # Preserve the original converter's Node compression for byte-identical builds.
        compressed = subprocess.run(
            ["node", "-e", "process.stdout.write(require('node:zlib').deflateSync("
             "require('node:fs').readFileSync(0), {level: 9}))"],
            input=raw, stdout=subprocess.PIPE, check=True,
        ).stdout
    else:
        compressed = zlib.compress(raw, 9)
    return base64.b64encode(compressed).decode("ascii")


def shared_files():
    files = {name: (SRC / name).read_bytes() for name in STATIC}
    validation = (SRC / "validate.js").read_bytes()
    for name in ("source.js", "background.js"):
        files[name] = validation + b"\n" + files[name]
    files["background.js"] = (SRC / "desktop.js").read_bytes() + b"\n" + files["background.js"]
    common = "\n".join([
        "globalThis.pobCodesPlanner = async function (path, request) {",
        "\t'use strict';",
        f"\tconst lookupData = '{pack_lookup('poe2')}';",
        (SRC / "poe2.js").read_text("utf-8"),
    ])
    maxroll = (SRC / "maxroll-notes.js").read_text("utf-8") + "\n" + (SRC / "maxroll.js").read_text("utf-8")
    if maxroll.count("__MAXROLL_DATA__") != 1:
        raise ValueError("Expected one Maxroll data placeholder")
    notes = (SRC / "mobalytics-notes.js").read_text("utf-8")
    # Firefox clones the last expression when a script is injected by itself.
    files["planner.js"] = (common + notes + "\n\treturn guideCode(path, request);\n};\nvoid 0;\n").encode()
    files["maxroll.js"] = (common + maxroll.replace("__MAXROLL_DATA__", pack_lookup("maxroll")) + "\n};\n").encode()
    files["PoB-LICENSE.txt"] = (ROOT / "licenses/PoB-LICENSE.txt").read_bytes()

    return files


def chrome_files(shared):
    files = shared.copy()
    manifest = json.loads(files["manifest.json"])
    del manifest["browser_specific_settings"]
    manifest["minimum_chrome_version"] = "148"  # Native browser.* namespace.
    manifest["background"] = {"service_worker": "chrome-worker.js"}
    manifest["icons"] = {str(size): f"icons/{size}.png" for size in (16, 32, 48, 128)}
    manifest["action"] = manifest.pop("page_action")
    manifest["action"].update(default_icon=manifest["icons"], default_state="disabled")
    files["manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    for name in ["chrome-worker.js", *manifest["icons"].values()]:
        files[name] = (SRC / name).read_bytes()
    return files


def local_files(files):
    """Only the local test packages can accept a guide from the dev homepage."""
    files = files.copy()
    manifest = json.loads(files["manifest.json"])
    manifest["name"] += " (Local)"
    # Both entry points must use the same viewer and Worker during local tests.
    manifest["content_scripts"][0]["matches"] = ["http://localhost/", "http://127.0.0.1/"]
    files["background.js"] = files["background.js"].replace(
        b"const home = 'https://pob.codes/';", b"const home = 'http://localhost:3000/';")
    files["destination.js"] = files["destination.js"].replace(
        b"https://api.pob.codes/pob", b"http://localhost:8787/pob").replace(
        b"https://pob.codes/b/", b"http://localhost:3000/b/")
    for name in ["guide-form.js", "guide-background.js"]:
        origin = rb"^https:\/\/pob\.codes\/"
        if files[name].count(origin) != 1:
            raise ValueError(f"Expected one homepage guard in {name}")
        files[name] = files[name].replace(origin, rb"^http:\/\/(?:localhost|127\.0\.0\.1):300[01]\/")
    if "page_action" in manifest:
        manifest["browser_specific_settings"]["gecko"]["id"] = "local-guide@pob.codes"
    files["manifest.json"] = (json.dumps(manifest, indent=2) + "\n").encode()
    return files


def source_files():
    """Only include the reviewed inputs needed for an offline rebuild and tests."""
    names = [
        "README.md", "CONTRIBUTING.md", "PRIVACY.md", "LICENSE", "licenses/PoB-LICENSE.txt",
        "package.py", "data/README.md", "data/maxroll.json", "data/poe2.json",
        "tests/import.test.mjs", "tools/lookups.lua", "tools/refresh_data.py",
        *(f"src/{name}" for name in STATIC),
        "src/chrome-worker.js", "src/maxroll.js", "src/maxroll-notes.js", "src/mobalytics-notes.js",
        "src/poe2.js", "src/validate.js", "src/desktop.js", *(f"src/icons/{size}.png" for size in (16, 32, 48, 128)),
    ]
    return {name: (ROOT / name).read_bytes() for name in names}


def package(files, name):
    output = ROOT / "dist" / name
    output.parent.mkdir(exist_ok=True)
    with zipfile.ZipFile(output, "w") as archive:
        for name, data in files.items():
            # The default ZipInfo timestamp is fixed, independent of checkout time.
            archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
    print(output, flush=True)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", action="store_true", help="Target the localhost viewer and API")
    parser.add_argument("--test", action="store_true", help="Run offline tests on the packaged files")
    args = parser.parse_args()
    shared = shared_files()
    version = json.loads(shared["manifest.json"])["version"]
    for name, files in [("Firefox", shared), ("Chrome", chrome_files(shared))]:
        if args.local:
            files = local_files(files)
        output = package(files, f"PoB-Codes-{name}-{version}{'-local' if args.local else ''}.zip")
        if name == "Chrome":
            with zipfile.ZipFile(output) as archive:
                archive.extractall(output.with_suffix("") if args.local else ROOT / "dist" / f"Chrome-unpacked-{version}")
        if args.test:
            with tempfile.TemporaryDirectory(prefix="pob-codes-test-") as dest:
                with zipfile.ZipFile(output) as archive:
                    archive.extractall(dest)
                subprocess.run(["node", "--test", ROOT / "tests/import.test.mjs"], cwd=dest, check=True)
    if not args.local:
        package(source_files(), f"PoB-Codes-Firefox-Source-{version}.zip")

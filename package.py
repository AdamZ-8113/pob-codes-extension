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
    common = "\n".join([
        "globalThis.pobCodesPlanner = async function (path) {",
        "\t'use strict';",
        f"\tconst lookupData = '{pack_lookup('poe2')}';",
        (SRC / "poe2.js").read_text("utf-8"),
    ])
    maxroll = (SRC / "maxroll.js").read_text("utf-8")
    if maxroll.count("__MAXROLL_DATA__") != 1:
        raise ValueError("Expected one Maxroll data placeholder")
    files["planner.js"] = (common + "\treturn guideCode(path);\n};\n").encode()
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
    parser.add_argument("--test", action="store_true", help="Run offline tests on the packaged files")
    args = parser.parse_args()
    shared = shared_files()
    version = json.loads(shared["manifest.json"])["version"]
    for name, files in [("Firefox", shared), ("Chrome", chrome_files(shared))]:
        output = package(files, f"PoB-Codes-{name}-{version}.zip")
        if args.test:
            with tempfile.TemporaryDirectory(prefix="pob-codes-test-") as dest:
                with zipfile.ZipFile(output) as archive:
                    archive.extractall(dest)
                subprocess.run(["node", "--test", ROOT / "tests/import.test.mjs"], cwd=dest, check=True)

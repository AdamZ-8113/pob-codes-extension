"""Build the unsigned Firefox extension from local source and JSON data."""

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


def package():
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

    manifest = json.loads(files["manifest.json"])
    output = ROOT / "dist" / f"PoB-Codes-{manifest['version']}.zip"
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
    output = package()
    if args.test:
        with tempfile.TemporaryDirectory(prefix="pob-codes-test-") as dest:
            with zipfile.ZipFile(output) as archive:
                archive.extractall(dest)
            subprocess.run(["node", "--test", ROOT / "tests/import.test.mjs"], cwd=dest, check=True)

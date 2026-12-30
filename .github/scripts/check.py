"""Offline checks on the actual ZIPs, shared by validation and manual releases."""
import hashlib
import json
import os
from pathlib import Path
import re
import zipfile


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def verify():
    manifest = json.loads(Path("src/manifest.json").read_text("utf-8"))
    version = manifest["version"]
    require(re.fullmatch(r"(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){2}", version)
            and max(map(int, version.split("."))) <= 65535, "Expected x.y.z version")
    if os.getenv("GITHUB_EVENT_NAME") == "workflow_dispatch":
        require(os.getenv("GITHUB_REF") == "refs/heads/main", "Release from main only")
        require(os.environ["EXPECTED_COMMIT"] == os.environ["GITHUB_SHA"], "Commit changed")
        require(os.environ["EXPECTED_VERSION"] == version, "Version mismatch")
        notes = Path("releases", version + ".md")
        require(notes.is_file() and notes.read_text("utf-8").strip(), f"Missing release notes: {notes}")

    expected = {f"PoB-Codes-{target}-{version}.zip" for target in ("Chrome", "Firefox", "Firefox-Source")}
    require({p.name for p in Path("dist").glob("*.zip")} == expected, "Missing or unexpected ZIP")
    sites = ["mobalytics.gg", "pobb.in", "poe.ninja", "maxroll.gg", "app.solvedexile.com"]
    access = {
        "permissions": ["scripting", "storage"],
        "optional_permissions": ["clipboardWrite"],
        "host_permissions": [f"https://{site}/*" for site in sites],
        "optional_host_permissions": [],
    }
    for filename in sorted(expected):
        path = Path("dist", filename)
        with zipfile.ZipFile(path) as archive:
            require(archive.testzip() is None, f"Invalid ZIP: {path}")
            if "Firefox-Source" in filename:
                require({"src/manifest.json", "package.py", "CONTRIBUTING.md"} <= set(archive.namelist()),
                        "Missing rebuild instructions or sources")
                for name in archive.namelist():
                    require(archive.read(name) == Path(name).read_bytes(), f"Source mismatch: {name}")
            else:
                item = json.loads(archive.read("manifest.json"))
                require(item["name"] == "PoB Codes" and item["version"] == version, "Wrong build")
                require("update_url" not in item, "Custom update URL")
                for key, values in access.items():
                    require(sorted(item.get(key, [])) == sorted(values), f"Review changed {key}")
                require(item["content_scripts"] == [{
                    "matches": ["https://pob.codes/"], "js": ["destination.js", "guide-form.js"],
                    "run_at": "document_start"
                }], "Review changed site injection")
                if "Firefox" in filename:
                    gecko = item["browser_specific_settings"]["gecko"]
                    require(gecko["id"] == "open-build@pob.codes" and "update_url" not in gecko, "Wrong Firefox ID")
                    require(gecko["data_collection_permissions"] == {
                        "required": ["websiteContent", "browsingActivity"]
                    }, "Review changed Firefox disclosures")
        print(hashlib.sha256(path.read_bytes()).hexdigest(), filename)


if __name__ == "__main__":
    verify()

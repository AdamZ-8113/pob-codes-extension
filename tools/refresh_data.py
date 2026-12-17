"""Refresh the checked-in game data from a local Path of Building for PoE2 checkout."""

import argparse
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent


def shared_data(root):
    command = [
        "docker", "run", "--rm", "--pull=never", "--network", "none", "-i",
        "-e", "HOME=/tmp", "-e", "LUA_PATH=../runtime/lua/?.lua;../runtime/lua/?/init.lua;;",
        "-v", f"{root}:/workdir:ro", "-w", "/workdir/src",
        "ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest", "luajit", "-",
    ]
    result = subprocess.run(command, input=(HERE / "lookups.lua").read_bytes(),
                            stdout=subprocess.PIPE, check=True)
    _, marker, raw = result.stdout.partition(b"LOOKUPS=")
    if not marker:
        raise ValueError("PoB did not return a lookup database")
    db = json.loads(raw)
    if not db["classes"] or not db["gems"] or not db["links"]:
        raise ValueError("Incomplete PoE2 lookup data")
    # JavaScript enumerates numeric keys in ascending order.
    db["links"] = dict(sorted(db["links"].items(), key=lambda pair: int(pair[0])))
    return db


def maxroll_data(data, version):
    """Read the generated PoE2 English stat rules and item IDs, never execute Lua."""
    bases = {}
    for file in sorted((data / "Bases").glob("*.lua")):
        bases.update(re.findall(r'itemBases\["([^"]+)"\] = \{\s*name = "([^"]+)"', file.read_text("utf-8")))
    uniques = dict(re.findall(r'\["id"\] = "([^"]+)",\s*\["name"\] = "([^"]+)"',
                              (data / "FlavourText.lua").read_text("utf-8")))
    source = (data / "StatDescriptions/stat_descriptions.lua").read_text("utf-8")
    rules = []
    for block in re.split(r'^\t\[\d+\]=\{\n', source, flags=re.M)[1:]:
        lines, _, keys = block.partition('\n\t\tstats={')
        stats = re.findall(r'\[\d+\]="([^"]+)"', keys.partition('\n\t\t}')[0])
        descriptions = []
        for line in re.split(r'^\t\t\t\[\d+\]=\{\n', lines, flags=re.M)[1:]:
            text = re.search(r'text=("(?:\\.|[^"\\])*")', line)
            if not text or 'gem_quality=' in line:
                continue
            limits = re.findall(r'\[\d+\]=("[#!]"|-?\d+)', line.partition('limit={')[2])
            specials = re.findall(r'k="([^"]+)",\s*v=(\d+)', line)
            if len(limits) == 2 * len(stats):
                descriptions.append([json.loads(text[1]), list(map(json.loads, limits)), specials])
        if stats and descriptions:
            rules.append([stats, descriptions])
    if not bases or not uniques or not any('base_maximum_life' in keys for keys, _ in rules):
        raise ValueError("Missing PoE2 item data")
    tree = (data.parent / "TreeData" / version / "tree.lua").read_text("utf-8")
    notables = {}
    for node_id, node in re.findall(r'^\t\t\[(\d+)\]=\{\n(.*?)^\t\t\}', tree, re.M | re.S):
        name = re.search(r'^\t\t\tname="([^"]+)"', node, re.M)
        if name and 'isNotable=true' in node:
            notables[node_id] = name[1]
    if not notables:
        raise ValueError(f"No notables found for tree {version}")
    return dict(bases=bases, uniques=uniques, rules=rules, notables=notables)


def damage_skills(data):
    """Candidate main skills and their allowed weapon classes for guide estimates."""
    weapons = {}
    for path in (data / "Skills").glob("*.lua"):
        for effect, body in re.findall(r'^skills\["([^"]+)"\] = \{(.*?)^\}', path.read_text("utf-8"), re.M | re.S):
            allowed = re.search(r'weaponTypes = \{([^}]*)\}', body)
            if allowed:
                weapons[effect] = re.findall(r'\["([^"]+)"\] = true', allowed[1])
    candidates = {}
    for body in re.findall(r'^\t\["[^"]+"\] = \{(.*?)^\t\},', (data / "Gems.lua").read_text("utf-8"), re.M | re.S):
        tags = set(re.findall(r'^\t\t\t(\w+) = true,', body, re.M))
        if "grants_active_skill" not in tags or not tags.intersection({"attack", "spell"}):
            continue
        if tags.intersection({"persistent", "travel", "curse", "mark", "warcry", "meta", "aura"}):
            continue
        effect = re.search(r'grantedEffectId = "([^"]+)"', body)
        if effect:
            candidates[effect[1]] = weapons.get(effect[1], [])
    if not candidates:
        raise ValueError("No active damage skills found")
    return dict(sorted(candidates.items()))


def write_table(path, db):
    """Use one row per entry so game data changes are reviewable."""
    fields = []
    for key, value in db.items():
        if isinstance(value, dict):
            rows = [f"{json.dumps(k)}: {json.dumps(v)}" for k, v in value.items()]
            formatted = "{\n    " + ",\n    ".join(rows) + "\n  }"
        elif isinstance(value, list):
            formatted = "[\n    " + ",\n    ".join(map(json.dumps, value)) + "\n  ]"
        else:
            formatted = json.dumps(value)
        fields.append(f"{json.dumps(key)}: {formatted}")
    path.write_bytes(("{\n  " + ",\n  ".join(fields) + "\n}\n").encode("utf-8"))
    print(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("checkout", type=Path, help="Path of Building for PoE2 repository root")
    parser.add_argument("--output", type=Path, default=HERE.parent / "data")
    args = parser.parse_args()
    root = args.checkout.resolve(strict=True)
    shared = shared_data(root)
    shared["damageSkills"] = damage_skills(root / "src/Data")
    maxroll = maxroll_data(root / "src/Data", shared["version"])
    args.output.mkdir(parents=True, exist_ok=True)
    write_table(args.output / "poe2.json", shared)
    write_table(args.output / "maxroll.json", maxroll)

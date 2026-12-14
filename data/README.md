# PoE2 lookup tables

These JSON files preserve the data used in PoB Codes 1.2.0 for the PoE2 1.0 tree. The build packs them locally. They contain game data, with no player builds or account records.

- `poe2.json` provides the class, passive, gem, item, rune, and quest lookups shared by the planner converters.
- `maxroll.json` maps item IDs, notable passives, and English stat descriptions used in Maxroll profiles.

The tables are derived from [Path of Building Community for PoE2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2). See the [upstream notice](../licenses/PoB-LICENSE.txt). Grinding Gear Games retains its rights in Path of Exile game content.

## Refreshing for a game update

This step is optional. A newer upstream checkout can change the tables even when the tree version stays the same. Use the checked-in JSON to reproduce 1.2.0.

Use a trusted local PoE2 checkout with its runtime and the existing `ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest` Docker image. From the extension repository root, run the following with the path to that checkout.

```sh
python tools/refresh_data.py /path/to/PathOfBuilding-PoE2
python package.py --test
```

[lookups.lua](../tools/lookups.lua) runs in the PoB test container with a read-only mount and networking disabled. [refresh_data.py](../tools/refresh_data.py) also reads item bases, stat descriptions, and the passive tree from the checkout. Use `--output <directory>` to preview both files elsewhere before replacing them. Review changes to names, IDs, and stat rules before committing.

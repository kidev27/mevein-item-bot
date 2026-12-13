# Loadout format

`/viewgear` reads the text that the **Copy** button of [Mevein Toolkit](https://github.com/kidev27/mevein-toolkit) puts on the clipboard. The button sits in the empty square beside the tool slot of the in-game inventory. This page is the contract between the two projects. [src/loadout.ts](../src/loadout.ts) reads it.

## Version 1

The text is one JSON object:

```json
{
  "format": "mevein-loadout",
  "version": 1,
  "equipment": [
    { "slot": "weapon", "code": "mv1:sword_15:q100:u7:c5:bfind@74=0.231:bsta@67=30:bdefense@70=64:bint@61=29:jsapphire+4=27:jsapphire+3=22.5" },
    { "slot": "helmet", "code": "mv1:helmet_15:q97:u5:bcrit@61=0.017:bmindmg@75=7:bmaxdmg@79=9" }
  ]
}
```

- `format` is always `mevein-loadout`.
- `version` is `1`. The bot rejects any other version, so a later format can change without old bots misreading it.
- `equipment` has one entry per worn gear slot: `weapon`, `helmet`, `armor`, `boots`, `ring`, `necklace` or `cape`. An empty slot has no entry. Each slot appears at most once.
- `code` is an `mv1` share code, the same code `/builditem code:` takes. Its item must belong to the slot it is listed under.

[test/fixtures/loadout-v1.json](../test/fixtures/loadout-v1.json) is a complete example read from real equipped gear. [test/fixtures/equipped-tooltips.json](../test/fixtures/equipped-tooltips.json) holds the game tooltips it was read from, and the tests check that each card matches its tooltip line for line.

## Limits

- At most 4000 characters, the most a Discord text box holds.
- At most 7 entries. Mount, pet and tool are not part of version 1.
- The share code has no marker for ancient (✸) bonuses, so they show as ordinary bonuses.
- The whole import fails if any entry is invalid. The error names the slot and only the person who ran the command sees it.

## Changing the format

Bump `version` for any change an older reader would misread, and update the toolkit's exporter and this reader together. Keep the shared fixtures identical in both repositories.

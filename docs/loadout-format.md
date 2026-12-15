# Loadout format

`/viewgear` and `/playerstats` read the text that the **Copy** button of [Mevein Toolkit](https://github.com/kidev27/mevein-toolkit) puts on the clipboard. The button sits in the empty square beside the tool slot of the in-game inventory. This page is the contract between the two projects. [src/loadout.ts](../src/loadout.ts) reads the gear and [src/character-code.ts](../src/character-code.ts) the character.

## The copy

Copy Character writes `/playerstats code:` followed by the character and gear. Copy Gear Only writes `/viewgear code:` followed by gear. Both parsers accept the option value alone. Running `/viewgear` without an option still opens the paste box.

```text
mvc1:sigil:l83:int246:glory2:perk-luck3:name-legend27 mv1:sword_15:q100:u7:c5:bfind@74=0.231:jsapphire+4=27 mv1:helmet_15:q97:u5:bcrit@61=0.017 mv1:mount_firewolf:u5:bsta@53=14 mv1:pet_werewolf:bint@96=10
```

- The first part, `mvc1:…`, is the character: class ID, `l` and the level, then the points put into each attribute (`str`, `sta`, `dex`, `int`, `wis`, `luck`), `glory` and the headgear tier, `perk-luck` and the guild Lucky rank, and `name-` with the URL-encoded name. Parts with nothing in them are left out. It is the same code a sheet's **Share code** button gives.
- Then one `mv1` share code per worn item, separated by spaces, in any order. It is the same code `/builditem code:` takes. Each item's slot comes from the item, so a slot can appear once. Mounts and pets have no quality and only bonus lines: `mv1:mount_firewolf:u5:bsta@53=14`, `mv1:pet_werewolf:bint@96=10`.
- Copy Gear Only works with the Character window closed and has no `mvc1` part. `/viewgear` reads either. `/playerstats` then needs `class` and `level`.
- Copy reads the Character window's English text. Guild perks other than Lucky aren't shown there, so they are set with `/playerstats` options.

## Older JSON export

Mevein Toolkit 0.4 and 0.5 copied a JSON object instead. The bot still reads it:

```json
{
  "format": "mevein-loadout",
  "version": 2,
  "equipment": [
    { "slot": "weapon", "code": "mv1:sword_15:q100:u7:c5:bfind@74=0.231:bsta@67=30:bdefense@70=64:bint@61=29:jsapphire+4=27:jsapphire+3=22.5" },
    { "slot": "mount", "code": "mv1:mount_firewolf:u5:bmp@39=43:bsta@53=14:bdefense@54=31:bcrit@69=0.018" }
  ]
}
```

`version` 1 is the same without the `mount` and `pet` slots; other versions are rejected. Each `code` must be an item of the slot it is listed under.

[test/fixtures/loadout-v2.json](../test/fixtures/loadout-v2.json) is a complete example read from real equipped gear, mount and pet, and [test/fixtures/loadout-v1.json](../test/fixtures/loadout-v1.json) the same gear in version 1. [test/fixtures/companion-tooltips.json](../test/fixtures/companion-tooltips.json) holds the mount and pet tooltips; the tests check that bonuses calculated from their rolls match them. [test/fixtures/equipped-tooltips.json](../test/fixtures/equipped-tooltips.json) holds the gear tooltips, and the tests check that each gear card matches its tooltip line for line.

## Limits

- At most 4000 characters, the most a Discord text box holds.
- At most 9 items. The tool is not exported.
- The share code has no marker for ancient (✸) bonuses, so they show as ordinary bonuses.
- The whole paste fails if any item is invalid, and only the person who ran the command sees the error.

## Changing the format

Change `mv1` or `mvc1` to a new prefix for any change an older reader would misread, and update the toolkit's exporter and these readers together. Keep the shared fixtures identical in both repositories.

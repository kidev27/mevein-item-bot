# Mevein Item Bot

The first milestone is a searchable wearable-item catalog and base-stat calculator. The calculator returns structured results for the future Discord commands and item-card renderer. It runs locally without a bot token or a live game account.

## Use the calculator

Use Node.js 24 or newer. This milestone has no runtime dependencies.

```sh
npm run item -- search "wyrmstring bow"
npm run item -- view bow_17 --quality 99 --upgrade 4
npm run item -- view pickaxe --upgrade 6
npm run item -- view bow_17 --quality 100 --upgrade 4 --json
npm test
```

The catalog includes weapons, armor, accessories, capes, mounts, pets, tools, and wedding wear from the reviewed public Mevein client snapshot. Cards for items with no base stats can still use their metadata.

Gear previews default to 100% quality and +0. Non-gear categories use their own limits and reject quality where it does not apply. These defaults are provisional until the Discord command options are chosen. A calculated preview does not assert that a specific quality or upgrade can be obtained for every item on the live server.

## Data and accuracy

- [Catalog snapshot](data/catalog.json) contains normalized item metadata and base-stat rules from public build [3bab18485f8b](https://mevein.com/main.js?v=3bab18485f8b). Its SHA-256 is recorded with the data.
- [Calculator](src/stats.ts) implements standard gear, Abyssal conversion, boss cape parents, and rules for mount speed, pet pickups, tools, and wedding gear.
- [Tests](test/catalog.test.ts) cover all wearable slots, valid base-stat results across the snapshot, input validation, and the verified 100% +4 Abyssal Wyrmstring Bow example.
- Item results show base stats, without jewel effects, rolled affixes, wear from corruption, or character buffs. Client defaults can differ from live values.
- Regenerate the pinned snapshot with `node scripts/import-client.mjs /path/to/public-client.js`. A new build requires reviewing its data layout and rules before changing the pinned checksum.

## Next milestone

Render reusable PNG cards with official Mevein item art and the calculator’s structured output. Connect the renderer to Discord slash commands after the card layout and sample results have been reviewed.

## Contributing

See [the development workflow](CONTRIBUTING.md) for branch names, checks, pull requests, and when to cut a release.

# Changelog

## Unreleased

### Changed
- `/viewgear`'s image lays out each item like the in-game tooltip, with corruption at the bottom in purple.
- Replaced `/item` with three commands. `/builditem` builds a card from an item or loads a share code, which the other options then change; `format:Text` posts the stats as text. `/viewgear` posts the equipped-gear collage. `/help` lists the commands, with a menu for each one's options.
- Removed `/item raw` (use `/builditem format:Text` or the **Stats as text** button), `/item view` (use `/builditem code:`) and `/item search` (the `item` option autocompletes).

### Added
- Simulate a dropped item: `/builditem code:<Toolkit copy> upgrade:5 abyssal:True` shows it upgraded and as its Abyssal version. `item` with a code picks another item instead, such as a class's Abyssal helmet or armor. Quality, corruption, bonus rolls and jewels carry over. Bonus values copied from a tooltip are recalculated from their rolls when the item or upgrade changes, instead of keeping the old item's numbers.
- The character code field also accepts the full `/playerstats code:` command copied from Toolkit.
- Tier list updates now show reviewers the previous build and stat changes. Review decisions synchronize across reviewer messages and failed deliveries retry automatically. Rejections and removals include a reason. New submissions require a character name, while ordinary sheets can stay unnamed.
- Choosing a character in `/tierlist` shows when its build was approved and how its score in that list changed from the approved build it replaced, or that it is a first approval. Rejected, pending and removed builds stay out of this history, and older records without an approval date or previous build say so. Closes #8.
- `/tierlist` now has private page navigation, character sheets and gear collages for approved entries.
- `/finditems` searches equipped items from approved tier list builds with filters, private pages, item cards and share codes.
- `/tierlist` ranks verified builds within each class, F to SSS, by Overall, DPS or Item Find. **Submit to tier list** under a sheet sends the build to each reviewer by DM (or to a review channel), and the submitter sees that it's pending verification. Reviewers approve, reject or later remove it with the buttons on that message, and the submitter gets a DM with the result. Approved builds show their tier and place as Rank on new sheets, the tier as a badge in its color (SSS magenta through A blue, B green, C yellow, D orange, E and F red, after One X's tier list; colors are in `data/build-score.json`). Set `TIERLIST_REVIEWER_IDS` to open submissions, and keep `/app/storage` on a volume.
- Tier list scoring, not yet shown in Discord: burst (average hit with crits), DPS (burst over the attack interval) and effective HP (Max HP with the game's Defense formula) combine into an overall score and a DPS score, and Item Find has a score of its own. Builds enter at level 75 with all nine slots filled. Tiers run F to SSS within each class. Weights, entry rules and tiers are in `data/build-score.json`.
- `/playerstats code:` and `/viewgear` read the copy of Mevein Toolkit 0.6.0: a character code with the class, level, attribute points, glory, guild Lucky rank and name, followed by the gear's share codes; or the gear's share codes alone. `/playerstats` only needs `class` and `level` when the copy has gear only. The JSON export of Toolkit 0.4 and 0.5 still works.
- The gear collage shows each item as a same-size tile: name and icon, rarity, tier and slot, gear score, required level and corruption, then stats, bonus lines and jewels.
- Character sheets are laid out across: name, level, class, gear score, points and rank (a dash unless the build is on the tier list) beside the attributes, then the worn gear's icons, then the combat stats in three columns. Damage shows as Min Damage and Max Damage, and Bloodline damage is listed.
- `/viewgear` and `/playerstats` read version 2 of the gear export, which adds the mount and pet (Mevein Toolkit 0.5.0). Version 1 still works.
- Mounts and pets take bonus lines, sized like gear of their own level (Fire Wolf 60, premium mounts and pets 75, most others 20), on cards, collages and character sheets.
- Character sheets highlight the class's bloodline attribute and the stats players compare first: Damage, Critical Chance, Max HP, Defense, Movement Speed and Item Find. They no longer show Attack, Critical Damage or the attack interval.
- `/playerstats` posts a character sheet: class, level, attribute points, glory headgear, guild perks and gear, from a Mevein Toolkit export, item share codes or a character code. The sheet uses the game client's own character-stat formula and the live server's class values. Its buttons share the code, show the gear collage, open an **Edit build** box and post the stats as text. A **Submit to tier list** button is shown for a later release.
- `/viewgear` posts a collage of equipped gear pasted from the Mevein Toolkit **Copy** button. The format is described in [docs/loadout-format.md](docs/loadout-format.md).
- MIT License.
- Dockerfile for hosting the bot, with the official icons exported at build time.
- Bot logo in `assets/logo.png`, drawn by `scripts/make-logo.mjs`.
- README section on hosting the bot for other servers.

### Fixed
- Character sheets now match the in-game Critical chance and Item Find to the decimal. A bonus copied as its tooltip shows it (+2.0%) is counted at the exact value its roll gives (1.95%), as the game counts it. Share codes keep the tooltip's value.
- Character sheets round attributes down and regeneration to one decimal, as the Character window does.
- Character sheets left out the MP everyone gets back a second (0.8 at level 1, rising to 5 at level 75), so MP Regen read lower than the in-game Character window.
- An Archer's character code pasted into Discord failed: Discord turns its `:ninja:` into an emoji. The bot turns it back.
- The ✦ mark on bonus lines showed as an empty box; it is now drawn as a star.
- HP, MP and critical chance gains per upgrade level now match the live server.
- Item data now uses the live server's tune values: Abyssal armor, helmet, boots, ring, necklace, wings and cape power; HP, MP, HP Regen and MP Regen bonus ranges; jewel values; and quality thresholds (green 40%, red 99%). Max MP and MP Regen bonuses no longer need entered values. `scripts/import-live-tune.mjs` refreshes the data from the game's first socket message.
- `/item` is now a server-only command, so cards are always posted for the whole channel instead of privately.

## 0.1.0 — 2026-12-12

First release: a Discord bot you can run in your own server.

### Added
- `/item build` posts a PNG card laid out like the in-game tooltip, with the item's official icon and a share code.
- `/item raw` posts the same stats as text, `/item view` recreates a card from a share code, `/item search` finds items by name and slot, and `/item help` lists the commands.
- Quality, upgrade level, corruption, bonus lines and jewels, checked against the game's rules. Bonus lines are colored by roll, as in the live game.
- Merchant sell price on the card.
- **Share code**, **Command** and **Stats as text** buttons under each card.
- `npm run card` and `npm run item` to render cards and calculate stats locally.
- Item data from public client build 3bab18485f8b, with live tuning for values the live server changes.

### Known limits
- Max MP and MP Regen bonus values are tuned on the live server; enter the values to match an item exactly.
- Mount and pet bonus lines aren't supported yet.
- Official icons aren't in the repository. Run `npm run icons` to export them.

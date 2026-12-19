# Mevein Item Bot

A Discord bot that renders Mevein wearable items as PNG cards. Each card copies the in-game tooltip layout and uses the item's official icon. You can choose any item, quality, and upgrade level, and anyone can recreate the same card from its share code. It also builds character sheets from a class, level, attribute points, buffs and gear.

```
/builditem item:Abyssal Wyrmstring Bow quality:100 upgrade:4
/builditem code:mv1:bow_17:q100:u4 upgrade:6
/playerstats class:Dark Sigil level:99 int:150 sta:80 gear:mv1:sword_15:q100:u7
/viewgear
```

## Set up

Use Node.js 24 or newer.

```sh
npm ci
npx playwright install chromium   # one-time, for the icon export
npm run icons                     # exports official icons to assets/items/ and boss portraits to assets/mobs/
npm test
```

`npm run icons` needs network access to mevein.com. Without the icons, cards still render with an empty icon slot.

## Render cards locally

```sh
npm run card -- bow_17 --quality 100 --upgrade 4
npm run card -- boots_15 --quality 99
npm run card -- pickaxe --upgrade 6
npm run card -- bow_15 --quality 100 --corruption 2
npm run card -- rod_15 --quality 100 --bonuses "WIS 55%, Max MP +84 53%"
npm run card -- bow_17 --upgrade 6 --jewels "Topaz +4, Topaz +4"
npm run card -- mv1:abyss_wings_17:q99:u9
```

Each command saves a PNG in the `output/` folder at the project root and prints the file's full path and share code. Add `--out path/to/card.png` to choose the file.

In PowerShell, `npm run` can drop the `--`, so the options never reach the command. Run the script with Node directly instead:

```powershell
node src/render-cli.ts bow_17 --quality 100 --upgrade 4
```

The calculator prints text or JSON to the terminal and doesn't save a file:

```sh
npm run item -- search "wyrmstring bow"
npm run item -- view bow_17 --quality 99 --upgrade 4
npm run item -- view bow_17 --quality 100 --upgrade 4 --json
```

## Run the bot in a Discord test server

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create an application. Under **Bot**, reset and copy the token.
2. Under **OAuth2 → URL Generator**, select the `bot` and `applications.commands` scopes and the **Send Messages** and **Attach Files** permissions. Open the generated URL and add the bot to your private test server.
3. Copy `.env.example` to `.env` and fill in the token, application ID, and test server ID. To copy the server ID, turn on Developer Mode in Discord, then right-click the server.
4. Register the slash commands, then start the bot:

```sh
npm run register
npm run bot
```

Commands registered to a test server appear immediately. If you leave `DISCORD_GUILD_ID` empty, `npm run register` registers the commands globally.

| Command | What it does |
| --- | --- |
| `/builditem` | Posts an item card and its share code. Give `item` (autocompletes) to start from scratch, or `code` to load a share code; the other options change it: `quality` (default 100), `upgrade` (default +0), `corruption` (default 0), `bonuses` (e.g. `STA +19 73%, WIS 55%`) and `jewels` (e.g. `Topaz +4 (+27 DEX), Ruby +2`). To simulate a dropped item, right-click it in Mevein, choose **Copy code** (Mevein Toolkit 0.17 or later), paste it in `code`, set `upgrade`, and add `abyssal:True` for its Abyssal version, for example `/builditem code:<copied code> upgrade:5 abyssal:True`. Red-tier gear becomes the Abyssal piece of its slot and weapon type; helmets and armor have one per class, so give `item` with yours instead. Quality, corruption, bonus rolls and jewels carry over, and bonus values are worked out from the rolls. Changing `upgrade` also recalculates bonus values copied from a tooltip. With `format:Text` it posts the stats as text instead of an image. |
| `/playerstats` | Posts a character sheet and its character code. Paste what [Mevein Toolkit](https://github.com/kidev27/mevein-toolkit) **Copy → Copy Character** gives in `code`: with the Character window opened first, it holds the class, level, attribute points, glory, guild Lucky rank, name and gear. Or give `class` and `level`, then any of: attribute points (`str`, `sta`, `dex`, `int`, `wis`, `luck`), `glory` headgear, guild perk ranks (`vitality`, `fury`, `bulwark`, `lucky`), `gear` (a Toolkit copy or item share codes separated by spaces) and `name`. A sheet's **Share code** also loads in `code`. The other options change what `code` gives. With `format:Text` it posts the stats as text. |
| `/tierlist` | Shows the verified builds of each class, ranked F to SSS, by `list`: Overall (default; damage and survival), DPS or Item Find. Pick a `class` to filter the rankings. Browse pages or choose a character to see when its build was approved and how its score in that list changed from its previous approved build, and to open **View character sheet** and **View gear** privately. **Back to rankings** restores your page and filters. |
| `/finditems` | Privately browse gear from current approved tier list builds. Try `/finditems item:bow bonuses:DEX 30, Critical Chance 5%`. Filter by name, ID, weapon type, slot, minimum quality or upgrade. Each comma-separated bonus must meet its minimum displayed value (omit the number for any value). Base stats, roll percentages and jewels are excluded. Pick a result for its card and share code. |
| `/viewgear` | Opens a box to paste gear copied with **Copy → Copy Gear Only** of [Mevein Toolkit](https://github.com/kidev27/mevein-toolkit), then posts a collage of the equipped gear with each item's share code. You can also paste up to 25 item codes, several for one slot, to compare items in one image. Add `player:` to post the gear of a player on the tier list instead (names autocomplete from approved builds). See the [loadout format](docs/loadout-format.md). |
| `/bosses` | Posts the world boss timers from the game website's public status ([mevein.com/status.json](https://mevein.com/status.json)), one entry per boss with its portrait. Alive bosses come first, then the rest by spawn time. Countdowns tick live in Discord, in each reader's time zone. Portraits are drawn by the wiki's renderer with the item icons (`npm run icons`); without them the timers still show. |
| `/help` | Lists the commands, with a menu that shows each one's options. Only you see it. It is built from the command definitions, so it stays current. |

Every card has three buttons: **Share code**, **Command** (a `/builditem` command that posts the same card) and **Stats as text**. Each replies only to the person who clicks it, as plain text they can copy. To post the stats as text for everyone, use `/builditem format:Text`.

Every character sheet has **Share code**, **View gear** (the collage of its gear), **Edit build** and **Stats as text** buttons, each answering only the person who clicks it. **Edit build** opens a box filled in with the sheet's class, level, name, points, buffs and gear, and posts a new sheet. **Submit to tier list** sends the build to the reviewers by DM (or to a review channel); only the person who posted the sheet can submit it. A new submission requires a character name, level 75 or higher and all nine gear slots. Names remain optional for ordinary sheets. Use the same button to update a character. The bot matches class and name ignoring case, so one Discord user can submit multiple characters. A changed build replaces a pending submission immediately. The current approved build stays ranked and searchable until a reviewer approves the update. Once a reviewer approves it, it shows on `/tierlist`, and new sheets of that exact build show its tier and place as Rank.

Builds are scored from three numbers. Burst is the average hit with crits counted in, DPS is burst over the time between attacks, and effective HP is Max HP with the game's Defense formula (a hit is cut to 60 / (60 + Defense)). Overall counts DPS 30%, burst 20% and effective HP 50%; DPS counts DPS and burst equally; Item Find ranks by Item Find. Each score uses logarithms, so doubling a stat adds the same amount at any level. Tiers are per class: one step is the class's score range divided by 48, SSS holds the best build, each tier below is one step lower, and builds more than 17 steps below the best keep their place without a tier. Weights, entry rules and tiers are in [data/build-score.json](data/build-score.json).

Errors, such as an unknown item or an out-of-range upgrade, are only shown to the person who ran the command.

## Host the bot for other servers

The bot only makes outgoing connections to Discord, so any always-on machine with Docker can run it: a small Linux VPS with 1 GB of memory, a free cloud VM, or a host that builds from a Dockerfile, such as Railway or Render (as a background worker, with no port). Keep the test application for development and create a second one for the public bot, so test commands never show up for users.

1. In the [Discord Developer Portal](https://discord.com/developers/applications), create the public application, for example "Mevein Item Bot".
2. Under **General Information**, upload [assets/logo.png](assets/logo.png) as the app icon and add a short description. Under **Bot**, upload the same image as the bot's icon and turn on **Public Bot** so others can add it.
3. Under **Installation**, keep **Guild Install** with the `bot` and `applications.commands` scopes and the **Send Messages** and **Attach Files** permissions. Share the **Install Link** shown there.
4. On the host, create a `.env` with that application's token and ID, and leave `DISCORD_GUILD_ID` empty. Then register the commands globally once, and again whenever the commands change:

```sh
npm ci
npm run register
```

5. Build and start the bot. The build exports the official icons, so it needs network access to mevein.com:

```sh
docker build -t mevein-item-bot .
docker run -d --name mevein-item-bot --restart unless-stopped --env-file .env -v mevein-item-bot-data:/app/storage mevein-item-bot
```

The `mevein-item-bot-data` volume keeps the tier list when the container is replaced. To take tier list submissions, set `TIERLIST_REVIEWER_IDS` in `.env` to a comma-separated list of reviewer Discord IDs (see `.env.example`): the bot DMs each reviewer the submission with **Approve** and **Reject** buttons. A reviewer needs to share a server with the bot. To review in a channel instead, also set `TIERLIST_REVIEW_CHANNEL_ID`; the bot needs **Send Messages** and **Attach Files** there. Restrict that channel to reviewers because it contains review notes.

Reviewers can inspect gear and compare an update with the previous sheet. The first decision applies to all reviewers. Approval and rejection accept optional reviewer notes. Rejection and removal require a reason that goes to the submitter by DM. Closing DMs does not reverse a decision.

The existing tier list file retains review history and tracks each message. Failed review deliveries and edits retry at startup and every five minutes. Older pending entries without saved message IDs are sent again on upgrade. The bot cannot synchronize older copies whose IDs were never saved.

To update, pull the latest code, rebuild, then run `docker rm -f mevein-item-bot` and the `docker run` command again. To change the logo, edit `scripts/make-logo.mjs` and run `node scripts/make-logo.mjs`.

## Track blacksmith rates

The game never shows upgrade odds: the server rolls them. Log each try at the anvil (for example on staging) and see the observed rates:

```bash
npm run smith -- add 7 fail --charm      # from +7, failed, with Smith's Blessing
npm run smith -- add 3 ok --smith spire  # results: ok, fail or broke
npm run smith -- rates                   # add --by-smith to split by smith
npm run smith -- undo                    # remove the last try
```

To log tries automatically while you play on staging, install `scripts/smith-tracker.user.js` in a userscript manager (Tampermonkey or Violentmonkey). It only watches the game's messages: every upgrade is logged as it happens, and a panel in the corner shows the rates. **Export** saves the tries as `smith-tracker.jsonl`, which the commands above can read with `SMITH_TRACKER=path/to/smith-tracker.jsonl npm run smith -- rates --by-smith`.

Tries are saved to `storage/smith-tracker.jsonl` (set `SMITH_TRACKER` for another file). The 95% range shows how sure a rate is: it narrows as you log more tries.

## Data and accuracy

- [Catalog snapshot](data/catalog.json) contains normalized item metadata and base-stat rules from public build [3bab18485f8b](https://mevein.com/main.js?v=3bab18485f8b). Its SHA-256 is recorded with the data.
- [Calculator](src/stats.ts) implements standard gear, Abyssal conversion, boss cape parents, and rules for mount speed, pet pickups, tools, and wedding gear. [Card text](src/present.ts) follows the game's tooltip labels, line order, and number formatting.
- Tests check calculator results against in-game tooltips, including the 100% +4 Abyssal Wyrmstring Bow, the 99% Crimson Sabatons, and a 100% Bloodmoon Dragon Bow with Corruption 2.
- Corruption lowers each base stat by 3% per point, as in the game. Share codes include it as `:c2`.
- Bonuses are written as the game shows them: `STA +19 73%` or `Critical Chance +1.4% 53%`, separated by commas. With only a roll (`WIS 55%`), the bot calculates the value. With a value, the card shows that value exactly. Share codes include bonuses as `:bsta@73`, with `=19` when a value was entered.
- The live server retunes some numbers that the public client doesn't include, such as Max MP and MP Regen bonus ranges, jewel values, roll color thresholds and the power of some Abyssal pieces. The bot applies these from [live tune data](data/live-tune.json), so base stats, corruption and bonus values match in-game tooltips.
- Jewels are written as the game shows them: `Topaz +4` or `Topaz +4 (+27 DEX)`. An effect in brackets is used as is; otherwise it is calculated. Share codes include jewels as `:jtopaz+4`.
- The card shows what a merchant pays, using the client's formula: item price × sell rate, scaled by upgrade, bonus lines past the second, and quality. The text format leaves the price out.
- [Live tune data](data/live-tune.json) holds the values the live server changes from the public client, named as the server's `tune` message names them. [src/live-tune.ts](src/live-tune.ts) maps each key onto the catalog; percent values arrive in display units (`0.25` for 0.25%) and are divided by 100. To refresh it after a game update, open DevTools > Network > Socket in the game, reload, save the first message the server sends to a file outside this repository (it also holds account details), and run `node scripts/import-live-tune.mjs path/to/message.json`.
- Mount and pet bonus lines are sized like gear of a set level, from the client: premium mounts and pets 75, a short table for some others (Fire Wolf 60), and 20 for the rest. Cards for mounts and pets show their bonuses; their riding speed, pickup times and sell prices don't yet follow the live server.
- Character sheets use the game client's own estimate of a character's stats from class, level, gear and attribute points, with the class values the live server retunes. Glory headgear and the guild Lucky perk are part of that estimate. The server applies the other guild perks; the sheet follows their in-game text (Vitality +2% Max HP, Fury +1% damage, Bulwark +20 Defense a rank). Skills, potions, blessings, forts and altars aren't included. A character code is `mvc1:<class>:l<level>`, then attribute points such as `:int150`, `:glory3`, guild perks such as `:perk-hp5` and `:name-<URL-encoded name>`, followed by each item's `mv1` share code, separated by spaces.
- Cards don't include character buffs or the LOCKED line, which is a player setting. A preview doesn't mean that quality or upgrade level is obtainable for that item on the live server.
- Regenerate the pinned snapshot with `node scripts/import-client.mjs /path/to/public-client.js`. A new build requires reviewing its data layout and rules before changing the pinned checksum.

## Contributing

The project is released under the [MIT License](LICENSE). See [the changelog](CHANGELOG.md) for what each release contains and [the development workflow](CONTRIBUTING.md) for branch names, checks, pull requests, and when to cut a release.

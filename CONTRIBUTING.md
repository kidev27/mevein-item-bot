# Development workflow

Use Node.js 24 or newer. Install dependencies with `npm ci`. Before opening a pull request, run `npm run check` (TypeScript) and `npm test`. CI runs both.

## Branches and reviews

Start each change from the latest `main`. Use a short-lived branch such as `feat/item-card-renderer`, `fix/abyssal-stat-rounding`, or `docs/discord-setup`.

```sh
git switch main
git pull --ff-only
git switch -c feat/item-card-renderer
npm run check
npm test
```

Open a pull request into `main` and describe the change and its verification. Keep the catalog, stat calculation, PNG rendering, and Discord integration separable so each can be tested locally. Discord command logic lives in `src/bot/handlers.ts` and is tested without connecting to Discord. For card layout changes, attach before and after PNGs from `npm run card` to the pull request. For a client-data refresh, record the reviewed build and keep the existing known-item checks passing or explain any changes. When an in-game tooltip shows a value that differs from the client default, add it to `data/live-tuning.json` with a note on where it was confirmed, and add a test for that tooltip. Merge after CI passes and delete the feature branch once merged.

The repository is maintained under `kidev27`. Keep commit authorship and committer metadata associated with that account for maintainer commits.

## Releases

Use the GitHub release page and a version tag when a change is ready for people to install or run. Keep ordinary documentation and cleanup changes on `main` and batch them into the next meaningful release. Keep earlier version tags pointing at their original commits.

The first tagged release is planned for a testable Discord build that can render a wearable item and reproduce a build from its share code. Before tagging, run the local suite, verify sample PNGs, and exercise the slash commands in a private Discord test server.

Keep Discord credentials in local environment variables or a local `.env` file. Use placeholders in any committed example configuration.

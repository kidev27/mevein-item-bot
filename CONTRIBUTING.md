# Development workflow

Use Node.js 24 or newer. The catalog and calculator currently have no install step. Run `npm test` before opening a pull request.

## Branches and reviews

Start each change from the latest `main`. Use a short-lived branch such as `feat/item-card-renderer`, `fix/abyssal-stat-rounding`, or `docs/discord-setup`.

```sh
git switch main
git pull --ff-only
git switch -c feat/item-card-renderer
npm test
```

Open a pull request into `main` and describe the change and its verification. Keep the catalog, stat calculation, PNG rendering, and Discord integration separable so each can be tested locally. For a client-data refresh, record the reviewed build and keep the existing known-item checks passing or explain any changes. Merge after CI passes and delete the feature branch once merged.

The repository is maintained under `kidev27`. Keep commit authorship and committer metadata associated with that account for maintainer commits.

## Releases

Use the GitHub release page and a version tag when a change is ready for people to install or run. Keep ordinary documentation and cleanup changes on `main` and batch them into the next meaningful release. Keep earlier version tags pointing at their original commits.

The first tagged release is planned for a testable Discord build that can render a wearable item and reproduce a build from its share code. Before tagging, run the local suite, verify sample PNGs, and exercise the slash commands in a private Discord test server.

Keep Discord credentials in local environment variables or a local `.env` file. Use placeholders in any committed example configuration.

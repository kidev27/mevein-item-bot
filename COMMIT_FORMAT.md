# Commit message format

Use this convention for all future commits:

```text
<type>[optional scope]: <short description>

[optional body explaining what changed and why]

[optional issue reference]
```

## Types

| Type | Purpose |
| --- | --- |
| `feat` | New functionality |
| `fix` | Bug fixes |
| `docs` | Documentation |
| `refactor` | Restructuring without behavior changes |
| `perf` | Performance improvements |
| `test` | Test additions or changes |
| `build` | Dependencies, packaging, or build tooling |
| `ci` | Workflow changes |
| `chore` | Repository maintenance |

## Rules

- Use lowercase types and optional scopes.
- Write an imperative description, such as "add", "fix", or "update".
- Aim for a subject under 72 characters, without a trailing period.
- Separate the subject and body with a blank line.
- Add a body when the reason or tradeoffs need explanation.
- Put issue references in the footer, such as `Refs #123` or `Closes #123`.
- Mark breaking changes with `!` before the colon and explain them in a
  `BREAKING CHANGE:` footer.
- Set both author and committer to
  `kidev27 <347070906+kidev27@users.noreply.github.com>`.
- Do not include additional attribution or `Co-Authored-By` trailers in commits,
  code, or documentation.
- Never include secrets.

## Examples

```text
feat(card): display jewel bonuses
fix(tracker): exclude paused time from gold rate
docs: clarify installation steps
chore(deps): update discord.js
```

A breaking change with a body and footer:

```text
feat(share-code)!: require the new code version

Use a versioned format to support additional item options.

BREAKING CHANGE: Previous share codes must be converted before use.
```

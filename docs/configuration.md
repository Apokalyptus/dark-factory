# Configuration reference

Run `./setup` to generate `.factory/setup.yaml`. It is plain text: use spaces for indentation. For example, `minutes: 20` sets the worker budget to twenty minutes. Unknown keys fail validation. Do not store secrets here. Edit the file for runtime changes; re-run the builder for generated documents or workflows.

| Setting | Meaning |
| --- | --- |
| `schema` | Format version, currently `1`. Not a product version. |
| `git` | `base_branch` (default `main`, outside `factory/`), `fast_forward` (safe fast-forward before work/cleanup), `delete_merged_branches`, `remove_completed_worktrees`, `sync_ticket_status`. Worker refuses wrong/detached branches, dirty trees, diverged bases or duplicate ticket branches/PRs. |
| `repository` | `local` skips GitHub; `existing` needs a GitHub origin; `private` or `public` request a new origin if absent. |
| `tracker`, `intake` | `markdown` or `github` determines where tickets live. `interactive` or `tickets` sets the handover suggestion. |
| `language` | Assistant response language, e.g. `Deutsch`. |
| `skills`, `install` | Skill names, plus `local`, `global` or `skip` for missing skills. Resolution order: project `.pi`, project `.agents`, Pi agent home, user `.agents`. New downloads use the pinned Matt Pocock revision in `src/generate.ts`; preinstalled versions are reused, not replaced. Install custom skills manually before selecting them. Review upstream licensing before redistributing. |
| `models` | Each of `analyst`, `planner`, `developer`, `tester`, `reviewer` accepts `default` or `provider/model`. Use `pi --list-models` to find identifiers. Provider login remains with Pi. |
| `autonomy` | `supervised` processes approved tickets; `assisted` also asks before each job. Neither merges. |
| `test`, `lint` | Trusted shell commands. For Node try `node --test --test-reporter=tap`. Test output must contain [passing named cases](../templates/guide.md#what-counts-as-evidence) for every acceptance criterion. Exit code zero alone is insufficient. |
| `gates` | `active` means configured, `pending` means prerequisites remain, `disabled` means off. Tests must be active before starting a worker. |
| `retries`, `reviews`, `minutes` | Extra attempts after failed checks, extra attempts after review feedback (0–5 each), and time budget (1–240 minutes). Corrections edit the same worktree and rerun checks before independent review. A correction without file changes consumes one attempt from the originating check or review budget. No extra model calls are added beyond these limits. |
| `release`, `conventions`, `changelog`, `tags`, `autoRelease` | Product policy: `semver`, `calendar`, `existing` or `later`. The worker respects the commit prefix setting. Changelog and tag preferences guide humans and agents; no automatic bump or tagging. The optional GitHub release workflow publishes when a human pushes a `v*` tag. |

## GitHub gates

Project workflows take effect after a human commits and pushes them. Active local tests and lint generate an Actions workflow for npm projects with a lockfile. Dependabot can generate weekly npm updates. CodeQL generation is limited to detected public JavaScript/TypeScript projects; private requests stay pending. Required approvals are a manual branch-protection task. Check the repository's Actions and Security settings, plan, billing and permissions yourself; a generated file is not proof GitHub will run it. Existing workflows are not deleted if you turn a feature off.

## Mistral Vibe

For example, select `mistral-vibe/mistral-5-flash` if your account has access. Use a trusted user installation of `npm:pi-mistral-vibe` in Pi's agent directory (`$PI_CODING_AGENT_DIR/npm/node_modules` or `~/.pi/agent/npm/node_modules`). In Pi, use `/login mistral-vibe` and `/mistral-vibe-refresh`. The builder does not install this extension or store its key.

Model selection and `./factory doctor` use Pi's RPC catalog for this provider. This can contact Mistral without sending a prompt. The offline fallback entry alone does not establish access. A catalog entry does not guarantee available credits. Workers keep automatic extension discovery disabled and opt into this provider only for matching roles, including a matching Pi default. Other extension providers are not automatically trusted.

## Adding a role-specific model

In Advanced setup, use the same numbered list for all roles. For example, choose `1` for everyone, then `2` for the reviewer. Enter keeps the displayed value; `default` uses Pi's own settings. Type `?` to see the list again. A wrong number repeats only that question.

The YAML file stores names, not menu numbers. To change it manually, edit only the relevant line under `models`, leaving the other roles intact. For example, replace `reviewer: default` with `reviewer: provider/model` using a real identifier from Pi. Run `./factory doctor` to check credentials before starting another job. Commit the settings once reviewed.

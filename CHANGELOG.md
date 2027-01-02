# Changelog

This project follows Semantic Versioning. Release notes use Keep a Changelog categories.

## Unreleased — 0.1.0-alpha.1

### Added

- Guided setup, configuration replay, dry runs and independent project instances.
- Pi roles, Matt Pocock skill discovery and installation, Herdr launch and readiness checks.
- Local Markdown and GitHub ticket flows, worktree execution, isolated checks, independent review and local reports.
- Optional GitHub workflows and generation manifest.
- Guided model selection, recovery instructions and project-specific next steps.
- Extensible Definition of Ready, pre-implementation planner checks and `needs-info` feedback.
- Requirement IDs, per-criterion test evidence and links to the tested commit in PRs and local reports.
- Branch sanity guard (`./factory sanity`), safe fast-forward, duplicate branch/PR prevention and verified post-merge cleanup (`./factory cleanup [--dry-run]`).
- Builder CI workflow (`.github/workflows/builder.yml`) running type checks and isolated tests on pull requests.
- Herdr project cockpit (`./factory cockpit`) creating/reusing a `factory: <project>` workspace with `overview` and per-agent role tabs, live agent status reporting (`idle`, `working`, `blocked`) and `./factory status`.

- Mistral Vibe model discovery, non-inference readiness checks and selective provider loading in workers.

### Changed

- Worker tickets require readiness fields and numbered acceptance criteria. A successful test exit alone no longer permits publication. See `templates/guide.md` for the expected reporter output.

- Developers edit files directly in a write-restricted worktree instead of returning full files in JSON. The coordinator stages validated changes and reruns tests and independent reviews on corrections.

### Fixed

- Save per-attempt check output and pass failure context from both stdout and stderr to the developer. Corrections without edits retain their original feedback and respect the configured retry limits.

### Added

- Optional per-role thinking levels in Advanced setup, with `default` preserving existing behavior.
- Structured agent termination diagnostics and bounded review prompts with file maps for large changes.

### Added

- Atomic per-run checkpoints and explicit `./factory resume <run-id>` for interrupted local Markdown-ticket runs. Resume validates ticket/config/base/worktree identity, rechecks evidence and preserves manual review and merge gates.
- `./factory import <ticket-id> <source-worktree>` creates a new run from a preserved local recovery worktree with source provenance and fresh checks/reviews.

### Known limitations

- Linux worker checks require bubblewrap. Real AI and hosted GitHub acceptance trials are pending. No automatic migration or merge. Resume/import currently support local repositories only; GitHub resume/import and parallel workers are not enabled.

# Your project's factory

You are now in your software project. You can close the builder. Run commands in a terminal in this folder, one line at a time.

1. `./factory doctor` checks local tools, Pi credentials and Git history. It does not send an AI prompt. If Pi has no account, start `pi`, type `/login`, follow your provider's instructions, choose a model with `/model`, then exit. Never put passwords in YAML.
2. `./factory analyse` starts a fresh conversation. Try: “I want a small command-line program to convert Celsius to Fahrenheit. Ask about missing details before planning.” Answer in your own words. Discuss the specification and approve it only when the examples match what you want. `./factory plan` turns a saved specification into tickets. `./factory cockpit` opens or reuses a dedicated Herdr workspace (`factory: <project>`) with an `overview` tab and one tab per agent role (`analyst`, `planner`, `developer`, `tester`, `reviewer`). While `./factory work`, `analyse` or `plan` run, each role's tab status updates live (`idle`, `working`, `blocked`). Run `./factory status` or `tail -f .factory/reports/live.log` in the `overview` tab to inspect recent activity.
3. Set a real `test` command in `.factory/setup.yaml` (for example `node --test tests/*.test.js`) and set `gates.tests` to `active`. It must fail if the software is broken and print individual passing test names to standard output. For Node use `node --test --test-reporter=tap`; for Python use `pytest -v`. Silent checks are not enough. Pending means requested but not available. For a new app, agree the test command with the analyst before implementation. Review all commands before running them.
4. Review the files with `git status`. Save the factory, configuration, approved spec and any project source in a Git commit. A commit is a local snapshot, not an upload. For a new empty project, review and run `git add factory .factory AGENTS.md docs`, then `git commit -m "chore: configure project factory"`. Add `.pi/skills` if installed locally. Do not add credentials. If Git asks, configure your name and email with `git config user.name "Your Name"` and `git config user.email "you@example.com"` using your details. For GitHub, check `git remote -v` and publish your initial branch only if intended, e.g. `git push -u origin main`.
5. Approve one small ticket. With Markdown copy `.scratch/example.md` to `.scratch/1.md`, edit the description and change the first line to `Status: ready-for-agent`. Keep these queue files untracked. With GitHub apply the `ready-for-agent` label to a trusted issue. `Depends-on: 2, 3` means both prerequisites must be done first. Never approve untrusted instructions.
6. `./factory work --once` runs one job in a separate working folder. `--batch` takes the current queue; `--watch` checks every minute until Ctrl+C. Only run in trusted projects. The developer uses Pi edit/write tools in the ticket worktree. Bubblewrap restricts persistent writes to that folder and protects existing factory and Git files. The developer still has network and host read access. Linked files in editable paths are unsupported. Refresh expired credentials in Pi before retrying. Development and checks require Linux and bubblewrap (`bwrap`); install the `bubblewrap` package with your system package manager, e.g. `sudo apt install bubblewrap` on Ubuntu. Checks see a read-only project, system binaries under /usr, existing node_modules and writable /tmp, without your home or network. Install trusted dependencies yourself first. Interactive Pi and its read tools are not sandboxed. Pi sends project context to your chosen provider. No automatic merge.
7. Read `.factory/reports/` and inspect the branch or GitHub pull request (a proposal to merge changes). After manual merge, run `./factory sanity` and `./factory cleanup --dry-run` to preview cleanup, then `./factory cleanup` to fast-forward the base branch, remove verified merged factory branches and synchronize ticket status. Reports and failed worktrees are always kept. For blocked jobs inspect `git worktree list` and the report before retrying. Never remove a worktree with unsaved edits. If `./factory sanity` reports a stale `.git/factory.lock` and no worker is running, remove it manually. If the base branch diverged or upstream changed `.factory/`, review and reconcile manually (`git status`, `git pull --ff-only`).

### Resume an interrupted local run

Each new worker run writes `.factory/reports/<run-id>/checkpoint.json`. If an agent or check interrupts a local Markdown-ticket run, inspect `result.json`, the checkpoint and `git worktree list`. After stopping the old worker and reviewing the preserved files, continue the same run explicitly:

```sh
./factory resume <run-id>
```

Resume is refused if the ticket, factory configuration, readiness policy, base commit, branch, worktree or staged/unstaged content changed. It never deletes reports or merges a branch. A tested checkpoint is checked again before reviews; an approved reviewer is not invented from an earlier aborted response. Already published runs only report their existing branch/PR. GitHub-issue resume is not enabled in this version. Use `./factory work --once` for a new run, not to duplicate an interrupted one.

### Import a preserved recovery worktree

If an older run has no checkpoint or its base is no longer current, do not invent a checkpoint. After reviewing the source, import it as a **new run** from the current base:

```sh
./factory import <ticket-id> /path/to/recovery-worktree
```

The source must be a local recovery branch outside the current project. The command records source branch, HEAD, tree and content hashes in `import-provenance.json` and the new checkpoint. It copies only ordinary text-file changes, rejects protected paths, links, binary files, deletions and unrelated overwrites, and leaves the source unchanged. Definition of Ready, all tests, tester and reviewer run again; earlier approvals are not inherited. Import currently supports local repositories only and never merges automatically.

## Before a ticket starts

`ready-for-agent` is permission to check a ticket, not permission to skip checks. Start with `.factory/ticket-example.md`. Keep the same `Requirement: REQ-TEMP-1` in your specification and related tickets. Write `AC-1: ...`, `AC-2: ...` for concrete outcomes. The file `.factory/definition-of-ready.md` explains each required field. Check additional boxes there to require extra answers in your project. Save the changes in Git.

The worker checks the fields, waits for dependencies and asks a separate planner to review the answers without tools. If it finds gaps, it sets `needs-info` and prints the reasons. See `.factory/reports/<run>/readiness.json`. Correct the ticket and explicitly approve it again. A failed planner call does not start implementation.

## What counts as evidence?

For ticket 7, the test for `AC-1` must be named `DF_7_AC_1` (pytest: `test_DF_7_AC_1`). The developer agent receives the exact names. The runner must print one passing result for each name: TAP `ok 1 - DF_7_AC_1`, Node `✔ DF_7_AC_1` or pytest `test_converter.py::test_DF_7_AC_1 PASSED`. Other runners need a compatible reporter. Each name must occur in a single tracked test source. An empty successful command, unrelated tests and skipped tests do not count.

If a check fails, inspect `.factory/reports/<run>/test-1.log` or `lint-1.log` for the first implementation attempt. Later attempts use `-2`, `-3`, etc. Logs contain both captured streams (8 MiB process capture limit) and may include sensitive diagnostics. The developer receives bounded failure excerpts, not the entire log for large runs. Corrections without edits use the remaining retry budget and cannot proceed to review.

Open `.factory/reports/<run>/evidence.md` to follow the requirement to its commit and each passing test. On GitHub the same table appears in the PR and `result.json` records its URL. `requirement.md` preserves the approved ticket locally; keep reports private. Review the assertions, not just the green result. After any new commit rerun verification before merging: the evidence applies only to the recorded commit.

## Adjusting the project

Edit `.factory/agents/*.md` for role instructions. Edit `.factory/setup.yaml` for models, language, limits and commands. `default` uses Pi settings. Start with one ticket. If you change a generated workflow's settings, re-run the builder with `--reconfigure` and inspect the Git diff; old workflows are not deleted. Keep `.factory/manifest.yaml` for future comparisons. A branch is a separate line of work; use `git branch --list 'factory/*'` to find local proposals.

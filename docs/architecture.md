# Architecture

**The handover is the boundary.** Builder changes are developed here. A project owner maintains the generated instance there. There is no shared scheduler, cloud database or builder checkout dependency after generation.

```mermaid
flowchart LR
  subgraph Builder
    S[Shell bootstrap] --> Q[Survey or saved YAML]
    Q --> V[Validate and preview]
    V --> A[Confirm and provision]
    A --> G[Generate and check]
  end
  G -->|handover| P
  subgraph Project
    P[Fresh Pi session] --> T[Specification and tickets]
    T --> H[Human approval]
    H --> W[Worker in Git worktree]
    W --> C[Tests and independent review]
    C --> R[Branch or GitHub PR]
  end
```

## Ownership

| Source                 | Responsibility                                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `setup`                | Check Git and Node; local locked npm bootstrap with consent.                                                  |
| `src/survey.ts`        | Numbered choices, contextual explanations, suggested commands from npm scripts.                               |
| `templates/shared.ts`  | Configuration schema, defaults, skill and CLI discovery shared by builder and runtime.                        |
| `src/setup.ts`         | Plan, conflict checks, tool installation, Git initialization, GitHub provisioning, writing, handover.         |
| `src/generate.ts`      | Map a validated configuration to files. Bundle TypeScript with its dependencies into a standalone Node CLI.   |
| `templates/runtime.ts` | Instance commands and worker state transitions. No calls back to the builder.                                 |
| `templates/cockpit.ts` | Idempotent Herdr project workspace, per-agent tabs, `./factory status` and best-effort live status reporting. |
| `templates/guide.md`   | Copied into each project as `.factory/README.md`.                                                             |

`factory` is the project entry point. `.factory/setup.yaml` is the only settings file. Role instructions live in `.factory/agents/`. The project owns all these files. Changing a role prompt does not require rebuilding. To change the state machine, edit the runtime template, test and generate into a separate checkout for comparison. Add new settings at the schema, defaults, survey, consumer and tests together.

The manifest records version, builder revision (or development), the default skill download revision and hashes of managed files. A hash is a comparison aid, not a backup or proof of authenticity. A replay reuses existing files. Reconfiguration may replace configuration and unmodified managed files but never prunes obsolete files. Review your Git diff. Custom instructions in existing AGENTS.md are not overwritten. Check tracker and role documentation manually when an existing file is kept. No three-way update engine yet.

## Execution and trust

1. Interactive Pi uses a new session with a role instruction. The skill profile supplies methodology; it is not a deterministic program. The operator owns specification and ticket approval. A local `ready-for-agent` status or GitHub label is authorization, not merely priority.
2. Before any job starts, `templates/branches.ts` and `templates/branch-policy.ts` enforce branch sanity: expected `git.base_branch`, clean working tree, matching repository manifest, no active Git operation or worker lock, up-to-date base (fast-forward only when safe and `.factory/` is unchanged) and no duplicate ticket branch or open PR. The approval label never overrides the [Definition of Ready](../templates/definition-of-ready.md). A structural check enforces stable requirement and criterion IDs, declared dependencies and checked fields. A fresh planner without tools assesses the content. Rejection returns the ticket to `needs-info` before a branch exists. An unavailable or malformed planner verdict stops execution. See [example ticket](../templates/ticket.md). A lock under Git's common directory serializes workers in this clone. Use one machine per queue; there is no distributed lock. A batch snapshots up to 100 open labeled GitHub issues or all matching local files. Prerequisites must be closed or marked done. A watch repeats every minute and stops on errors. Start on the intended base branch with a clean tracked tree. Do not edit the queue while it runs.
3. The worker creates a branch and sibling worktree at HEAD. Every run writes an atomic versioned checkpoint after each safe transition. `./factory resume <run-id>` explicitly continues a local Markdown-ticket run only when its ticket, configuration, policy, base, branch and complete worktree hashes match. Resume revalidates checks before reviews and never merges or fabricates approvals. Published runs are idempotent. `./factory import <ticket-id> <source-worktree>` creates a distinct new run from a preserved local recovery worktree, records source provenance and repeats every gate instead of inheriting approvals. GitHub resume/import and parallel workers are not enabled. Separate noninteractive Pi processes run without extension discovery or MCP. Only the developer gets `edit` and `write` in addition to the read tools; there is no shell tool. A `mistral-vibe/` selection explicitly loads only the user-installed `pi-mistral-vibe` provider extension. This trusted package runs with the operator's permissions. Bubblewrap mounts the host read-only and the ticket worktree writable, remounting existing dot paths, `factory`, `AGENTS.md`, `node_modules`, and key files read-only. The developer retains network and host read access. Its temporary Pi directory mounts existing auth and model files read-only; refresh credentials outside the worker. Linked or special files in editable trees block execution. The coordinator stages validated Git changes, never assistant text. New protected paths, deletions, binary files and large changes block the job. Fixes start from the last staged attempt and must pass fresh checks. Reviewers see the ticket and staged diff, not previous conversations. Both tester and reviewer must explicitly approve. Test failures and review rejections have independent retry budgets.
4. Test commands execute in a Linux bubblewrap namespace with no network, an empty environment plus PATH and HOME, read-only worktree and system binaries, optional read-only project node_modules, and temporary storage. Prepare dependencies yourself. Tests needing services, write access to the source directory, non-system tooling or unsupported namespaces can fail. The timeout covers model and check calls using the remaining ticket budget, not every Git or GitHub call. No cost meter or token cap.
5. `templates/evidence.ts` maps each AC to a unique named passing result from the actual runner and a tracked source path. Only the final approved attempt counts. The worker rechecks the base commit, branch tip, remote identity and ticket before publishing, and refuses to push directly to the base branch. After manual merge, `./factory cleanup --dry-run` previews and `./factory cleanup` removes only verified, unchanged merged `factory/issue-*` branches and clean completed worktrees, synchronizes ticket status and always preserves reports and failed worktrees. The PR links the exact commit, test sources and versioned test command, not raw logs. Local reports retain the ticket snapshot, readiness verdict, command, stdout digest, duration, tree, commit and PR URL. This is a record of the worker run, not independent CI attestation; a malicious runner can fabricate output. A successful job commits to the ticket branch. A local run leaves it for human review; GitHub also receives a branch and PR. Nothing merges automatically. A failure keeps the worktree and marks the ticket blocked when possible. A crash or remote outage may require manual state repair. Check `.factory/reports/`, `git worktree list` and the ticket before resuming. Reports may contain sensitive diagnostics; they are ignored by Git, not encrypted.

**Not a general security boundary.** Interactive Pi, model read tools, the host Git client and hooks, installed skills, and remote CI are not confined by the test sandbox. Never expose secrets to these processes. Hosted CI executes committed project code under the workflow's permissions. Review all generated changes. Use protected branches, limited credentials and separate disposable environments for higher-risk work. This prototype neither enforces GitHub branch protection nor supports arbitrary untrusted repositories.

## Decisions

[Generator](adr/0001-generator.md) · [Independence](adr/0002-independence.md) · [Versions](adr/0003-versioning.md) · [Safe updates](adr/0004-updates.md)

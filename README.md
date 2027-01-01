# Dark Factory Builder

Prepare an independent software project with Pi, Herdr and Matt Pocock's skills. The builder asks questions, explains the choices and shows a plan **before changing the target**. It does not design your application, merge code or run a background service. This is a local-first alpha, not an unattended production service.

## First try: a private folder on your computer

You need Linux, Git and [Node.js 24 LTS or newer](https://nodejs.org/) with npm. Open a terminal and enter one line at a time. If you already have this checkout, start with `./setup` in its folder.

```sh
git clone https://github.com/Apokalyptus/dark-factory.git
cd dark-factory
./setup
```

On the first run, allow npm to download the builder's pinned dependencies. These are local to the checkout. The next confirmation is separate: it controls changes to your project. You can try `./setup --dry-run` first. The preview may read tools and remote metadata but will not create the target.

| Question | Suggested first answer | What happens |
| --- | --- | --- |
| Setup mode | `quick` | You can change your mind later. |
| Folder | `../my-first-project` | A new folder **beside** this checkout. `..` means “one folder up”. For existing projects use the folder containing `.git`. |
| Storage | `local` | Your files stay off GitHub. Git remembers snapshots locally. This is not a backup. |
| Start | `interactive` | Talk through an idea before creating jobs. |
| Language | `Deutsch` | The project assistant will reply in German. The survey is English. |
| Missing skills | `local` | Install missing instruction guides in this project. Already installed guides are reused. |
| Model | Keep Pi settings if available | An AI model interprets your requirements. Its provider can bill you and receive project content. No model is called by setup checks. |
| Test | Leave blank for a new app | You can discuss the idea immediately. No worker starts until you choose a real check. |
| Apply | Read the summary first, then `yes` | Writes the listed files and initializes Git if needed. No automatic commit or push. |

**What happens after the survey?** A preview (`--dry-run`) shows a command to restart without preview mode. After installation, choose `analyse` if you have an idea, `plan` if you have an approved written specification, or `guide` for a worked example without AI charges. `cockpit` opens a Herdr terminal workspace; it does not start a job. `work` appears only after basic worker prerequisites are met. Choose `exit` to leave with commands for resuming later. Your terminal stays in the builder folder, so copy the printed `cd` line first.

**If you see “not ready”**, the files are still there. Go to the project and run `pi`. Use `/login` to sign in with your provider, then `/model` to select an available model. Exit Pi. The builder never needs your password or API key. Start a fresh conversation:

```sh
cd ../my-first-project
./factory doctor
./factory analyse
```

Try: *“I need a temperature converter. I have never built software before. Ask me one question at a time and show an example of a good answer.”* Ask for a written specification. If it looks right, save it and run `./factory plan`. Run `./factory guide` to learn how to approve a ticket and inspect the result. See the [complete walkthrough](templates/guide.md) before approving work.

## From requirement to pull request

Use the [example ticket](templates/ticket.md) and customize the [Definition of Ready](templates/definition-of-ready.md) in the generated `.factory/` folder. Human approval alone does not start implementation: the worker checks the required fields, dependencies and content. Incomplete tickets return to `needs-info` with an explanation.

Each acceptance criterion needs its own named, passing test. The worker refuses to publish a change based only on an exit code. The PR links the requirement, exact tested commit and test files. See [supported test output and examples](templates/guide.md#what-counts-as-evidence) before choosing a test command.

## Existing project or team

Start with a clean backup or branch. Choose **Advanced** to set roles, test and lint commands, retries, release conventions and optional GitHub workflows. GitHub requires [GitHub CLI](https://cli.github.com/) and `gh auth login`. For example:

```sh
./setup --target ../invoice-service --dry-run
./setup --target ../invoice-service
./setup --reconfigure ../invoice-service
```

When asked about GitHub, `private` and `public` create a repository in the signed-in account if no GitHub origin exists. **Public is visible to anyone.** An existing origin is reused without changing its visibility. Setup does not publish your files. Review generated workflows before pushing. The worker does push its branch and open a PR when GitHub is configured, even with local tickets.

For a second, independent project, replay answers from the first. Review the file, particularly commands and GitHub settings. `--yes` authorizes changes including external repository creation and configured skill installation. It never silently installs system tools.

```sh
./setup --config ../invoice-service/.factory/setup.yaml --target ../trial --dry-run
# Only after inspecting the plan:
./setup --config ../invoice-service/.factory/setup.yaml --target ../trial --yes
```

## Boundaries and troubleshooting

- Use **trusted projects only**. Interactive Pi has its normal permissions. A worktree protects your current checkout from ordinary edits; it is not a sandbox. Never use production credentials or approve untrusted issues. Read [runtime limits](docs/architecture.md#execution-and-trust) before using agents.
- Pi or Herdr missing? The survey offers separate installs. To install manually use `npm install -g @earendil-works/pi-coding-agent` and [Herdr's installation guide](https://github.com/herdrdev/herdr). Reopen the terminal so it finds new tools. `bwrap` is required for developer edits and tests, not for planning. Pi edits the ticket worktree directly; the coordinator validates and stages changes. Developer writes are restricted, but host reads and provider network access remain available.
- `Conflict`: no blind replacement. Inspect the path, compare changes in Git, and use `--reconfigure` for an existing instance. Custom files and obsolete workflows need manual review. External changes are not rolled back after an error.
- `doctor` checks local credential readiness, not provider billing, live inference, branch protection or write permissions. Exit code 2 from setup means files were prepared but a handover check failed. Exit 1 signals an error; read the message before retrying.
- `./factory cockpit` opens or reuses a dedicated Herdr workspace (`factory: <project>`) with `overview` plus one tab per agent role (`analyst`, `planner`, `developer`, `tester`, `reviewer`). Worker and interactive runs report live `idle`, `working` and `blocked` states to those panes and append to `.factory/reports/live.log`. Run `./factory status` to inspect states from any terminal. Herdr is not a scheduler; workers still run without Herdr.

## Builder development

`npm ci --ignore-scripts`, `npm run check`, `npm test`. Tests use simulated Pi responses; isolated worker tests require working Linux user namespaces and bubblewrap. No provider or GitHub credentials are required. See [architecture](docs/architecture.md), [configuration](docs/configuration.md), [acceptance plan](docs/acceptance.md), [glossary](GLOSSARY.md) and [changelog](CHANGELOG.md).

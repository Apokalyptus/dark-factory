import { buildSync } from "esbuild";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { type Config, roles } from "../templates/shared.ts";
export const version = JSON.parse(readFileSync("package.json", "utf8")).version;
export const revision = "558baad362af1352fb24c7998d758ba15ed8d581";
const rolesText = {
  analyst:
    "Use grilling and domain-modeling to clarify the idea, then to-spec. Assign a stable requirement ID (e.g. REQ-42) to each need. Wait for human approval before handing off to planning.",
  planner: `Use to-tickets and triage. Read .factory/definition-of-ready.md and .factory/ticket-example.md.
Write for a human reviewer. Use a short outcome-focused title and follow the example's Markdown sections. On GitHub put the title in the issue title, not a second time in its body.
Start with the user's need and scope. Give each observable outcome a stable AC number. Show concrete inputs and expected results in a compact examples table. Keep Verification short: refer to the examples instead of repeating them. Format commands and literal values as inline code.
Use blank lines between fields. Keep each field on one line with its plain, unformatted label at the start. Preserve the approved Requirement ID, link the specification under References and include all active fields. Leave new tickets in needs-triage until explicitly approved.`,
  developer:
    "Use implement and tdd. Write a failing test, implement the smallest fix, then refactor. Do not mask failures.",
  tester:
    "Use diagnosing-bugs. Inspect the changes and test coverage against the acceptance criteria. Identify untested behavior.",
  reviewer:
    "Use code-review. Independently check both project standards and the ticket. Reject incorrect, unsafe or out-of-scope changes.",
};
export function generate(root: string, c: Config) {
  const files: Record<string, string> = {
    factory: `#!/bin/sh\nset -eu\ncd "$(dirname "$0")"\nexec node .factory/runtime.cjs "$@"\n`,
    ".factory/setup.yaml": stringify(c),
    ".factory/runtime.cjs": buildSync({
      entryPoints: ["templates/runtime.ts"],
      bundle: true,
      platform: "node",
      target: "node24",
      write: false,
      legalComments: "inline",
    }).outputFiles[0].text,
    ".factory/definition-of-ready.md": readFileSync(
      "templates/definition-of-ready.md",
      "utf8",
    ),
    ".factory/ticket-example.md": readFileSync("templates/ticket.md", "utf8"),
    ".factory/README.md": readFileSync("templates/guide.md", "utf8"),
    "AGENTS.md":
      "# Project assistants\n\nRead .factory/setup.yaml for roles, release policy and commands. Before planning or working on tickets read .factory/definition-of-ready.md, .factory/ticket-example.md, docs/agents/issue-tracker.md and docs/agents/triage-labels.md. For domain decisions read docs/agents/domain.md. Never merge, deploy or publish secrets.\n",
    "docs/agents/domain.md":
      "Record business terms in GLOSSARY.md and important decisions under docs/adr/. Keep implementation out of the glossary.\n",
    "docs/agents/issue-tracker.md":
      c.tracker === "github"
        ? "Use GitHub Issues via gh. Use labels from triage-labels.md. List prerequisites as `Depends-on: 12, 14` in the description.\n"
        : "Use .scratch/<numeric-id>.md. First line: `Status: needs-triage`. Use the fields in .factory/ticket-example.md, including `Depends-on: none` or a list of IDs. See .factory/README.md.\n",
    "docs/agents/triage-labels.md":
      "Use needs-triage, needs-info, ready-for-human, ready-for-agent or wontfix. Only a human approves ready-for-agent. Worker states: in-progress, blocked, in-review. Mark done after manual merge.\n",
    ".factory/.gitignore": "reports/\nrun.lock\ncockpit.json\n",
  };
  for (const r of roles) files[`.factory/agents/${r}.md`] = rolesText[r] + "\n";
  if (c.tracker === "markdown")
    files[".scratch/example.md"] =
      "Status: needs-triage\n\n" + files[".factory/ticket-example.md"];
  else
    files[".github/ISSUE_TEMPLATE/factory.md"] = readFileSync(
      "templates/github-issue.md",
      "utf8",
    );
  if (c.repository !== "local") {
    const workflows = ".github/workflows/";
    const workflow = (
      name: string,
      on: object,
      steps: object[],
      permissions: object = { contents: "read" },
    ) =>
      stringify({
        name,
        on,
        permissions,
        jobs: {
          check: {
            "runs-on": "ubuntu-latest",
            steps: [
              {
                uses: "actions/checkout@v4",
                with: { "persist-credentials": false },
              },
              ...steps,
            ],
          },
        },
      });
    const checks = [
      ...(c.gates.tests === "active" ? [c.test] : []),
      ...(c.gates.lint === "active" ? [c.lint] : []),
    ];
    if (checks.length && existsSync(join(root, "package-lock.json")))
      files[workflows + "factory-checks.yml"] = workflow(
        "Factory checks",
        { pull_request: {} },
        [
          { uses: "actions/setup-node@v4", with: { "node-version": 24 } },
          { run: "npm ci" },
          ...checks.map((run) => ({ run })),
        ],
      );
    if (c.gates.dependabot === "active")
      files[".github/dependabot.yml"] = stringify({
        version: 2,
        updates: [
          {
            "package-ecosystem": "npm",
            directory: "/",
            schedule: { interval: "weekly" },
          },
        ],
      });
    if (c.gates.codeql === "active")
      files[workflows + "factory-codeql.yml"] = workflow(
        "CodeQL",
        { pull_request: {}, push: { branches: ["main"] } },
        [
          {
            uses: "github/codeql-action/init@v4",
            with: { languages: "javascript-typescript" },
          },
          { uses: "github/codeql-action/analyze@v4" },
        ],
        { contents: "read", "security-events": "write" },
      );
    if (c.autoRelease)
      files[workflows + "factory-release.yml"] = workflow(
        "Release",
        { push: { tags: ["v*"] } },
        [
          {
            run: 'gh release create "$GITHUB_REF_NAME" --verify-tag --generate-notes',
            env: { GH_TOKEN: "${{ github.token }}" },
          },
        ],
        { contents: "write" },
      );
  }
  return files;
}

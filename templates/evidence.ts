import { createHash } from "node:crypto";
import { stripVTControlCharacters } from "node:util";

export type Job = { id: string; body: string; path?: string };
export const digest = (text: string) =>
  createHash("sha256").update(text).digest("hex");

// The ticket is the smallest approved requirement. Numbered criteria subdivide it.
export function criteria(job: Job) {
  const lines = job.body
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-*] (?:\[[ xX]\] )?/, ""));
  const items = lines.filter((line) => /^AC-\d/i.test(line));
  if (!items.length)
    throw Error(
      "Missing acceptance criteria. Add AC-1: followed by the expected behavior.",
    );
  const ids = new Set<string>();
  return items.map((line) => {
    const match = /^AC-([1-9]\d*):\s*(.+)$/i.exec(line);
    if (!match || ids.has(match[1]))
      throw Error(
        "Use unique criteria like AC-1: expected behavior, one per line.",
      );
    ids.add(match[1]);
    return {
      id: `AC-${match[1]}`,
      description: match[2],
      test: `DF_${job.id}_AC_${match[1]}`,
    };
  });
}

// Only explicit pass records count. Never infer coverage from a process exit,
// an assertion in the agent response, a suite total, or a skipped test.
export function verifyTests(
  required: ReturnType<typeof criteria>,
  stdout: string,
  source: (marker: string) => string,
) {
  const lines = stripVTControlCharacters(stdout)
    .split(/\r?\n/)
    .map((l) => l.trim());
  return required.map((item) => {
    const name = item.test;
    const pass = new RegExp(
      `^(?:(?:ok \\d+ - |✔ )${name}(?:\\s|$)|\\S+::test_${name} PASSED(?:\\s|$))`,
    );
    const records = lines.filter(
      (line) => pass.test(line) && !/#\s*(?:skip|todo)\b/i.test(line),
    );
    if (records.length !== 1)
      throw Error(
        `Expected exactly one passing test named ${name} for ${item.id}. Use a verbose reporter; skipped, missing or duplicate results are not evidence.`,
      );
    const file = source(name);
    if (!file || file.includes("\0"))
      throw Error(`Expected one tracked test source containing ${name}.`);
    return { ...item, file, status: "passed" as const };
  });
}
export function requirement(job: Job) {
  const match =
    /^Requirement:[ \t]*([A-Za-z0-9][A-Za-z0-9._-]{0,62})[ \t]*\r?$/im.exec(
      job.body,
    );
  if (!match)
    throw Error("Add a stable Requirement: ID, e.g. Requirement: REQ-42.");
  return match[1];
}
export type Evidence = {
  tree: string;
  command: string;
  at: string;
  durationMs: number;
  outputHash: string;
  cases: ReturnType<typeof verifyTests>;
};

// Publish only controlled identifiers and links. Ticket text, arbitrary shell
// commands and test logs may contain private data and stay out of the PR.
export function traceMarkdown(
  job: Job,
  commit: string,
  evidence: Evidence,
  repo?: string,
) {
  const link = (path: string) => {
    const encoded = path
      .split("/")
      .map((p) =>
        encodeURIComponent(p).replaceAll("(", "%28").replaceAll(")", "%29"),
      )
      .join("/");
    return repo
      ? `[${encoded}](https://github.com/${repo}/blob/${commit}/${encoded})`
      : `\`${encoded}\``;
  };
  const change = repo
    ? `[${commit}](https://github.com/${repo}/commit/${commit})`
    : `\`${commit}\``;
  return `## Requirement → implementation → test evidence

${job.path ? `Local requirement: \`${job.path}\`` : `Closes #${job.id}`}

Requirement: \`${requirement(job)}\` · Approved ticket SHA-256: \`${digest(job.body)}\`

Tested implementation: ${change}

| Criterion | Executed test | Test source | Result |
| --- | --- | --- | --- |
${evidence.cases.map((item) => `| ${item.id} | \`${item.test}\` | ${link(item.file)} | PASS |`).join("\n")}

Worker run: ${evidence.at} · ${evidence.durationMs} ms · exit code 0. Tester and reviewer approved this version.

Reproduce: check out the commit above and run the \`test\` command in ${link(".factory/setup.yaml")}. These results apply only to that commit, not later changes.

Test stdout SHA-256: \`${evidence.outputHash}\``;
}

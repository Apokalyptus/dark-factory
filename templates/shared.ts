import { z } from "zod";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
export const roles = [
  "analyst",
  "planner",
  "developer",
  "tester",
  "reviewer",
] as const;
export type Role = (typeof roles)[number];
export const profile = [
  "setup-matt-pocock-skills",
  "grilling",
  "domain-modeling",
  "to-spec",
  "to-tickets",
  "triage",
  "codebase-design",
  "implement",
  "tdd",
  "diagnosing-bugs",
  "code-review",
  "writing-for-agents",
  "handoff",
  "improve-codebase-architecture",
];
const gate = z.enum(["active", "pending", "disabled"]);
export const thinkingLevels = [
  "default",
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
export const thinking = z.enum(thinkingLevels);
export const model = z
  .string()
  .regex(
    /^(default|[\w.-]+\/[\w.:/-]+)$/,
    "Use default or a full provider/model name, not a menu number.",
  );
const gitSettings = z.strictObject({
  base_branch: z
    .string()
    .regex(/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/)
    .refine(
      (name) => !name.startsWith("factory/") && name !== "HEAD",
      "Use a base outside the factory/ namespace.",
    ),
  fast_forward: z.boolean().default(true),
  delete_merged_branches: z.boolean().default(true),
  remove_completed_worktrees: z.boolean().default(true),
  sync_ticket_status: z.boolean().default(true),
});
export const schema = z
  .strictObject({
    schema: z.literal(1),
    git: gitSettings.prefault({ base_branch: "main" }),
    repository: z.enum(["local", "private", "public", "existing"]),
    tracker: z.enum(["markdown", "github"]),
    intake: z.enum(["interactive", "tickets"]),
    language: z.string().regex(/^[\p{L} -]{1,50}$/u),
    skills: z.array(z.string().regex(/^[a-z0-9][a-z0-9-]*$/)).max(60),
    install: z.enum(["local", "global", "skip"]),
    models: z.record(z.enum(roles), model),
    thinking: z.partialRecord(z.enum(roles), thinking).default({}),
    autonomy: z.enum(["supervised", "assisted"]),
    test: z.string().trim().max(500),
    lint: z.string().trim().max(500),
    gates: z.strictObject({
      tests: gate,
      lint: gate,
      codeql: gate,
      dependabot: gate,
      approvals: gate,
    }),
    release: z.enum(["semver", "existing", "later", "calendar"]),
    conventions: z.boolean(),
    changelog: z.boolean(),
    tags: z.boolean(),
    autoRelease: z.boolean(),
    retries: z.int().min(0).max(5),
    reviews: z.int().min(0).max(5),
    minutes: z.int().min(1).max(240),
  })
  .refine(
    (c) => c.repository !== "local" || c.tracker === "markdown",
    "Local repositories use Markdown tickets.",
  )
  .refine(
    (c) =>
      (c.gates.tests !== "active" || !!c.test) &&
      (c.gates.lint !== "active" || !!c.lint),
    "Active checks need a command.",
  );
export type Config = z.infer<typeof schema>;
export const defaults: Config = {
  schema: 1,
  git: gitSettings.parse({ base_branch: "main" }),
  repository: "local",
  tracker: "markdown",
  intake: "interactive",
  language: "English",
  skills: profile,
  install: "local",
  models: {
    analyst: "default",
    planner: "default",
    developer: "default",
    tester: "default",
    reviewer: "default",
  },
  thinking: {},
  autonomy: "supervised",
  test: "",
  lint: "",
  gates: {
    tests: "pending",
    lint: "disabled",
    codeql: "disabled",
    dependabot: "disabled",
    approvals: "disabled",
  },
  release: "semver",
  conventions: true,
  changelog: true,
  tags: true,
  autoRelease: false,
  retries: 2,
  reviews: 2,
  minutes: 45,
};
export function probe(cwd: string, cmd: string, ...args: string[]) {
  return spawnSync(cmd, args, {
    cwd,
    encoding: "utf8",
    timeout: 15000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}
export function output(cwd: string, cmd: string, ...args: string[]) {
  const p = probe(cwd, cmd, ...args);
  return p.status === 0 ? p.stdout.trim() : "";
}
export function run(cwd: string, cmd: string, ...args: string[]) {
  const p = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (p.status !== 0)
    throw Error(
      `${cmd} ${args[0] ?? ""} failed. Check the message above before retrying.`,
    );
}
export const agentHome =
  process.env.PI_CODING_AGENT_DIR || join(homedir(), ".pi/agent");
export function skill(root: string, name: string) {
  return [
    join(root, ".pi/skills"),
    join(root, ".agents/skills"),
    join(agentHome, "skills"),
    join(homedir(), ".agents/skills"),
  ]
    .map((d) => join(d, name, "SKILL.md"))
    .find(existsSync);
}
export function currentModel() {
  try {
    const s = JSON.parse(
      readFileSync(join(agentHome, "settings.json"), "utf8"),
    );
    if (s.defaultProvider && s.defaultModel)
      return `${s.defaultProvider}/${s.defaultModel}`;
  } catch {}
  return "";
}
export function github(root: string) {
  const url = output(root, "git", "remote", "get-url", "origin");
  return url.match(
    /^(?:https:\/\/github\.com\/|git@github\.com:)([\w.-]+\/[\w.-]+?)(?:\.git)?$/,
  )?.[1];
}

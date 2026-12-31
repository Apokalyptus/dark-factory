import { createInterface } from "node:readline";
import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import {
  defaults,
  roles,
  currentModel,
  output,
  probe,
  github,
  skill,
  schema,
  type Config,
} from "../templates/shared.ts";
export function questions() {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: !!process.stdin.isTTY,
  });
  const lines = rl[Symbol.asyncIterator]();
  async function ask(label: string, value = "") {
    process.stdout.write(`${label}${value ? ` [${value}]` : ""}: `);
    const line = await lines.next();
    if (line.done) throw Error("Input closed. No more actions will be taken.");
    return line.value.trim() || value;
  }
  async function choose<T extends string>(
    label: string,
    options: readonly T[],
    value: T,
  ) {
    while (true) {
      console.log("\n" + label);
      options.forEach((v, i) =>
        console.log(`  ${i + 1}. ${v}${v === value ? " (Enter)" : ""}`),
      );
      const raw = await ask("Number or name", value);
      const v = options[Number(raw) - 1] ?? raw;
      if (options.includes(v as T)) return v as T;
      console.log("Please enter one of the numbers above.");
    }
  }
  async function yes(label: string, value = false) {
    while (true) {
      const s = (await ask(label, value ? "yes" : "no")).toLowerCase();
      if (["yes", "y", "ja", "j"].includes(s)) return true;
      if (["no", "n", "nein"].includes(s)) return false;
      console.log("Type yes or no.");
    }
  }
  return { ask, choose, yes, close: () => rl.close() };
}
export type UI = ReturnType<typeof questions>;
export function pathOf(s: string) {
  return resolve(s.replace(/^~(?=\/|$)/, homedir()));
}
export async function survey(ui: UI, target?: string, previous?: Config) {
  const { ask, yes, choose } = ui;
  console.log(
    `\nDark Factory • Press Enter to accept a suggestion. Ctrl+C stops setup.\nWe prepare a folder, not an application. Nothing is published during the questions.\nNever paste passwords or access keys here.`,
  );
  const advanced =
    (await choose(
      "Quick uses safe defaults. Advanced also lets you tune each agent, checks and releases.",
      ["quick", "advanced"] as const,
      "quick",
    )) === "advanced";
  console.log(
    "\n1 / 5   Project folder\nUse a new folder for a first try or the root of an existing project. Paths are relative to " +
      process.cwd(),
  );
  const root =
    target ||
    pathOf(await ask("Example: ../invoice-service", "../my-first-project"));
  console.log(
    `Project: ${root} • ${existsSync(root) ? "existing folder — existing custom files will be kept" : "new folder — created only after you confirm"}`,
  );
  const c = structuredClone(previous ?? defaults);
  const remote = github(root);
  const pkg = join(root, "package.json");
  let npm = false;
  if (existsSync(pkg)) {
    const scripts = JSON.parse(readFileSync(pkg, "utf8")).scripts ?? {};
    npm = existsSync(join(root, "package-lock.json"));
    if (!previous) {
      for (const k of ["test", "lint"] as const)
        if (scripts[k] && !scripts[k].includes("no test specified"))
          c[k] = `npm run ${k}`;
      c.release = "existing";
    }
  }
  console.log(
    "\n2 / 5   Where to keep your work\nLocal keeps Git history on this computer. Git records snapshots so changes can be undone.\nPrivate creates a GitHub repository for invited people. Public makes published code visible to everyone.\nExisting uses the GitHub project already linked as origin. Setup never uploads your files.",
  );
  c.repository = await choose(
    `Storage${remote ? ` (found ${remote})` : ""}`,
    ["local", "private", "public", "existing"] as const,
    previous?.repository ?? (remote ? "existing" : "local"),
  );
  c.tracker =
    c.repository === "local"
      ? "markdown"
      : await choose(
          "A ticket is one small job. Markdown stores jobs as text files; GitHub Issues shares them with your team.",
          ["markdown", "github"] as const,
          previous?.tracker ?? "github",
        );
  c.intake = await choose(
    "Start with a conversation (e.g. “I need to track invoices”) or use tickets you have already written?",
    ["interactive", "tickets"] as const,
    c.intake,
  );
  c.language = await ask(
    "Language for your project assistant, e.g. Deutsch or English",
    c.language,
  );
  console.log(
    "\n3 / 5   Tools and assistants\nPi talks to an AI provider. Requests can cost money and send project data to that provider.\nHerdr opens a terminal workspace. A skill is a guide that teaches Pi a task, like reviewing code.",
  );
  for (const tool of [
    "git",
    "pi",
    "herdr",
    ...(c.repository === "local" ? [] : ["gh"]),
  ])
    console.log(
      `  ${tool}: ${output(process.cwd(), tool, "--version").split("\n")[0] || "missing"}`,
    );
  if (advanced)
    c.skills = (
      await ask(
        "Matt Pocock profile. Edit the comma-separated list or enter - for none",
        c.skills.join(","),
      )
    )
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s && s !== "-");
  const missing = c.skills.filter((s) => !skill(root, s));
  console.log(
    "Missing guides: " +
      (missing.join(", ") || "none — installed guides will be reused."),
  );
  if (missing.length || advanced)
    c.install = await choose(
      "Local adds missing guides only to this project. Global shares them with every Pi project. Skip leaves installation to you.",
      ["local", "global", "skip"] as const,
      c.install,
    );
  const selected = currentModel();
  const available =
    selected &&
    probe(
      process.cwd(),
      "pi",
      "auth",
      "check",
      "--model",
      selected,
      "--no-refresh",
    ).status === 0;
  console.log(
    "Pi default: " +
      (selected || "not yet selected") +
      (available
        ? " (credentials found)"
        : " — not ready. You can finish setup now and sign in later with pi → /login → /model."),
  );
  if (
    await yes("Choose one model for all roles instead of using saved settings?")
  ) {
    const list = output(process.cwd(), "pi", "--offline", "--list-models")
      .split("\n")
      .slice(1)
      .map((l) => l.trim().split(/\s+/).slice(0, 2).join("/"))
      .filter((v) => v.includes("/"));
    console.log(
      list.map((v, i) => `${i + 1}. ${v}`).join("\n"),
      "\nA model is the AI that answers your requests. Pick one your account can access.",
    );
    while (true) {
      const input = await ask(
        "Enter a number, provider/model, or default",
        "default",
      );
      const m = list[Number(input) - 1] ?? input;
      if (m === "default" || /^[\w.-]+\/[\w.:/-]+$/.test(m)) {
        for (const r of roles) c.models[r] = m;
        break;
      }
      console.log("Use a number from the list or type default.");
    }
  }
  if (advanced) {
    for (const r of roles)
      c.models[r] = await ask(`Model for ${r}`, c.models[r]);
    c.autonomy = await choose(
      "Supervised runs approved tickets up to review. Assisted asks again before each job. Neither merges.",
      ["supervised", "assisted"] as const,
      c.autonomy,
    );
    for (const [key, text] of [
      ["minutes", "Minutes before stopping a job (1–240)"],
      ["retries", "Extra attempts after failed tests (0–5)"],
      ["reviews", "Extra attempts after review feedback (0–5)"],
    ] as const) {
      while (true) {
        const n = Number(await ask(text, String(c[key])));
        if (
          Number.isInteger(n) &&
          n >= (key === "minutes" ? 1 : 0) &&
          n <= (key === "minutes" ? 240 : 5)
        ) {
          c[key] = n;
          break;
        }
        console.log("Please use a whole number in the range shown.");
      }
    }
  }
  console.log(
    "\n4 / 5   Quality checks\nA test checks behavior. A linter spots code mistakes. No application yet? Leave the command empty.\nA pending check waits until the project has a real command. Only accept commands you trust.",
  );
  for (const k of ["test", "lint"] as const) {
    if (advanced || c[k] || k === "test") {
      const v = await ask(
        `${k} command (e.g. ${k === "test" ? "npm test" : "npm run lint"}; - clears it)`,
        c[k],
      );
      c[k] = v === "-" ? "" : v;
    }
    c.gates[k === "test" ? "tests" : "lint"] = c[k]
      ? "active"
      : k === "test"
        ? "pending"
        : "disabled";
  }
  if (c.repository !== "local") {
    console.log(
      "GitHub Actions can run checks on proposed changes. Hosted runs may consume paid minutes.",
    );
    if (!npm)
      console.log(
        "Automatic test workflows need a Node project with package-lock.json. Other stacks: configure CI later.",
      );
    c.gates.dependabot = (await yes(
      "Ask Dependabot to propose weekly package updates?",
      c.gates.dependabot !== "disabled",
    ))
      ? npm
        ? "active"
        : "pending"
      : "disabled";
    c.gates.codeql = (await yes(
      "Request CodeQL security scans? Requires GitHub support and a supported language.",
      c.gates.codeql !== "disabled",
    ))
      ? "pending"
      : "disabled";
    c.gates.approvals = (await yes(
      "Plan a required review by another person? You must enable branch protection on GitHub.",
      c.gates.approvals !== "disabled",
    ))
      ? "pending"
      : "disabled";
  } else {
    c.gates.dependabot = c.gates.approvals = c.gates.codeql = "disabled";
    c.autoRelease = false;
  }
  console.log(
    "\n5 / 5   Release policy\nThis describes how your product will be numbered. It does not publish a release.",
  );
  if (!advanced)
    console.log(
      `Product versioning: ${c.release}. Advanced setup lets you choose a different numbering scheme.`,
    );
  if (advanced) {
    c.release = await choose(
      "SemVer: 1.2.3 = major change, feature, fix. Calendar: e.g. 2026.09. Existing preserves your rules.",
      ["semver", "calendar", "existing", "later"] as const,
      c.release,
    );
    c.conventions = await yes(
      "Prefix commits by purpose, e.g. fix: correct tax?",
      c.conventions,
    );
    c.changelog = await yes(
      "Recommend a human-readable change log?",
      c.changelog,
    );
    c.tags = await yes(
      "Recommend Git tags (named snapshots, e.g. v1.0.0)?",
      c.tags,
    );
    if (c.repository !== "local")
      c.autoRelease = await yes(
        "Create a release workflow triggered by pushing a v* tag?",
        c.autoRelease,
      );
  }
  return { root, c: schema.parse(c) };
}

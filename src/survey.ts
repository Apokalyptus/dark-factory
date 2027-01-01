import { modelReady, vibeCatalog } from "../templates/pi-provider.ts";
import { createInterface } from "node:readline";
import { existsSync, readFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { homedir } from "node:os";
import {
  defaults,
  roles,
  model,
  currentModel,
  output,
  github,
  skill,
  schema,
  thinkingLevels,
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
    descriptions?: Partial<Record<T, string>>,
  ) {
    while (true) {
      console.log("\n" + label);
      options.forEach((v, i) =>
        console.log(
          `  ${i + 1}. ${v}${v === value ? " (Enter)" : ""}${descriptions?.[v] ? ` — ${descriptions[v]}` : ""}`,
        ),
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
      "First time? Choose Quick. You can revisit these choices later without starting a new project.\nAdvanced lets you choose different AI models, limit retries and set release rules.",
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
  if (!previous && c.repository === "existing") {
    const ref = output(
      root,
      "git",
      "symbolic-ref",
      "--short",
      "refs/remotes/origin/HEAD",
    );
    if (ref.startsWith("origin/")) c.git.base_branch = ref.slice(7);
  }
  console.log(
    `The worker starts from ${c.git.base_branch}, not whichever branch is open. If your project uses a different base, set git.base_branch in .factory/setup.yaml before working.`,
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
    "How far along are you? This changes the suggested next step, not where your work is saved.\nInteractive: start from an idea like “I need to track invoices”. Pi asks what should happen and helps you write a specification.\nTickets: you already have small jobs with clear success criteria. Nothing runs until you approve a job and start the worker.",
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
      "Skills give Pi repeatable instructions, for example how to turn a feature into small tickets.\nLocal keeps missing guides with this project (recommended for teams). Global shares them across projects on this computer.\nSkip downloads nothing. You will need to install any missing guides or remove them from the configuration before handover.",
      ["local", "global", "skip"] as const,
      c.install,
    );
  const selected = currentModel();
  const available = modelReady(process.cwd(), selected);
  console.log(
    "Pi default: " +
      (selected || "not yet selected") +
      (available
        ? " (credentials found)"
        : " — not ready. You can finish setup now and sign in later with pi → /login → /model."),
  );
  console.log(
    "Each role is a separate task, not a separate subscription. One model can handle all roles.\nChoose No to keep the current settings. Choose Yes to pick a different model for everyone.",
  );
  const shared = await yes(
    "Choose one model for all roles instead of using saved settings?",
  );
  if (shared || advanced) {
    const list = output(process.cwd(), "pi", "--offline", "--list-models")
      .split("\n")
      .slice(1)
      .map((l) => l.trim().split(/\s+/).slice(0, 2).join("/"))
      .filter((v) => model.safeParse(v).success);
    for (const id of vibeCatalog(process.cwd()))
      if (model.safeParse(id).success && !list.includes(id)) list.push(id);
    const showList = () =>
      console.log(
        list.length
          ? list.map((v, i) => `${i + 1}. ${v}`).join("\n")
          : "Pi did not return a model list. Use default to set up Pi later.",
      );
    showList();
    const hint = `${list.length ? `Enter a list number (1–${list.length}), ` : "Enter "}a full name like provider/model, or default for Pi settings.`;
    console.log(
      "Pick a model your account can access. " +
        hint +
        "\nPress Enter to keep the value in brackets. Type ? to see the list again.",
    );
    async function pickModel(label: string, current: string) {
      while (true) {
        const input = await ask(label, current);
        if (input === "?") {
          showList();
          continue;
        }
        const choice = /^\d+$/.test(input) ? list[Number(input) - 1] : input;
        const parsed = model.safeParse(choice);
        if (parsed.success) return parsed.data;
        console.log("That choice is not valid. " + hint);
      }
    }
    if (shared) {
      const choice = await pickModel("Model for all roles", "default");
      for (const r of roles) c.models[r] = choice;
    }
    if (advanced) {
      console.log(
        "Press Enter for each role unless you have a reason to change it. For example, use a second model for an independent opinion on code.\nAnalyst clarifies your idea. Planner splits it into jobs. Developer writes code.\nTester checks the examples. Reviewer looks for mistakes before you see the result.",
      );
      for (const r of roles)
        c.models[r] = await pickModel(`Model for ${r}`, c.models[r]);
    }
    if (advanced) {
      console.log(
        "Thinking controls reasoning effort. Use default to keep Pi/model behavior. Only choose a level supported by the selected model; unsupported levels can fail or be ignored. For example, high may suit planning/review, while default avoids unexpected cost.",
      );
      for (const r of roles) {
        const current = c.thinking[r] ?? "default";
        while (true) {
          const answer = await ask(
            `Thinking for ${r} (${thinkingLevels.join(", ")})`,
            current,
          );
          if ((thinkingLevels as readonly string[]).includes(answer)) {
            if (answer !== "default")
              c.thinking[r] = answer as (typeof thinkingLevels)[number];
            else delete c.thinking[r];
            break;
          }
          console.log(`Choose one of: ${thinkingLevels.join(", ")}.`);
        }
      }
    }
  }
  if (advanced) {
    c.autonomy = await choose(
      "How much confirmation do you want after approving a ticket?\nSupervised lets a started worker proceed to review. Assisted asks again before each job — useful while learning or watching costs.\nNeither puts changes into your main branch. You decide whether to accept them.",
      ["supervised", "assisted"] as const,
      c.autonomy,
    );
    console.log(
      "Limits prevent repeated attempts from using too much time or money. They are not a spending cap.\nFor example, 2 retries means one initial attempt and up to two more after a failed test.\nReview feedback has a separate limit. Set it to 0 to stop at the first rejection and inspect the work yourself.",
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
    "\n4 / 5   Quality checks\nA test checks behavior, e.g. whether 0 °C becomes 32 °F. The worker runs your test command before asking for review.\nNo application yet? Leave it blank. You can plan now and add the command later, before starting the worker.\nA linter checks code for common mistakes such as unused variables. It is optional.\nChoose a command that prints each passing test name (e.g. node --test --test-reporter=tap or pytest -v). The worker needs this evidence for each ticket.\nOnly use commands you trust. A suggested command comes from the project, not from a successful test run.",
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
      "Dependabot proposes weekly updates to libraries your app uses. You review each proposal; updates are not merged automatically.\nEnable this for an npm project if you can review the extra requests?",
      c.gates.dependabot !== "disabled",
    ))
      ? npm
        ? "active"
        : "pending"
      : "disabled";
    c.gates.codeql = (await yes(
      "CodeQL looks for potential security problems that ordinary tests can miss. This setup generates scans for public JavaScript or TypeScript projects. Other requests stay pending.\nRequest a CodeQL scan?",
      c.gates.codeql !== "disabled",
    ))
      ? "pending"
      : "disabled";
    c.gates.approvals = (await yes(
      "A required human review helps teams catch mistakes before merging. If you work alone, you may have nobody to approve your changes.\nRecord this requirement? You must still turn on branch protection in GitHub.",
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
      "SemVer tells users what changed: starting at 1.2.3, a fix becomes 1.2.4, a compatible feature 1.3.0, a breaking change 2.0.0.\nCalendar tells users when you released, e.g. 2026.09. Choose existing for a project with its own rules, or later if unsure.",
      ["semver", "calendar", "existing", "later"] as const,
      c.release,
    );
    c.conventions = await yes(
      "A commit is a saved change. Labels like “feat: add invoices” or “fix: correct tax” make the history easier to scan.\nUse a purpose prefix on worker commits?",
      c.conventions,
    );
    c.changelog = await yes(
      "A changelog summarizes releases for users, e.g. “Invoices can now be exported as PDF”.\nRecommend keeping one? This records a preference, not an automatic writer.",
      c.changelog,
    );
    c.tags = await yes(
      "A Git tag names the exact code you shipped, so you can find it again when someone reports a bug.\nRecommend tags such as v1.0.0? You still create them yourself.",
      c.tags,
    );
    if (c.repository !== "local")
      c.autoRelease = await yes(
        "Once installed on GitHub, this workflow publishes release notes whenever you push a tag starting with v, such as v1.0.0. It does not deploy your app.\nCreate the workflow? Choose No if you want to review releases manually.",
        c.autoRelease,
      );
  }
  return { root, c: schema.parse(c) };
}

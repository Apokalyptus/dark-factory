import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  lstatSync,
  realpathSync,
  cpSync,
  mkdtempSync,
  rmSync,
  readdirSync,
} from "node:fs";
import { basename, join, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { parse, stringify } from "yaml";
import {
  agentHome,
  github,
  output,
  probe,
  run,
  schema,
  skill,
} from "../templates/shared.ts";
import { questions, survey, pathOf } from "./survey.ts";
import { generate, version, revision } from "./generate.ts";
const ui = questions();
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
function safe(path: string) {
  for (let p = resolve(path); p !== "/"; p = dirname(p))
    if (lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error(`Refusing to write through a symbolic link: ${p}`);
}
function save(path: string, text: string, replace = false) {
  safe(path);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, {
    flag: replace ? "w" : "wx",
    mode: path.endsWith("/factory") ? 0o755 : 0o644,
  });
}
function installSkills(root: string, missing: string[], global: boolean) {
  const temp = mkdtempSync(join(tmpdir(), "dark-skills-"));
  try {
    run(temp, "git", "init", "-q");
    run(
      temp,
      "git",
      "fetch",
      "--depth=1",
      "https://github.com/mattpocock/skills.git",
      revision,
    );
    run(temp, "git", "checkout", "-q", "FETCH_HEAD");
    const dest = global ? join(agentHome, "skills") : join(root, ".pi/skills");
    const folders = readdirSync(join(temp, "skills"));
    for (const name of missing) {
      const from = folders
        .map((d) => join(temp, "skills", d, name))
        .find((p) => existsSync(join(p, "SKILL.md")));
      if (!from)
        throw Error(`Install custom skill ${name} manually, then rerun.`);
      const to = join(dest, name);
      safe(to);
      if (existsSync(to)) throw Error(`Existing incomplete skill: ${to}`);
      cpSync(from, to, { recursive: true, errorOnExist: true, force: false });
      cpSync(join(temp, "LICENSE"), join(to, "UPSTREAM-LICENSE"));
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
async function main() {
  const { values: v } = parseArgs({
    options: {
      target: { type: "string" },
      config: { type: "string" },
      reconfigure: { type: "string" },
      yes: { type: "boolean" },
      "dry-run": { type: "boolean" },
      help: { type: "boolean" },
      version: { type: "boolean" },
    },
  });
  if (v.version) return console.log(version);
  if (v.help)
    return console.log(
      "Run ./setup for a guided survey. Replay: ./setup --config FILE --target PATH [--dry-run | --yes]. Edit: ./setup --reconfigure PATH. --yes approves the entire plan, including external changes.",
    );
  if ((v.config && !v.target) || (v.reconfigure && (v.config || v.target)))
    throw Error(
      "Use --config FILE --target PATH or --reconfigure PATH, not both.",
    );
  if (v.yes && (!v.target || !v.config))
    throw Error(
      "--yes requires --target and --config. Run ./setup for guided mode.",
    );
  const target = v.reconfigure || v.target;
  const path = target && pathOf(target);
  const load = (f: string) => schema.parse(parse(readFileSync(f, "utf8")));
  const { root, c } =
    v.config && path
      ? { root: path, c: load(v.config) }
      : await survey(
          ui,
          path,
          path && v.reconfigure
            ? load(join(path, ".factory/setup.yaml"))
            : undefined,
        );
  if (v.config && !path) throw Error("Use --target with --config.");
  safe(root);
  if (
    root === "/" ||
    root === process.cwd() ||
    root.startsWith(process.cwd() + "/") ||
    process.cwd().startsWith(root + "/")
  )
    throw Error(
      "Choose a separate project folder, e.g. ../my-first-project. For dogfooding use a second checkout.",
    );
  let parent = root;
  while (!existsSync(parent)) parent = dirname(parent);
  const gitRoot = output(parent, "git", "rev-parse", "--show-toplevel");
  if (gitRoot && realpathSync(gitRoot) !== root)
    throw Error(
      "Choose the top folder of the project, not a folder inside another repository.",
    );
  const remote = github(root);
  const online = c.repository !== "local";
  const create = online && c.repository !== "existing" && !remote;
  if (
    online &&
    !remote &&
    (c.repository === "existing" ||
      output(root, "git", "remote", "get-url", "origin"))
  )
    throw Error(
      "Expected GitHub origin. Choose local or connect the correct repository first.",
    );
  if (create && !/^[a-zA-Z0-9_][\w.-]*$/.test(basename(root)))
    throw Error(
      "For GitHub choose a simple folder name such as invoice-service.",
    );
  const tools = ["pi", "herdr", "bwrap", ...(online ? ["gh"] : [])].filter(
    (t) => probe(process.cwd(), t, "--version").status !== 0,
  );
  const missing = c.skills.filter((s) => !skill(root, s));
  if (create && c.repository === "public")
    console.log(
      "PUBLIC: anyone can see the new repository and any files you later push to it.",
    );
  if (online && remote && c.repository !== "existing")
    console.log("Using existing origin; its visibility will NOT change.");
  if (
    online &&
    c.gates.codeql === "pending" &&
    existsSync(join(root, "package.json")) &&
    (create
      ? c.repository === "public"
      : remote &&
        output(
          root,
          "gh",
          "repo",
          "view",
          remote,
          "--json",
          "visibility",
          "--jq",
          ".visibility",
        ) === "PUBLIC")
  )
    c.gates.codeql = "active";
  const files = generate(root, c);
  const manifest = join(root, ".factory/manifest.yaml");
  safe(manifest);
  const old = existsSync(manifest)
    ? parse(readFileSync(manifest, "utf8"))
    : null;
  const hashes: Record<string, string> = { ...old?.files };
  const changes: string[] = [];
  const keep: string[] = [];
  for (const [name, text] of Object.entries(files)) {
    const p = join(root, name);
    safe(p);
    if (existsSync(p)) {
      const current = hash(readFileSync(p, "utf8"));
      if (current === hash(text)) continue;
      if (!(
        v.reconfigure &&
        (name === ".factory/setup.yaml" || hashes[name] === current)
      )) {
        if (
          name === "factory" ||
          name === ".factory/setup.yaml" ||
          name === ".factory/runtime.cjs"
        )
          throw Error(
            `Conflict at ${p}. No overwrite. Use --reconfigure PATH for an existing instance.`,
          );
        keep.push(name);
        continue;
      }
    }
    changes.push(name);
    hashes[name] = hash(text);
  }
  console.log(
    `\nReview before applying • Dark Factory ${version}\nFolder: ${root}\nGit: ${gitRoot ? "reuse" : "initialize main (no commit)"}\nGitHub: ${create ? `CREATE ${c.repository} ${basename(root)}` : online ? `reuse ${remote}` : "no GitHub changes"}\nTools missing: ${tools.join(", ") || "none"}\nSkills (${c.install}): ${missing.join(", ") || "nothing to install"}\nWhere jobs live: ${c.tracker === "markdown" ? "local text files under .scratch/" : "GitHub Issues"}\nStart with: ${c.intake} • Language: ${c.language}\nAI models: ${[...new Set(Object.values(c.models))].join(", ")} • ${c.autonomy} (manual merge)\nTests: ${c.test || "choose later, before your first worker run"} • Lint: ${c.lint || "off"}\nGitHub extras: ${online ? `CodeQL ${c.gates.codeql}, Dependabot ${c.gates.dependabot}, approvals ${c.gates.approvals}, automatic release ${c.autoRelease ? "ON for v* tags" : "off"}` : "off"}\nFiles to create or update:\n${changes.join("\n") || "none"}${changes.length || !old ? "\n.factory/manifest.yaml" : ""}`,
  );
  if (keep.length)
    console.log(
      "Preserve existing files (review manually): " + keep.join(", "),
    );
  if (old)
    console.log(
      "No obsolete files are removed. Check existing workflows before publishing.",
    );
  if (tools.includes("bwrap"))
    console.log(
      "Worker only: install the Linux package bubblewrap before running tickets. Analysis works without it.",
    );
  if (tools.includes("pi"))
    console.log(
      "Optional GLOBAL install: npm install -g @earendil-works/pi-coding-agent",
    );
  if (tools.includes("herdr"))
    console.log(
      "Optional USER install: download and run https://herdr.dev/install.sh",
    );
  if (tools.includes("gh"))
    console.log(
      "Install GitHub CLI from https://cli.github.com then run gh auth login.",
    );
  if (v["dry-run"]) return console.log("Preview only. No project changes.");
  if (!v.yes && !(await ui.yes("Apply this plan? Nothing will be pushed.")))
    return console.log("Cancelled. No project changes.");
  if (online && probe(process.cwd(), "gh", "auth", "status").status !== 0)
    throw Error(
      "Run gh auth login first. Choose GitHub.com and follow the browser instructions.",
    );
  if (
    online &&
    remote &&
    !output(root, "gh", "repo", "view", remote, "--json", "name")
  )
    throw Error("Cannot access GitHub repository. Check gh auth status.");
  if (
    !v.yes &&
    tools.includes("pi") &&
    (await ui.yes("Install Pi globally with npm?"))
  )
    run(
      process.cwd(),
      "npm",
      "install",
      "-g",
      "@earendil-works/pi-coding-agent",
    );
  if (
    !v.yes &&
    tools.includes("herdr") &&
    (await ui.yes("Run the official Herdr installer as your user?"))
  ) {
    const dir = mkdtempSync(join(tmpdir(), "herdr-"));
    try {
      run(
        dir,
        "curl",
        "-fsSL",
        "https://herdr.dev/install.sh",
        "-o",
        "install.sh",
      );
      run(dir, "sh", "install.sh");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  mkdirSync(root, { recursive: true });
  if (!gitRoot) run(root, "git", "init", "-b", "main");
  if (missing.length && c.install !== "skip")
    installSkills(root, missing, c.install === "global");
  if (create)
    run(
      root,
      "gh",
      "repo",
      "create",
      basename(root),
      "--" + c.repository,
      "--source=.",
      "--remote=origin",
    );
  for (const name of changes)
    save(
      join(root, name),
      files[name],
      !!v.reconfigure && existsSync(join(root, name)),
    );
  if (changes.length || !old)
    save(
      manifest,
      stringify({
        schema: 1,
        blueprint_version: version,
        builder_version: version,
        revision:
          output(process.cwd(), "git", "rev-parse", "HEAD") || "development",
        skill_source: revision,
        files: hashes,
      }),
      !!old,
    );
  console.log(
    `\nProject files prepared. No product code created.\nTo return later, run these two commands:\n  cd '${root.replaceAll("'", "'\\''")}'\n  ./factory doctor`,
  );
  const ok =
    spawnSync("./factory", ["doctor"], { cwd: root, stdio: "inherit" })
      .status === 0;
  if (!ok) {
    console.log(
      "Files are saved, but setup is not ready for handover. Fix the items above, then run ./factory doctor and ./factory analyse from the project folder. Use ./factory guide for a worked example.",
    );
    process.exitCode = 2;
    return;
  }
  if (v.yes) return;
  console.log(
    "Analyse = describe an idea. Cockpit = open Herdr. Work = run one approved job. Guide = show an example. Exit = return to your terminal.",
  );
  const action = await ui.choose(
    "Start a fresh session in your project? Analysis and work can use paid AI requests.",
    ["analyse", "cockpit", "work", "guide", "exit"] as const,
    c.intake === "interactive" ? "analyse" : "guide",
  );
  ui.close();
  if (action !== "exit") run(root, "./factory", action);
}
main()
  .catch((e) => {
    console.error("Setup stopped:", e.message);
    process.exitCode = 1;
  })
  .finally(() => ui.close());

import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  readdirSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stringify, parse } from "yaml";
import { defaults } from "../templates/shared.ts";
import {
  developerCommand,
  stageDeveloperChanges,
} from "../templates/developer.ts";
import { generate } from "../src/generate.ts";
import { activeRules, assess, missingDetails } from "../templates/readiness.ts";
import { criteria, verifyTests } from "../templates/evidence.ts";
import { runPiStream, AgentRunError } from "../templates/pi-stream.ts";
import { thinkingArgs } from "../templates/pi-provider.ts";
import { reviewContext } from "../templates/review-context.ts";
const base = resolve(".");
const ticket =
  "Status: ready-for-agent\nRequirement: REQ-TEMP-1\nGoal: Help travelers convert Celsius to Fahrenheit.\nScope: Celsius input only, no UI.\nDepends-on: none\nVerification: Run the converter and compare the number.\nAC-1: Zero Celsius returns 32 Fahrenheit.";

test("advanced role choices resolve list numbers and retry only invalid answers", (t) => {
  const f = fixture(t);
  const answers = [
    "advanced",
    "",
    "",
    "",
    "-",
    "",
    "yes",
    "1",
    "2",
    "",
    "99",
    "wrong",
    "1",
    "default",
    "custom/team/model",
    ...Array(5).fill(""),
    ...Array(10).fill(""),
    "yes",
    "exit",
  ];
  const out = f.cmd(
    base,
    "./setup",
    ["--target", f.root],
    answers.join("\n") + "\n",
  );
  assert.equal(out.match(/Model for developer/g)?.length, 3);
  assert.equal(out.match(/Model for planner/g)?.length, 1);
  assert.doesNotMatch(out, /invalid_format|regex/);
  const config = parse(
    readFileSync(join(f.root, ".factory/setup.yaml"), "utf8"),
  );
  assert.deepEqual(config.models, {
    analyst: "fake/large",
    planner: "fake/small",
    developer: "fake/small",
    tester: "default",
    reviewer: "custom/team/model",
  });
  assert.deepEqual(config.thinking, {});
});
function fixture(t: import("node:test").TestContext) {
  const temp = mkdtempSync(join(tmpdir(), "dark-test-")),
    root = join(temp, "app"),
    config = join(temp, "answers.yaml");
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const c = structuredClone(defaults);
  c.test = "node --test convert.test.cjs";
  c.gates.tests = "active";
  c.skills = [];
  c.retries = 0;
  function save() {
    writeFileSync(config, stringify(c));
  }
  save();
  const env = {
    ...process.env,
    PATH: `${temp}:${process.env.PATH}`,
    HOME: temp,
    PI_CODING_AGENT_DIR: join(temp, "pi-home"),
    GIT_AUTHOR_NAME: "Demo",
    GIT_AUTHOR_EMAIL: "demo@example.org",
    GIT_COMMITTER_NAME: "Demo",
    GIT_COMMITTER_EMAIL: "demo@example.org",
  };
  mkdirSync(env.PI_CODING_AGENT_DIR);
  writeFileSync(
    join(env.PI_CODING_AGENT_DIR, "settings.json"),
    JSON.stringify({ defaultProvider: "fake", defaultModel: "test" }),
  );
  writeFileSync(join(temp, "herdr"), "#!/bin/sh\necho herdr\n", {
    mode: 0o755,
  });
  writeFileSync(
    join(temp, "pi"),
    `#!/bin/sh
case "$1" in
 --version) echo pi;;
 --offline) printf 'provider model context\\nfake small 128K\\nfake large 256K\\n';;
 auth) exit 0;;
 *) case "$*" in
 *'Definition of Ready review only'*) echo '{"ready":true,"reasons":[]}' ;;
 *'--tools read,grep,find,ls,edit,write '*)
   set -e
   case "$*" in *DF_7_AC_1*) id=7;; *) id=1;; esac
   echo 'module.exports = c => c*9/5+32' > convert.cjs
   echo 'require("node:test")("DF_'"$id"'_AC_1",()=>require("node:assert").equal(require("./convert.cjs")(0),32))' > convert.test.cjs
   if [ -f "$HOME/dev-events.jsonl" ]; then cat "$HOME/dev-events.jsonl"; else echo 'Changed "convert.cjs" directly.'; fi ;;
 *) echo APPROVED;;
 esac;;
esac\n`,
    { mode: 0o755 },
  );
  function cmd(
    cwd: string,
    cmd: string,
    args: string[],
    input = "",
    expected = 0,
  ) {
    const p = spawnSync(cmd, args, {
      cwd,
      env,
      input,
      encoding: "utf8",
      timeout: 20000,
    });
    const msg = p.stdout + p.stderr;
    assert.equal(p.status, expected, msg);
    return msg;
  }
  const setup = (extra: string[] = [], status = 0) =>
    cmd(
      base,
      "./setup",
      ["--config", config, "--target", root, ...extra],
      "",
      status,
    );
  const git = (...args: string[]) => cmd(root, "git", args);
  const prepare = () => {
    setup(["--yes"]);
    git("add", ".");
    git("commit", "-m", "initial");
    writeFileSync(join(root, ".scratch/1.md"), ticket);
  };
  return { temp, c, root, config, save, setup, git, cmd, prepare };
}
const isolation =
  spawnSync("bwrap", ["--unshare-all", "--ro-bind", "/", "/", "true"])
    .status === 0;
test(
  "REQ-DIRECT: protect the host and factory while editing existing and new files",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "   set -e",
        `   set -e
   for target in .git .factory/setup.yaml factory AGENTS.md "$HOME/app/factory" "$HOME/outside"; do
     if (echo unsafe >> "$target") 2>/dev/null; then exit 31; fi
   done
   test -f convert.cjs`,
      ),
    );
    writeFileSync(join(f.root, "convert.cjs"), "// replace me");
    f.git("add", "convert.cjs");
    f.git("commit", "-m", "seed");
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory/,
    );
    assert.equal(
      readFileSync(join(f.root, "convert.cjs"), "utf8"),
      "// replace me",
    );
    assert.ok(!existsSync(join(f.temp, "outside")));
  },
);

test(
  "REQ-DIRECT: reviewer feedback edits the prior attempt and repeats both reviews",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8")
        .replace(
          "   set -e",
          `   set -e
   case "$*" in *'Add a comment'*)
     test -f convert.test.cjs
     echo '// reviewed' >> convert.cjs
     echo 'Edited the prior attempt.'; exit 0;; esac`,
        )
        .replace(
          "*) echo APPROVED;;",
          `*)
   case "$*" in *'--tools read,grep,find,ls '*) ;; *) exit 5;; esac
   echo review >> "$HOME/reviews"
   if [ "$(wc -l < "$HOME/reviews")" = 2 ]; then echo 'Add a comment'; else echo APPROVED; fi;;`,
        ),
    );
    f.prepare();
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory/,
    );
    assert.equal(
      readFileSync(join(f.temp, "reviews"), "utf8"),
      "review\n".repeat(4),
    );
    const branch = f
      .git("branch", "--list", "factory/issue-*", "--format=%(refname:short)")
      .trim();
    assert.match(f.git("show", `${branch}:convert.cjs`), /reviewed/);
  },
);

test(
  "REQ-DIRECT: an interrupted Pi turn cannot publish partial edits",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    writeFileSync(
      join(f.temp, "dev-events.jsonl"),
      JSON.stringify({
        type: "message_end",
        message: { role: "assistant", stopReason: "length", content: [] },
      }) + "\n",
    );
    f.prepare();
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"], "", 1),
      /Pi did not finish/,
    );
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /^Status: blocked/,
    );
  },
);

test("REQ-DIRECT: reject links and protected, binary or deleted output before staging", (t) => {
  const f = fixture(t);
  f.prepare();
  const file = join(f.root, "source.js");
  symlinkSync(f.config, file);
  assert.throws(() => developerCommand(f.root), /linked/);
  rmSync(file);
  writeFileSync(file, "source");
  f.git("add", "source.js", ".scratch/1.md");
  f.git("commit", "-m", "seed");
  rmSync(file);
  assert.throws(() => stageDeveloperChanges(f.root), /removed/);
  writeFileSync(file, "bad\0binary");
  assert.throws(() => stageDeveloperChanges(f.root), /binary/);
  writeFileSync(file, "valid");
  writeFileSync(join(f.root, ".secret"), "blocked");
  assert.throws(() => stageDeveloperChanges(f.root), /protected/);
  assert.equal(f.git("diff", "--cached"), "");
});

test(
  "REQ-VIBE: check the authenticated catalog and load only the matching worker provider",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const home = join(f.temp, "pi-home");
    const ext = join(home, "npm/node_modules/pi-mistral-vibe");
    mkdirSync(ext, { recursive: true });
    writeFileSync(join(ext, "package.json"), "{}");
    const id = "mistral-5-flash";
    writeFileSync(
      join(home, "settings.json"),
      JSON.stringify({ defaultProvider: "mistral-vibe", defaultModel: id }),
    );
    f.c.models.developer = `mistral-vibe/${id}`;
    f.c.models.reviewer = "fake/test";
    f.save();
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        'case "$1" in',
        `
if [ "$1" = --mode ]; then
  case " $* " in *' --no-extensions '*) ;; *) exit 5;; esac
  case " $* " in
    *' --model mistral-vibe/'*)
      case " $* " in *" --extension $HOME/pi-home/npm/node_modules/pi-mistral-vibe "*) ;; *) exit 6;; esac
      if [ "$2" = rpc ]; then
        read -r request
        [ "$request" = '{"type":"get_available_models"}' ] || exit 7
        cat "$HOME/catalog"; exit 0
      fi
      case "$*" in *',edit,write '*) ;; *) echo vibe >> "$HOME/providers";; esac;;
    *' --extension '*) exit 8;;
    *) echo native >> "$HOME/providers";;
  esac
fi
case "$1" in`,
      ),
    );
    const catalog = (ids: string[]) =>
      writeFileSync(
        join(f.temp, "catalog"),
        JSON.stringify({
          type: "response",
          command: "get_available_models",
          success: true,
          data: { models: ids.map((id) => ({ provider: "mistral-vibe", id })) },
        }) + "\n",
      );
    catalog([id]);
    f.prepare();
    for (const ids of [["mistral-vibe-cli-latest"], ["other"]]) {
      catalog(ids);
      assert.match(
        f.cmd(f.root, "./factory", ["doctor"], "", 1),
        /Cannot verify mistral-vibe/,
      );
    }
    assert.ok(!existsSync(join(f.temp, "providers")));
    catalog([id]);
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory\/issue-1-/,
    );
    assert.equal(
      readFileSync(join(f.temp, "providers"), "utf8"),
      "vibe\nvibe\nnative\n",
    );
  },
);

test("preview, cancel and guided input never write before approval", (t) => {
  const f = fixture(t);
  const preview = f.setup(["--dry-run"]);
  assert.match(preview, /Preview only/);
  assert.ok(
    preview.includes(`./setup --config '${f.config}' --target '${f.root}'`),
  );
  assert.doesNotMatch(preview, /\.\/factory analyse/);
  assert.match(
    f.cmd(base, "./setup", ["--target", f.root], "\n\n\n\n3\n\n\nn\n"),
    /Cancelled[\s\S]*answers were not saved[\s\S]*\.\/setup --target/,
  );
  assert.ok(!existsSync(f.root));
});
test("handover explains how to start later and does not offer a premature worker run", (t) => {
  const f = fixture(t);
  f.c.test = "";
  f.c.gates.tests = "pending";
  f.save();
  const out = f.cmd(
    base,
    "./setup",
    ["--config", f.config, "--target", f.root],
    "yes\nexit\n",
  );
  assert.match(out, /Try saying:/);
  assert.match(out, /Choose a test command/);
  assert.match(out, /guide — Read a worked example/);
  assert.doesNotMatch(out, /\d+\. work —/);
  assert.ok(out.includes(`cd '${f.root}'\n  ./factory analyse`));
  assert.ok(out.includes(`./setup --reconfigure '${f.root}'`));
});
test("ticket intake explains local approval and gives non-interactive users a next step", (t) => {
  const f = fixture(t);
  f.c.intake = "tickets";
  f.save();
  const out = f.setup(["--yes"]);
  assert.match(out, /\.scratch\/example.md[\s\S]*Status: ready-for-agent/);
  assert.ok(out.includes(`cd '${f.root}'\n  ./factory guide`));
  assert.doesNotMatch(out, /What would you like to do now/);
});
test("greenfield creates a portable CLI, idempotent and without GitHub", (t) => {
  const f = fixture(t);
  f.setup(["--yes"]);
  assert.match(f.cmd(f.root, "./factory", ["doctor"]), /Ready for analysis/);
  assert.equal(existsSync(join(f.root, ".github")), false);
  assert.match(f.setup(["--yes"]), /update:\nnone/);
  assert.match(f.cmd(f.root, "./factory", ["guide"]), /Celsius/);
  assert.equal(
    parse(readFileSync(join(f.root, ".factory/manifest.yaml"), "utf8")).schema,
    1,
  );
});
test("preserve existing project rules and reject symlink destinations", (t) => {
  const f = fixture(t);
  mkdirSync(f.root);
  const file = join(f.root, "AGENTS.md");
  writeFileSync(file, "my rules");
  symlinkSync(f.temp, join(f.root, ".factory"));
  assert.match(f.setup(["--yes"], 1), /symbolic link/);
  rmSync(join(f.root, ".factory"));
  f.setup(["--yes"]);
  assert.equal(readFileSync(file, "utf8"), "my rules");
});
test("invalid configuration and conflicts fail before writing", (t) => {
  const f = fixture(t);
  f.c.tracker = "github";
  f.save();
  assert.match(f.setup(["--yes"], 1), /Markdown/);
  f.c.tracker = "markdown";
  f.save();
  mkdirSync(f.root);
  writeFileSync(join(f.root, "factory"), "user script");
  assert.match(f.setup(["--yes"], 1), /Conflict/);
  assert.ok(!existsSync(join(f.root, ".git")));
});
test("Github checks are generated only with real commands and a lockfile", (t) => {
  const f = fixture(t);
  f.c.repository = "private";
  mkdirSync(f.root);
  const k = ".github/workflows/factory-checks.yml";
  assert.ok(!(k in generate(f.root, f.c)));
  writeFileSync(join(f.root, "package-lock.json"), "{}");
  const y = parse(generate(f.root, f.c)[k]);
  assert.equal(y.jobs.check.steps.at(-1).run, f.c.test);
});
test("reconfigure changes language, preserves user prompts and existing Git history", (t) => {
  const f = fixture(t);
  f.prepare();
  const agent = join(f.root, ".factory/agents/developer.md");
  writeFileSync(agent, "my instructions");
  const head = f.git("rev-parse", "HEAD");
  const msg = f.cmd(
    base,
    "./setup",
    ["--reconfigure", f.root],
    "\n\n\nDeutsch\n\n\ny\nexit\n",
  );
  assert.match(msg, /Project files prepared/);
  assert.equal(readFileSync(agent, "utf8"), "my instructions");
  assert.equal(
    parse(readFileSync(join(f.root, ".factory/setup.yaml"), "utf8")).language,
    "Deutsch",
  );
  assert.equal(f.git("rev-parse", "HEAD"), head);
});
test("credentials missing: explain recovery, avoid starting an agent", (t) => {
  const f = fixture(t);
  rmSync(join(f.temp, "pi-home/settings.json"));
  const out = f.setup(["--yes"], 2);
  assert.match(out, /\/login and \/model/);
  assert.match(out, /not ready for handover/);
  assert.ok(out.includes(`cd '${f.root}'\n  ./factory doctor`));
  assert.match(out, /do not need to repeat the survey/);
  assert.ok(existsSync(join(f.root, "factory")));
});
test("REQ-TICKET-READABILITY AC-1: the local example has readable sections and passes readiness", (t) => {
  const f = fixture(t);
  const files = generate(f.root, f.c);
  const body = files[".scratch/example.md"];
  assert.match(body, /^Status: needs-triage\n/);
  assert.match(body, /## User need\n\nGoal: .*\n\nScope: /);
  assert.match(
    body,
    /## Examples\n\n\| Input or action \| Expected result \| Criterion \|/,
  );
  const job = { id: "42", body };
  assert.deepEqual(
    missingDetails(job, activeRules(files[".factory/definition-of-ready.md"])),
    [],
  );
  assert.deepEqual(
    criteria(job).map((item) => item.id),
    ["AC-1", "AC-2"],
  );
});
test("REQ-TICKET-READABILITY AC-2: a filled GitHub template keeps plain fields and passes readiness", (t) => {
  const f = fixture(t);
  f.c.repository = "private";
  f.c.tracker = "github";
  const files = generate(f.root, f.c);
  const body = files[".github/ISSUE_TEMPLATE/factory.md"];
  assert.match(body, /## Acceptance criteria\n\nAC-1: /);
  assert.match(body, /## How to verify\n\nVerification: /);
  assert.match(files[".factory/agents/planner.md"], /examples table/);
  const rules = activeRules(files[".factory/definition-of-ready.md"]);
  assert.ok(missingDetails({ id: "42", body }, rules).length > 0);
  const filled = body
    .replace(/^(Goal|Scope|AC-1|Verification|Requirement): .*$/gm, (_, field) =>
      ticket.split("\n").find((l) => l.startsWith(field + ":"))!,
    )
    .replace("[Concrete example]", "0")
    .replace("[What the user sees]", "32");
  assert.deepEqual(missingDetails({ id: "42", body: filled }, rules), []);
});
test("readiness requires unique trace IDs and applies enabled project fields only", () => {
  const rules = activeRules(
    readFileSync("templates/definition-of-ready.md", "utf8"),
  );
  assert.equal(rules.length, 3);
  const job = { id: "1", body: ticket };
  assert.deepEqual(missingDetails(job, rules), []);
  assert.ok(
    missingDetails({ ...job, body: ticket + "\nAC-1: duplicate" }, rules)
      .length,
  );
  assert.ok(
    missingDetails(
      { ...job, body: ticket.replace("REQ-TEMP-1", "<id>") },
      rules,
    ).length,
  );
  assert.ok(
    missingDetails(
      { ...job, body: ticket.replace("Depends-on: none", "Depends-on: 1") },
      rules,
    ).length,
  );
  assert.throws(() => assess('{"ready":true,"reasons":["missing scope"]}'));
});
test("ready label cannot bypass a project-specific rule or a negative planner review", (t) => {
  const f = fixture(t);
  f.prepare();
  const policy = join(f.root, ".factory/definition-of-ready.md");
  writeFileSync(
    policy,
    readFileSync(policy, "utf8") +
      "\n- [x] Tenant isolation: Describe data boundaries.\n",
  );
  f.git("add", policy);
  f.git("commit", "-m", "extend policy");
  const path = join(f.root, ".scratch/1.md");
  const first = f.cmd(f.root, "./factory", ["work"]);
  assert.match(first, /Tenant isolation/);
  assert.match(readFileSync(path, "utf8"), /^Status: needs-info/);
  writeFileSync(
    path,
    ticket +
      "\nTenant isolation: Not applicable because there is no data store.",
  );
  const pi = join(f.temp, "pi");
  writeFileSync(
    pi,
    readFileSync(pi, "utf8").replace(
      '{"ready":true,"reasons":[]}',
      '{"ready":false,"reasons":["Clarify rounding"]}',
    ),
  );
  assert.match(f.cmd(f.root, "./factory", ["work"]), /Clarify rounding/);
  assert.match(readFileSync(path, "utf8"), /^Status: needs-info/);
  assert.doesNotMatch(f.git("branch", "--list"), /factory\//);
});
test("evidence requires a unique explicit pass per criterion, not a skipped or unrelated test", () => {
  const required = criteria({
    id: "1",
    body: ticket + "\nAC-2: Negative inputs work.",
  });
  const verify = (text: string) =>
    verifyTests(required, text, () => "convert.test.cjs");
  const first = "ok 1 - DF_1_AC_1\n";
  for (const row of [
    "",
    "not ok 2 - DF_1_AC_2",
    "ok 2 - DF_1_AC_2 # SKIP",
    "ok 2 - DF_1_AC_20",
    "ok 2 - DF_1_AC_2 # TODO",
    "✔ DF_1_AC_2\n✔ DF_1_AC_2",
  ])
    assert.throws(() => verify(first + row), /DF_1_AC_2/);
  assert.equal(
    verify(first + "test_converter.py::test_DF_1_AC_2 PASSED [100%]").length,
    2,
  );
});
test("REQ-BRANCH-SANITY AC-1: halt before checkout for dirty, locked, wrong base or redirected origin", (t) => {
  const f = fixture(t);
  f.prepare();
  const sanity = (status = 1) =>
    f.cmd(f.root, "./factory", ["sanity"], "", status);
  assert.match(sanity(0), /Clean base/);
  f.git("switch", "-c", "topic");
  assert.match(sanity(), /Expected base branch main/);
  f.git("switch", "main");
  writeFileSync(join(f.root, "uncommitted"), "local data");
  assert.match(sanity(), /dirty/);
  rmSync(join(f.root, "uncommitted"));
  writeFileSync(join(f.root, ".git/factory.lock"), "999999");
  assert.match(sanity(), /Worker lock exists/);
  rmSync(join(f.root, ".git/factory.lock"));
  f.c.repository = "existing";
  f.git("remote", "add", "origin", "https://github.com/example/other.git");
  writeFileSync(join(f.root, ".factory/setup.yaml"), stringify(f.c));
  f.git("commit", "-am", "switch repository without setup");
  assert.match(sanity(), /does not match the setup manifest/);
});
test(
  "GitHub adapter requests a ticket branch and PR, never merges (offline doubles)",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.c.repository = "existing";
    f.c.tracker = "github";
    f.save();
    mkdirSync(f.root);
    f.git("init", "-b", "main");
    const bare = join(f.temp, "origin.git");
    f.git("init", "--bare", "-b", "main", bare);
    f.git("remote", "add", "origin", bare);
    writeFileSync(join(f.temp, "label"), "ready-for-agent");
    writeFileSync(join(f.temp, "gh"), readFileSync("tests/github-stub.sh"), {
      mode: 0o755,
    });
    const actualGit = spawnSync("sh", ["-c", "command -v git"], {
      encoding: "utf8",
    }).stdout.trim();
    writeFileSync(
      join(f.temp, "git"),
      `#!/bin/sh
if [ "$1 $2" = 'remote get-url' ]; then echo https://github.com/example/trial.git; exit 0; fi
exec "${actualGit}" "$@"\n`,
      { mode: 0o755 },
    );
    f.setup(["--yes"]);
    f.git("add", ".");
    f.git("commit", "-m", "initial");
    f.git("push", "origin", "main");
    writeFileSync(join(f.temp, "open"), "");
    assert.match(f.cmd(f.root, "./factory", ["work"], "", 1), /Duplicate work/);
    rmSync(join(f.temp, "open"));
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /trial\/pull\/42/,
    );
    assert.match(
      f.git("ls-remote", "--heads", "origin"),
      /refs\/heads\/factory\/issue-7-/,
    );
    assert.equal(
      readFileSync(join(f.temp, "label"), "utf8").trim(),
      "in-review",
    );
    const log = readFileSync(join(f.temp, "gh.log"), "utf8");
    assert.doesNotMatch(log, /pr merge/);
    const reports = join(f.root, ".factory/reports");
    const dir = join(
      reports,
      readdirSync(reports).find((n) => /^\d+-\d+$/.test(n))!,
    );
    const result = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
    assert.equal(result.pr, "https://github.com/example/trial/pull/42");
    assert.equal(result.commit, f.git("rev-parse", result.branch).trim());
    assert.equal(
      result.evidence.tree,
      f.git("rev-parse", result.commit + "^{tree}").trim(),
    );
    assert.ok(log.includes(readFileSync(join(dir, "evidence.md"), "utf8")));
    assert.match(
      log,
      /Closes #7[\s\S]*REQ-TEMP-1[\s\S]*AC-1.*DF_7_AC_1.*convert.test.cjs.*PASS/,
    );
    assert.ok(log.includes("/commit/" + result.commit));
    f.git("push", "origin", `${result.commit}:refs/heads/main`);
    assert.match(f.cmd(f.root, "./factory", ["sanity"], "", 1), /differs/);
    writeFileSync(
      join(f.temp, "merged"),
      JSON.stringify({
        state: "MERGED",
        headRefName: result.branch,
        headRefOid: result.commit,
        baseRefName: "main",
      }),
    );
    assert.match(f.cmd(f.root, "./factory", ["cleanup"]), /Fast-forwarded/);
    assert.equal(f.git("rev-parse", "main").trim(), result.commit);
    assert.doesNotMatch(
      f.git("ls-remote", "--heads", "origin"),
      /factory\/issue-/,
    );
    assert.equal(readFileSync(join(f.temp, "label"), "utf8").trim(), "done");
  },
);
test(
  "real Git worktree, isolated Node tests, separate review and manual merge",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const path = join(f.root, ".scratch/1.md");
    writeFileSync(path, ticket.replace("Depends-on: none", "Depends-on: 2"));
    assert.match(f.cmd(f.root, "./factory", ["work"]), /No approved/);
    writeFileSync(join(f.root, ".scratch/2.md"), "Status: done\n");
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory/,
    );
    assert.match(readFileSync(path, "utf8"), /^Status: in-review/);
    assert.ok(!existsSync(join(f.root, "convert.cjs")));
    assert.match(f.git("branch", "--list"), /factory\/issue-1/);
    assert.equal(
      readdirSync(join(f.root, ".factory/reports")).filter((n) =>
        /^\d+-\d+$/.test(n),
      ).length,
      1,
    );
    const branch = f.git("branch", "--list", "factory/*").trim();
    f.git("branch", "factory/issue-9-123");
    assert.match(f.cmd(f.root, "./factory", ["cleanup"]), /Keep factory/);
    f.git("merge", "--ff-only", branch);
    assert.match(
      f.cmd(f.root, "./factory", ["cleanup", "--dry-run"]),
      /Delete merged local/,
    );
    assert.ok(f.git("branch", "--list", branch).trim());
    assert.match(readFileSync(path, "utf8"), /^Status: in-review/);
    f.cmd(f.root, "./factory", ["cleanup"]);
    assert.equal(f.git("branch", "--list", branch), "");
    assert.ok(f.git("branch", "--list", "factory/issue-9-123").trim());
    assert.match(readFileSync(path, "utf8"), /^Status: done/);
    assert.match(
      f.cmd(f.root, "./factory", ["cleanup"]),
      /No verified cleanup/,
    );
  },
);
test(
  "REQ-BRANCH-SANITY AC-2: a concurrent base change invalidates a reviewed job",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "*) echo APPROVED;;",
        '*) git -C "$HOME/app" commit --allow-empty -qm advance; echo APPROVED;;',
      ),
    );
    assert.match(
      f.cmd(f.root, "./factory", ["work"], "", 1),
      /base changed during the job/,
    );
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /^Status: blocked/,
    );
    assert.match(f.git("worktree", "list"), /factory\/issue-1/);
  },
);
test(
  "an unrelated green test run cannot create a proposal",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.c.test = "true";
    f.save();
    f.prepare();
    assert.match(
      f.cmd(f.root, "./factory", ["work"], "", 1),
      /Expected exactly one passing test/,
    );
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /^Status: blocked/,
    );
    const reports = join(f.root, ".factory/reports");
    const runDir = readdirSync(reports).find((n) => /^\d+-\d+$/.test(n))!;
    assert.ok(!existsSync(join(reports, runDir, "evidence.md")));
  },
);
test(
  "REQ-FEEDBACK: preserve failure details across a no-op correction and rerun checks",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.c.retries = 2;
    f.c.test = "sh check.sh";
    f.save();
    f.prepare();
    writeFileSync(
      join(f.root, "check.sh"),
      `if ! grep -q revised convert.cjs; then
  echo 'runner warning' >&2
  node -e 'console.log("ok noise\\n".repeat(3000)); console.log("not ok 7 - DF_1_AC_4\\n  location: scene.test.js:95\\n  expected: function\\n  actual: undefined"); console.log("ok noise\\n".repeat(3000))'
  exit 1
fi
node --test convert.test.cjs`,
    );
    f.git("add", "check.sh");
    f.git("commit", "-m", "test fixture");
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "   set -e",
        `   set -e
   if [ -f convert.cjs ]; then
     for detail in 'not ok 7 - DF_1_AC_4' 'scene.test.js:95' 'expected: function' 'actual: undefined' 'runner warning'; do
       case "$*" in *"$detail"*) ;; *) exit 23;; esac
     done
     case "$*" in *'No file changes'*) echo '// revised' >> convert.cjs;; esac
     echo 'Correction attempted'; exit 0
   fi`,
      ),
    );
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory/,
    );
    const reports = join(f.root, ".factory/reports");
    const dir = join(
      reports,
      readdirSync(reports).find((n) => /^\d+-1$/.test(n))!,
    );
    const log = readFileSync(join(dir, "test-1.log"), "utf8");
    assert.equal(log.match(/ok noise/g)?.length, 6000);
    assert.match(log, /runner warning/);
    const result = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
    assert.equal(result.reviews.length, 2);
    assert.equal(result.status, "in-review");
  },
);

test(
  "REQ-FEEDBACK: a no-op cannot borrow review retries after a lint failure",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.c.retries = 1;
    f.c.reviews = 3;
    f.c.lint = "echo 'lint failed' >&2; exit 2";
    f.c.gates.lint = "active";
    f.save();
    f.prepare();
    const output = f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    assert.equal(output.match(/implementing on factory/g)?.length, 2);
    assert.match(
      output,
      /Developer made no file changes[\s\S]*lint-1.log[\s\S]*stderr:\nlint failed/,
    );
    assert.doesNotMatch(output, /Review: factory/);
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /^Status: blocked/,
    );
  },
);

test(
  "REQ-FEEDBACK: no-op after rejection retains the verdict and respects review limits",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.c.retries = 3;
    f.c.reviews = 1;
    f.save();
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "*) echo APPROVED;;",
        "*) echo 'Missing a negative example';;",
      ),
    );
    f.prepare();
    const output = f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    assert.equal(output.match(/implementing on factory/g)?.length, 2);
    assert.match(
      output,
      /Developer made no file changes. Missing a negative example/,
    );
    assert.doesNotMatch(output, /Review: factory/);
  },
);

test(
  "failed tests stop the job and preserve worktree",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.c.test = "exit 5";
    f.save();
    f.prepare();
    f.cmd(f.root, "./factory", ["work"], "", 1);
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /Status: blocked/,
    );
    assert.match(f.git("worktree", "list"), /factory\/issue-1/);
    f.cmd(f.root, "./factory", ["cleanup"]);
    assert.match(f.git("worktree", "list"), /factory\/issue-1/);
  },
);
test("REQ-HERDR-COCKPIT AC-1 & AC-3: idempotent project workspace, per-agent tabs, gitignore and fallback", (t) => {
  const f = fixture(t);
  writeFileSync(join(f.temp, "herdr"), readFileSync("tests/herdr-stub.mjs"), {
    mode: 0o755,
  });
  f.prepare();
  const first = f.cmd(f.root, "./factory", ["cockpit"]);
  assert.match(first, /Herdr workspace ready: factory: app \(w1\)/);
  assert.match(
    first,
    /Tabs: overview, analyst, planner, developer, tester, reviewer/,
  );
  const saved = JSON.parse(
    readFileSync(join(f.root, ".factory/cockpit.json"), "utf8"),
  );
  assert.equal(saved.workspaceId, "w1");
  assert.equal(Object.keys(saved.panes).length, 6);
  // .factory/cockpit.json must be ignored by Git
  assert.match(f.git("check-ignore", ".factory/cockpit.json"), /cockpit\.json/);
  // Second run reuses the workspace, creates no duplicate tabs, and skips busy panes
  f.cmd(f.root, "./factory", ["cockpit"]);
  const state = JSON.parse(
    readFileSync(join(f.temp, "herdr-state.json"), "utf8"),
  );
  assert.equal(state.workspaces.length, 1);
  assert.equal(state.tabs.length, 6);
  const herdrLog = readFileSync(join(f.temp, "herdr.log"), "utf8");
  assert.equal(
    herdrLog.match(/pane run w1:p\d+ \.\/factory watch /g)?.length,
    6,
  );
  assert.match(herdrLog, /pane run w1:p\d+ \.\/factory watch overview/);
  assert.match(herdrLog, /pane run w1:p\d+ \.\/factory watch developer/);
  assert.match(
    f.cmd(f.root, "./factory", ["status"]),
    /Workspace: factory: app \(w1\)[\s\S]*developer\s+idle/,
  );
  // Graceful fallback when Herdr server is stopped
  state.running = false;
  writeFileSync(join(f.temp, "herdr-state.json"), JSON.stringify(state));
  const fallback = f.cmd(f.root, "./factory", ["cockpit"]);
  assert.match(fallback, /Herdr server is not running yet/);
  assert.match(fallback, /herdr interactive fallback/);
});
test(
  "REQ-HERDR-COCKPIT AC-2: worker reports live agent states and still succeeds when Herdr is stopped",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    writeFileSync(join(f.temp, "herdr"), readFileSync("tests/herdr-stub.mjs"), {
      mode: 0o755,
    });
    f.prepare();
    f.cmd(f.root, "./factory", ["cockpit"]);
    f.cmd(f.root, "./factory", ["work", "--once"]);
    const log = readFileSync(join(f.temp, "herdr.log"), "utf8");
    for (const role of ["planner", "developer", "tester", "reviewer"]) {
      assert.match(
        log,
        new RegExp(
          `pane report-agent w1:p\\d+ --source dark-factory --agent ${role} --state working`,
        ),
      );
      assert.match(
        log,
        new RegExp(
          `pane report-agent w1:p\\d+ --source dark-factory --agent ${role} --state idle`,
        ),
      );
    }
    assert.match(log, /workspace report-metadata w1 --source dark-factory/);
    const liveLog = readFileSync(
      join(f.root, ".factory/reports/live.log"),
      "utf8",
    );
    assert.match(liveLog, /\[developer\] \[working\] #1/);
    assert.match(liveLog, /\[reviewer\] \[idle\] #1 Approved/);
    assert.match(
      f.cmd(f.root, "./factory", ["watch", "developer", "--once"]),
      /Agent: developer[\s\S]*convert\.cjs/,
    );
    assert.match(
      f.cmd(f.root, "./factory", ["watch", "tester", "--once"]),
      /Agent: tester[\s\S]*DF_1_AC_1/,
    );
    assert.match(
      f.cmd(f.root, "./factory", ["watch", "overview", "--once"]),
      /Live Overview[\s\S]*\[reviewer\] \[idle\] #1 Approved/,
    );
  },
);
test(
  "tracked local ticket in .scratch/ does not trip dirty working tree check during worker run",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    f.git("add", ".scratch/1.md");
    f.git("commit", "-m", "track local ticket");
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory\/issue-1-/,
    );
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /^Status: in-review/,
    );
  },
);
test(
  "pi --mode json streams thinking, tool calls and usage into the agent cockpit tab",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const payload = "Implemented the converter.";
    const events = [
      { type: "session", version: 3, id: "s1" },
      {
        type: "message_update",
        assistantMessageEvent: { type: "thinking_start", contentIndex: 0 },
      },
      {
        type: "message_update",
        assistantMessageEvent: {
          type: "thinking_delta",
          contentIndex: 0,
          delta: "Inspecting spec",
        },
      },
      {
        type: "message_update",
        assistantMessageEvent: { type: "thinking_end", contentIndex: 0 },
      },
      {
        type: "tool_execution_start",
        toolCallId: "t1",
        toolName: "read",
        args: { path: "docs/spec.md" },
      },
      {
        type: "tool_execution_end",
        toolCallId: "t1",
        toolName: "read",
        isError: false,
        durationMs: 12,
      },
      {
        type: "message_update",
        assistantMessageEvent: { type: "text_start", contentIndex: 1 },
      },
      {
        type: "message_update",
        assistantMessageEvent: {
          type: "text_delta",
          contentIndex: 1,
          delta: payload,
        },
      },
      {
        type: "message_update",
        assistantMessageEvent: { type: "text_end", contentIndex: 1 },
      },
      {
        type: "message_end",
        message: {
          role: "assistant",
          content: [{ type: "text", text: payload }],
          usage: { totalTokens: 420, cost: { total: 0.0012 } },
        },
      },
    ]
      .map((e) => JSON.stringify(e))
      .join("\n");
    writeFileSync(join(f.temp, "dev-events.jsonl"), events + "\n");
    f.prepare();
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory\/issue-1-/,
    );
    const devView = f.cmd(f.root, "./factory", [
      "watch",
      "developer",
      "--once",
    ]);
    assert.match(devView, /Inspecting spec/);
    assert.match(devView, /▶ read.*docs\/spec\.md/);
    assert.match(devView, /✓ read.*\(12ms\)/);
    assert.match(devView, /\[tokens: 420, cost: \$0\.0012\]/);
  },
);

test("agent diagnostics preserve the actual termination reason", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "agent-diagnostic-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const pi = join(dir, "pi");
  writeFileSync(
    pi,
    `#!/bin/sh\nprintf '%s\\n' '{"type":"session","id":"session-1"}' '{"type":"message_end","message":{"role":"assistant","stopReason":"length","model":"mistral-vibe/mistral-5-flash","usage":{"totalTokens":55817}}}'\n`,
    { mode: 0o755 },
  );
  const diagnosticFile = join(dir, "diagnostic.json");
  await assert.rejects(
    runPiStream(dir, [], 5000, () => {}, [pi], diagnosticFile),
    (error: unknown) => {
      assert.ok(error instanceof AgentRunError);
      assert.match(error.message, /stopReason=length/);
      assert.equal(error.diagnostic.sessionId, "session-1");
      assert.equal(error.diagnostic.stopReason, "length");
      assert.equal(error.diagnostic.usage?.totalTokens, 55817);
      return true;
    },
  );
  const saved = JSON.parse(readFileSync(diagnosticFile, "utf8"));
  assert.equal(saved.stopReason, "length");
  assert.equal(saved.exitCode, 0);
});

test("review context bounds prompts without hiding the file map", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "review-context-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  git("config", "user.email", "test@example.org");
  git("config", "user.name", "Test");
  writeFileSync(join(dir, "large.js"), "ä".repeat(20_000));
  writeFileSync(join(dir, "other.js"), "export const other = true;\n");
  git("add", ".");
  git("commit", "-qm", "initial");
  writeFileSync(join(dir, "large.js"), "ä".repeat(30_000));
  writeFileSync(join(dir, "other.js"), "export const other = false;\n");
  git("add", ".");
  const diff = git("diff", "--cached").stdout;
  const context = reviewContext(
    dir,
    "Ticket".repeat(5000),
    { case: "x".repeat(5000) },
    diff,
  );
  assert.ok(context.promptBytes <= 24_000, `prompt was ${context.promptBytes}`);
  assert.ok(context.diffBytes > context.promptBytes);
  assert.deepEqual(context.files, ["large.js", "other.js"]);
  assert.match(context.prompt, /additional files omitted|truncated/);
  assert.match(context.prompt, /Use read\/grep\/find\/ls/);
});

test("thinking defaults preserve Pi behavior and explicit levels are validated", () => {
  assert.deepEqual(thinkingArgs(undefined), []);
  assert.deepEqual(thinkingArgs("default"), []);
  assert.deepEqual(thinkingArgs("high"), ["--thinking", "high"]);
  assert.deepEqual(thinkingArgs("off"), ["--thinking", "off"]);
  assert.throws(() => thinkingArgs("extreme"), /Unsupported thinking level/);
});

test(
  "REQ-RESUME: tester abort resumes reviews without another developer run",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const pi = join(f.temp, "pi");
    const original = readFileSync(pi, "utf8");
    writeFileSync(
      pi,
      original.replace(
        "*) echo APPROVED;;",
        `*)
    case "$*" in
      *'Review the actual staged implementation'*)
        if [ ! -f "$HOME/allow-review" ]; then
          printf '%s\n' '{"type":"message_end","message":{"role":"assistant","stopReason":"length","usage":{"totalTokens":55817}}}'
          exit 0
        fi
        echo APPROVED;;
      *) echo APPROVED;;
    esac;;`,
      ),
    );
    f.prepare();
    const failed = f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    assert.match(failed, /stopReason=length/);
    const reports = join(f.root, ".factory/reports");
    const runId = readdirSync(reports).find((name) => /^\d+-1$/.test(name))!;
    const report = join(reports, runId);
    const checkpoint = JSON.parse(
      readFileSync(join(report, "checkpoint.json"), "utf8"),
    );
    assert.equal(checkpoint.step, "tested");
    assert.equal(checkpoint.ticket, "1");
    const worktree = checkpoint.worktree;
    const before = readFileSync(join(worktree, "convert.cjs"), "utf8");
    const developerLog = readFileSync(
      join(f.root, ".factory/reports/agent-developer.log"),
      "utf8",
    );
    assert.match(
      readFileSync(join(f.root, ".scratch/1.md"), "utf8"),
      /^Status: blocked/,
    );
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /No approved, unblocked jobs/,
    );
    writeFileSync(join(f.temp, "allow-review"), "yes");
    const resumed = f.cmd(f.root, "./factory", ["resume", runId]);
    assert.match(resumed, new RegExp(`Resume ${runId}`));
    assert.match(resumed, /Review: factory\/issue-1-/);
    assert.equal(
      readFileSync(
        join(f.root, ".factory/reports/agent-developer.log"),
        "utf8",
      ),
      developerLog,
    );
    const result = JSON.parse(
      readFileSync(join(report, "result.json"), "utf8"),
    );
    assert.equal(result.status, "in-review");
    assert.equal(result.reviews.length, 2);
    assert.equal(
      JSON.parse(readFileSync(join(report, "checkpoint.json"), "utf8")).step,
      "published",
    );
    assert.ok(existsSync(join(report, "agent-reviewer-resume-2.json")));
    const commit = result.commit;
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId]),
      /already published/,
    );
    assert.equal(
      JSON.parse(readFileSync(join(report, "result.json"), "utf8")).commit,
      commit,
    );
  },
);

test(
  "REQ-RESUME: staged tree and base changes are refused before agent calls",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "*) echo APPROVED;;",
        `*)
    case "$*" in
      *'Review the actual staged implementation'*) printf '%s\n' '{"type":"message_end","message":{"role":"assistant","stopReason":"length"}}';;
      *) echo APPROVED;;
    esac;;`,
      ),
    );
    f.prepare();
    f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    const reports = join(f.root, ".factory/reports");
    const runId = readdirSync(reports).find((name) => /^\d+-1$/.test(name))!;
    const checkpoint = JSON.parse(
      readFileSync(join(reports, runId, "checkpoint.json"), "utf8"),
    );
    writeFileSync(join(checkpoint.worktree, "convert.cjs"), "// local edit\n", {
      flag: "a",
    });
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId], "", 1),
      /Worktree changed since checkpoint|tree differs|Commit the project/,
    );
    f.git("-C", checkpoint.worktree, "checkout", "--", "convert.cjs");
    f.git("commit", "--allow-empty", "-m", "advance base");
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId], "", 1),
      /Base commit changed|base changed|Commit the project/,
    );
  },
);

test(
  "REQ-RESUME: changed ticket, config, base and staged tree are refused",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "*) echo APPROVED;;",
        `*)
    case "$*" in
      *'Review the actual staged implementation'*)
        printf '%s\n' '{"type":"message_end","message":{"role":"assistant","stopReason":"length"}}';;
      *) echo APPROVED;;
    esac;;`,
      ),
    );
    f.prepare();
    f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    const reports = join(f.root, ".factory/reports");
    const runId = readdirSync(reports).find((name) => /^\d+-1$/.test(name))!;
    const checkpoint = JSON.parse(
      readFileSync(join(reports, runId, "checkpoint.json"), "utf8"),
    );
    const ticketPath = join(f.root, ".scratch/1.md");
    writeFileSync(
      ticketPath,
      readFileSync(ticketPath, "utf8") + "\nChanged: true\n",
    );
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId], "", 1),
      /Ticket changed/,
    );
    writeFileSync(
      ticketPath,
      ticket.replace("Status: ready-for-agent", "Status: blocked"),
    );
    writeFileSync(
      join(f.root, ".factory/setup.yaml"),
      readFileSync(join(f.root, ".factory/setup.yaml"), "utf8") + "# changed\n",
    );
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId], "", 1),
      /Commit the project and factory settings first/,
    );
  },
);

test(
  "REQ-RESUME: reviewer abort resumes only reviewer",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "*) echo APPROVED;;",
        `*)
    case "$*" in
      *'Review the actual staged implementation'*)
        case "$*" in
          *'Independently check both project standards and the ticket'*)
            if [ ! -f "$HOME/allow-reviewer" ]; then
              printf '%s\n' '{"type":"message_end","message":{"role":"assistant","stopReason":"length"}}'
              exit 0
            fi
            echo APPROVED;;
          *) echo APPROVED;;
        esac;;
      *) echo APPROVED;;
    esac;;`,
      ),
    );
    f.prepare();
    f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    const reports = join(f.root, ".factory/reports");
    const runId = readdirSync(reports).find((name) => /^\d+-1$/.test(name))!;
    const report = join(reports, runId);
    const checkpoint = JSON.parse(
      readFileSync(join(report, "checkpoint.json"), "utf8"),
    );
    assert.equal(checkpoint.step, "tester-reviewed");
    const testerLog = readFileSync(
      join(f.root, ".factory/reports/agent-tester.log"),
      "utf8",
    );
    const developerLog = readFileSync(
      join(f.root, ".factory/reports/agent-developer.log"),
      "utf8",
    );
    writeFileSync(join(f.temp, "allow-reviewer"), "yes");
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId]),
      /Review: factory/,
    );
    const resumedTesterLog = readFileSync(
      join(f.root, ".factory/reports/agent-tester.log"),
      "utf8",
    );
    assert.equal(
      resumedTesterLog.split("Reviewing staged changes").length,
      testerLog.split("Reviewing staged changes").length,
    );
    assert.equal(
      readFileSync(
        join(f.root, ".factory/reports/agent-developer.log"),
        "utf8",
      ),
      developerLog,
    );
    const result = JSON.parse(
      readFileSync(join(report, "result.json"), "utf8"),
    );
    assert.equal(result.status, "in-review");
    assert.equal(
      result.reviews.filter((r: string) => r.startsWith("tester:")).length,
      1,
    );
    assert.equal(
      result.reviews.filter((r: string) => r.startsWith("reviewer:")).length,
      1,
    );
  },
);

test(
  "REQ-RESUME: implemented checkpoint reuses preserved code without developer",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    const pi = join(f.temp, "pi");
    writeFileSync(
      pi,
      readFileSync(pi, "utf8").replace(
        "*) echo APPROVED;;",
        `*)
    case "$*" in
      *'Review the actual staged implementation'*)
        if [ ! -f "$HOME/allow-review" ]; then
          printf '%s\n' '{"type":"message_end","message":{"role":"assistant","stopReason":"length"}}'
          exit 0
        fi
        echo APPROVED;;
      *) echo APPROVED;;
    esac;;`,
      ),
    );
    f.prepare();
    f.cmd(f.root, "./factory", ["work", "--once"], "", 1);
    const reports = join(f.root, ".factory/reports");
    const runId = readdirSync(reports).find((name) => /^\d+-1$/.test(name))!;
    const report = join(reports, runId);
    const path = join(report, "checkpoint.json");
    const checkpoint = JSON.parse(readFileSync(path, "utf8"));
    checkpoint.step = "implemented";
    writeFileSync(path, JSON.stringify(checkpoint, null, 2));
    const developerLog = readFileSync(
      join(f.root, ".factory/reports/agent-developer.log"),
      "utf8",
    );
    writeFileSync(join(f.temp, "allow-review"), "yes");
    assert.match(
      f.cmd(f.root, "./factory", ["resume", runId]),
      /Review: factory/,
    );
    assert.equal(
      readFileSync(
        join(f.root, ".factory/reports/agent-developer.log"),
        "utf8",
      ),
      developerLog,
    );
    const result = JSON.parse(
      readFileSync(join(report, "result.json"), "utf8"),
    );
    assert.equal(result.status, "in-review");
  },
);

test(
  "REQ-IMPORT: recovery worktree is imported as a new run with provenance",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const source = join(f.temp, "recovery");
    f.git("worktree", "add", "-b", "recovery/source", source);
    writeFileSync(
      join(source, "convert.cjs"),
      "module.exports = c => c*9/5+32\n",
    );
    writeFileSync(
      join(source, "convert.test.cjs"),
      'require("node:test")( "DF_1_AC_1", () => require("node:assert").equal(require("./convert.cjs")(0), 32));\n',
    );
    f.git("-C", source, "add", "convert.cjs", "convert.test.cjs");
    const sourceHead = f.git("-C", source, "rev-parse", "HEAD").trim();
    const mainHead = f.git("rev-parse", "HEAD").trim();
    const output = f.cmd(f.root, "./factory", ["import", "1", source]);
    assert.match(output, /Imported 2 files from recovery\/source/);
    assert.match(output, /Review: factory\/issue-1-/);
    assert.equal(f.git("rev-parse", "HEAD").trim(), mainHead);
    assert.equal(f.git("-C", source, "rev-parse", "HEAD").trim(), sourceHead);
    const reports = join(f.root, ".factory/reports");
    const runId = readdirSync(reports).find((name) => /^\d+-1$/.test(name))!;
    const report = join(reports, runId);
    const checkpoint = JSON.parse(
      readFileSync(join(report, "checkpoint.json"), "utf8"),
    );
    assert.equal(checkpoint.step, "published");
    assert.equal(checkpoint.importedFrom.sourceBranch, "recovery/source");
    assert.equal(checkpoint.importedFrom.sourceHead, sourceHead);
    assert.ok(checkpoint.importedFrom.importedContentSha256);
    const provenance = JSON.parse(
      readFileSync(join(report, "import-provenance.json"), "utf8"),
    );
    assert.equal(provenance.sourceWorktree, source);
    const result = JSON.parse(
      readFileSync(join(report, "result.json"), "utf8"),
    );
    assert.equal(result.status, "in-review");
    assert.equal(result.reviews.length, 2);
    assert.equal(result.startCommit, mainHead);
    assert.notEqual(result.branch, "recovery/source");
  },
);

test(
  "REQ-IMPORT: protected files, links and unrelated overwrites are refused",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const source = join(f.temp, "recovery");
    f.git("worktree", "add", "-b", "recovery/source", source);
    writeFileSync(join(source, ".factory-setup"), "bad");
    assert.match(
      f.cmd(f.root, "./factory", ["import", "1", source], "", 1),
      /protected|no applicable/,
    );
    rmSync(join(source, ".factory-setup"));
    writeFileSync(join(source, "convert.cjs"), "module.exports = () => 32;\n");
    writeFileSync(join(f.root, "convert.cjs"), "// unrelated local work\n");
    assert.match(
      f.cmd(f.root, "./factory", ["import", "1", source], "", 1),
      /working tree is dirty|Commit the project and factory settings first/,
    );
  },
);

test(
  "REQ-IMPORT: diverged committed target content is not overwritten",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const source = join(f.temp, "recovery");
    f.git("worktree", "add", "-b", "recovery/source", source);
    writeFileSync(join(source, "convert.cjs"), "module.exports = () => 32;\n");
    writeFileSync(
      join(source, "convert.test.cjs"),
      'require("node:test")("DF_1_AC_1", () => require("node:assert").equal(require("./convert.cjs")(0), 32));\n',
    );
    f.git("-C", source, "add", "convert.cjs", "convert.test.cjs");
    writeFileSync(
      join(f.root, "convert.cjs"),
      "// newer target implementation\n",
    );
    f.git("add", "convert.cjs");
    f.git("commit", "-m", "advance target independently");
    assert.match(
      f.cmd(f.root, "./factory", ["import", "1", source], "", 1),
      /unrelated current content/,
    );
  },
);

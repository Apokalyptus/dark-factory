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
import { generate } from "../src/generate.ts";
const base = resolve(".");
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
 auth) exit 0;;
 *) case "$*" in
 *'coordinator writes'*) echo '${JSON.stringify({
   files: [
     { path: "convert.cjs", content: "module.exports = c => c*9/5+32" },
     {
       path: "convert.test.cjs",
       content: 'require("node:assert").equal(require("./convert.cjs")(0),32)',
     },
   ],
 })}' ;;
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
    writeFileSync(
      join(root, ".scratch/1.md"),
      "Status: ready-for-agent\nConvert Celsius to Fahrenheit",
    );
  };
  return { temp, c, root, config, save, setup, git, cmd, prepare };
}
test("preview, cancel and guided input never write before approval", (t) => {
  const f = fixture(t);
  assert.match(f.setup(["--dry-run"]), /Preview only/);
  assert.match(
    f.cmd(base, "./setup", ["--target", f.root], "\n\n\n\n3\n\n\nn\n"),
    /Cancelled/,
  );
  assert.ok(!existsSync(f.root));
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
  assert.ok(existsSync(join(f.root, "factory")));
});
const isolation =
  spawnSync("bwrap", ["--unshare-all", "--ro-bind", "/", "/", "true"])
    .status === 0;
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
    f.git("remote", "add", "origin", "https://github.com/example/trial.git");
    writeFileSync(join(f.temp, "label"), "ready-for-agent");
    writeFileSync(join(f.temp, "gh"), readFileSync("tests/github-stub.sh"), {
      mode: 0o755,
    });
    const actualGit = spawnSync("sh", ["-c", "command -v git"], {
      encoding: "utf8",
    }).stdout.trim();
    writeFileSync(
      join(f.temp, "git"),
      `#!/bin/sh\nif [ "$1" = push ]; then echo "$*" > "$HOME/push"; exit 0; fi\nexec "${actualGit}" "$@"\n`,
      { mode: 0o755 },
    );
    f.setup(["--yes"]);
    f.git("add", ".");
    f.git("commit", "-m", "initial");
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /trial\/pull\/42/,
    );
    assert.match(
      readFileSync(join(f.temp, "push"), "utf8"),
      /^push -u origin factory\/issue-7-/,
    );
    assert.equal(
      readFileSync(join(f.temp, "label"), "utf8").trim(),
      "in-review",
    );
    assert.doesNotMatch(
      readFileSync(join(f.temp, "gh.log"), "utf8"),
      /pr merge/,
    );
  },
);
test(
  "real Git worktree, isolated Node tests, separate review and manual merge",
  { skip: !isolation },
  (t) => {
    const f = fixture(t);
    f.prepare();
    const path = join(f.root, ".scratch/1.md");
    writeFileSync(
      path,
      "Status: ready-for-agent\nDepends-on: 2\nConvert Celsius",
    );
    assert.match(f.cmd(f.root, "./factory", ["work"]), /No approved/);
    writeFileSync(join(f.root, ".scratch/2.md"), "Status: done\n");
    assert.match(
      f.cmd(f.root, "./factory", ["work", "--once"]),
      /Review: factory/,
    );
    assert.match(readFileSync(path, "utf8"), /^Status: in-review/);
    assert.ok(!existsSync(join(f.root, "convert.cjs")));
    assert.match(f.git("branch", "--list"), /factory\/issue-1/);
    assert.equal(readdirSync(join(f.root, ".factory/reports")).length, 1);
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
  },
);

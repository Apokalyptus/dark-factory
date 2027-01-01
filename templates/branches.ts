import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { exec, git } from "./commands.ts";
import { github, type Config } from "./shared.ts";
import { assertBranch } from "./branch-policy.ts";

export function branchGuard(root: string, config: Config) {
  const base = config.git.base_branch;
  const online = config.repository !== "local";
  const repo: string | undefined = online
    ? parse(readFileSync(join(root, ".factory/manifest.yaml"), "utf8"))
        .repository
    : undefined;
  const g = (...args: string[]) => git(root, ...args);
  const gh = (...args: string[]) =>
    exec(root, "gh", [...args, "--repo", repo!]);
  const lock = join(
    g("rev-parse", "--path-format=absolute", "--git-common-dir"),
    "factory.lock",
  );
  function identity() {
    g("check-ref-format", "--branch", base);
    if (
      online &&
      (!repo ||
        github(root) !== repo ||
        g("remote", "get-url", "--push", "--all", "origin") !==
          g("remote", "get-url", "origin"))
    )
      throw Error(
        "GitHub origin or push URL does not match the setup manifest. Inspect git remote -v and reconfigure deliberately.",
      );
  }
  function remoteHeads() {
    identity();
    const refs = new Map<string, string>();
    if (online)
      for (const row of g("ls-remote", "--heads", "origin").split("\n")) {
        const [sha, name] = row.split("\trefs/heads/");
        if (name) refs.set(name, sha);
      }
    return refs;
  }
  function localHeads() {
    return new Map(
      g(
        "for-each-ref",
        "--format=%(refname:strip=2) %(objectname)",
        "refs/heads/",
      )
        .split("\n")
        .map((line) => {
          const [name, sha] = line.split(" ");
          return [name, sha] as const;
        }),
    );
  }
  function checkLocal() {
    const changes = exec(
      root,
      "git",
      ["status", "--porcelain=v1", "--untracked-files=all", "-z"],
      60000,
      true,
    ).split("\0");
    const dirty = changes.some(
      (entry) =>
        entry &&
        !(
          config.tracker === "markdown" &&
          /^(?:\?\? \.scratch\/(?:\d+|example)\.md| M \.scratch\/\d+\.md)$/.test(
            entry,
          )
        ),
    );
    assertBranch({
      base,
      current: g("branch", "--show-current"),
      dirty,
      branches: [],
      openPR: false,
    });
    for (const marker of [
      "MERGE_HEAD",
      "CHERRY_PICK_HEAD",
      "REVERT_HEAD",
      "rebase-apply",
      "rebase-merge",
      "BISECT_LOG",
    ])
      if (existsSync(g("rev-parse", "--git-path", marker)))
        throw Error(`Finish the current Git operation first (${marker}).`);
    return g("rev-parse", "--verify", "HEAD");
  }
  // Read-only checks use advertised refs. Only a locked work/cleanup run may fast-forward.
  function inspect(
    options: {
      advance?: boolean;
      ticket?: string;
      expected?: string;
      ownBranch?: string;
      resume?: boolean;
    } = {},
  ) {
    const { advance, ticket, expected, ownBranch, resume } = options;
    let head = checkLocal();
    const refs = remoteHeads();
    if (expected && head !== expected)
      throw Error(
        "Local base changed during the job. Inspect the worktree and retest.",
      );
    if (online) {
      const target = refs.get(base);
      if (!target)
        throw Error(
          `Missing origin/${base}. Publish your initial snapshot first.`,
        );
      if (advance)
        g(
          "fetch",
          "--no-tags",
          "--prune",
          "--no-prune-tags",
          "origin",
          "+refs/heads/*:refs/remotes/origin/*",
        );
      if (target !== head) {
        if (!advance || !config.git.fast_forward || expected)
          throw Error(
            `Base differs from origin/${base}. Review git status and update with git pull --ff-only before retrying.`,
          );
        if (g("merge-base", head, target) !== head)
          throw Error(
            `Base is ahead of or diverged from origin/${base}. Resolve manually; no reset was attempted.`,
          );
        if (g("diff", "--name-only", head, target, "--", ".factory", "factory"))
          throw Error(
            "Factory settings changed upstream. Review and fast-forward manually, then restart.",
          );
        if (checkLocal() !== head)
          throw Error("Base changed while fetching. Retry.");
        g("merge", "--ff-only", "--no-overwrite-ignore", target);
        head = checkLocal();
        if (head !== target)
          throw Error("Fast-forward did not reach the advertised base.");
        console.log(`Fast-forwarded ${base} to ${head}.`);
      }
    }
    if (ticket) {
      const branches = [...localHeads().keys()]
        .filter((b) => b !== ownBranch)
        .concat([...refs.keys()].filter((b) => b !== ownBranch));
      let openPR = false;
      if (online) {
        const pulls: {
          headRefName: string;
          closingIssuesReferences: { number: number; url: string }[];
        }[] = JSON.parse(
          gh(
            "pr",
            "list",
            "--state",
            "open",
            "--limit",
            "1000",
            "--json",
            "headRefName,closingIssuesReferences",
          ),
        );
        if (pulls.length === 1000)
          throw Error("Cannot safely exclude additional open pull requests.");
        openPR = pulls.some(
          (p) =>
            p.headRefName.startsWith(`factory/issue-${ticket}-`) ||
            (config.tracker === "github" &&
              p.closingIssuesReferences.some(
                (i) => i.url === `https://github.com/${repo}/issues/${ticket}`,
              )),
        );
      }
      assertBranch({
        base,
        current: base,
        dirty: false,
        ticket: resume ? undefined : ticket,
        branches,
        openPR: resume ? false : openPR,
      });
    }
    return head;
  }
  function sanity() {
    console.log(`Base: ${base}. Repository: ${repo ?? "local only"}.`);
    const worktrees = g("worktree", "list");
    console.log(worktrees);
    if (g("worktree", "list", "--porcelain").includes("\nprunable"))
      console.log(
        "A worktree is missing. Inspect git worktree prune --dry-run before any manual repair.",
      );
    if (existsSync(lock))
      throw Error(
        `Worker lock exists: ${lock}. Check for an active worker before removing a stale lock manually.`,
      );
    if (online) {
      identity();
      const status = JSON.parse(
        exec(root, "gh", [
          "api",
          `repos/${repo}/branches/${encodeURIComponent(base)}`,
        ]),
      );
      if (!status.protected)
        console.log(
          `Warning: GitHub does not report branch protection on ${base}.`,
        );
    }
    const head = inspect();
    const branches = [...localHeads().keys()].filter((b) =>
      b.startsWith("factory/"),
    );
    if (branches.length)
      console.log("Factory branches to review:", branches.join(", "));
    console.log(
      `Clean base at ${head}. Ticket duplicates are checked before each job. Run ./factory cleanup --dry-run to inspect completed jobs.`,
    );
  }
  function acquire() {
    if (existsSync(lock))
      throw Error(`Worker lock exists: ${lock}. Run ./factory sanity.`);
    writeFileSync(lock, String(process.pid), { flag: "wx" });
    const release = () => rmSync(lock, { force: true });
    const stop = () => {
      release();
      process.exit(130);
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return () => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      release();
    };
  }
  return {
    root,
    repo,
    base,
    online,
    gh,
    g,
    config,
    identity,
    remoteHeads,
    localHeads,
    inspect,
    sanity,
    acquire,
    lock,
  };
}
export type Guard = ReturnType<typeof branchGuard>;

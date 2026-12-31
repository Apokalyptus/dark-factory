import {
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  lstatSync,
} from "node:fs";
import { join, resolve, basename } from "node:path";
import { z } from "zod";
import { git } from "./commands.ts";
import { digest } from "./evidence.ts";
import type { Guard } from "./branches.ts";

const record = z.object({
  status: z.literal("in-review"),
  ticket: z.string().regex(/^\d+$/),
  branch: z.string(),
  commit: z.string().regex(/^[a-f0-9]{40,64}$/),
  worktree: z.string(),
  source: z.string(),
  approvedTicketHash: z.string(),
  pr: z.string(),
  evidence: z.object({ tree: z.string() }),
});
type RecordData = z.infer<typeof record>;

function ticketUpdate(guard: Guard, r: RecordData) {
  const { root, repo, gh } = guard;
  if (r.source === `.scratch/${r.ticket}.md`) {
    const path = join(root, r.source);
    if (
      !existsSync(path) ||
      !lstatSync(path).isFile() ||
      lstatSync(path).nlink !== 1
    )
      return;
    const body = readFileSync(path, "utf8");
    if (
      !body.startsWith("Status: in-review\n") ||
      digest(body.replace(/^Status: in-review/, "Status: ready-for-agent")) !==
        r.approvedTicketHash
    )
      return;
    return () => {
      if (readFileSync(path, "utf8") === body)
        writeFileSync(path, body.replace(/^Status: in-review/, "Status: done"));
    };
  }
  if (repo && r.source === `https://github.com/${repo}/issues/${r.ticket}`) {
    const issue = JSON.parse(
      gh("issue", "view", r.ticket, "--json", "state,labels"),
    );
    if (
      issue.state === "CLOSED" &&
      issue.labels.some((l: { name: string }) => l.name === "in-review")
    )
      return () => gh("issue", "edit", r.ticket, "--remove-label", "in-review");
  }
}

export function cleanup(guard: Guard, dry: boolean) {
  const { g, gh, root, config, base, online, repo } = guard;
  if (existsSync(guard.lock))
    throw Error("Worker lock exists. Run ./factory sanity first.");
  const release = dry ? () => {} : guard.acquire();
  try {
    const head = guard.inspect({ advance: !dry });
    const directory = join(root, ".factory/reports");
    const local = guard.localHeads(),
      remote = guard.remoteHeads();
    console.log(
      dry
        ? "Preview only. No changes will be made."
        : "Checking merged jobs. Reports are always preserved.",
    );
    let count = 0;
    for (const entry of existsSync(directory)
      ? readdirSync(directory, { withFileTypes: true })
      : []) {
      if (!entry.isDirectory() || !/^\d+-\d+$/.test(entry.name)) continue;
      const path = join(directory, entry.name, "result.json");
      if (!existsSync(path)) continue;
      const parsed = record.safeParse(JSON.parse(readFileSync(path, "utf8")));
      if (!parsed.success) continue;
      const r = parsed.data;
      const [stamp, id] = entry.name.split("-");
      const branch = `factory/issue-${id}-${stamp}`;
      const expectedDir = resolve(
        root,
        "..",
        `.${basename(root)}-${entry.name}`,
      );
      if (
        r.ticket !== id ||
        r.branch !== branch ||
        r.worktree !== expectedDir ||
        branch === base
      )
        continue;
      const tip = local.get(branch),
        published = remote.get(branch);
      if ((tip && tip !== r.commit) || (published && published !== r.commit)) {
        console.log(`Keep ${branch}: branch tip changed.`);
        continue;
      }
      if (
        g("merge-base", r.commit, head) !== r.commit ||
        g("rev-parse", `${r.commit}^{tree}`) !== r.evidence.tree
      ) {
        console.log(
          `Keep ${branch}: tested commit not integrated into ${base}.`,
        );
        continue;
      }
      if (online) {
        if (
          !r.pr.startsWith(`https://github.com/${repo}/pull/`) ||
          !/^\d+$/.test(r.pr.split("/").pop()!)
        )
          continue;
        const pr = JSON.parse(
          gh(
            "pr",
            "view",
            r.pr,
            "--json",
            "state,headRefName,headRefOid,baseRefName",
          ),
        );
        if (
          pr.state !== "MERGED" ||
          pr.headRefName !== branch ||
          pr.headRefOid !== r.commit ||
          pr.baseRefName !== base
        )
          continue;
      } else if (r.pr) continue;
      const tree = g("worktree", "list", "--porcelain", "-z")
        .split("\0\0")
        .find((row) => row.split("\0").includes(`branch refs/heads/${branch}`));
      if (tree) {
        if (
          !config.git.remove_completed_worktrees ||
          !tree.startsWith(`worktree ${expectedDir}\0HEAD ${r.commit}\0`) ||
          tree.includes("\0locked") ||
          !existsSync(expectedDir) ||
          git(expectedDir, "status", "--porcelain", "--ignored")
        ) {
          console.log(`Keep ${branch}: worktree needs manual review.`);
          continue;
        }
        console.log(`Remove clean completed worktree ${expectedDir}`);
        count++;
        if (!dry) {
          guard.inspect({ expected: head });
          g("worktree", "remove", expectedDir);
        }
      }
      const update = config.git.sync_ticket_status && ticketUpdate(guard, r);
      if (update) {
        console.log(`Synchronize ticket ${id}`);
        count++;
        if (!dry) update();
      }
      if (!config.git.delete_merged_branches) continue;
      if (published) {
        console.log(`Delete merged origin/${branch}`);
        count++;
        if (!dry) {
          guard.inspect({ expected: head });
          g(
            "push",
            "--no-follow-tags",
            `--force-with-lease=refs/heads/${branch}:${r.commit}`,
            "origin",
            `:refs/heads/${branch}`,
          );
        }
      }
      if (tip) {
        console.log(`Delete merged local ${branch}`);
        count++;
        if (!dry) {
          guard.inspect({ expected: head });
          if (
            g("worktree", "list", "--porcelain", "-z")
              .split("\0")
              .includes(`branch refs/heads/${branch}`)
          )
            throw Error(
              `Branch ${branch} is now checked out. Stop and inspect.`,
            );
          g("update-ref", "-d", `refs/heads/${branch}`, r.commit);
        }
      }
    }
    if (!count) console.log("No verified cleanup actions.");
  } finally {
    release();
  }
}

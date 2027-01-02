import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exec } from "./commands.ts";

/** Hash tracked content plus the index, including unstaged and untracked files. */
export function worktreeHash(dir: string): string {
  const hash = createHash("sha256");
  const entries = exec(
    dir,
    "git",
    ["status", "--porcelain=v1", "--untracked-files=all", "-z"],
    60_000,
    true,
  )
    .split("\0")
    .filter(Boolean)
    .sort();
  for (const entry of entries) {
    hash.update(entry).update("\0");
    const path = entry.slice(3);
    if (!path || entry.startsWith("D ") || entry.startsWith(" D")) continue;
    try {
      hash.update(readFileSync(join(dir, path)));
    } catch {
      hash.update("unreadable");
    }
  }
  hash.update(
    exec(
      dir,
      "git",
      ["diff", "--cached", "--binary", "--no-ext-diff"],
      60_000,
      true,
    ),
  );
  hash.update(
    exec(dir, "git", ["diff", "--binary", "--no-ext-diff"], 60_000, true),
  );
  return hash.digest("hex");
}

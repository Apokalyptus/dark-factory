import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { isUtf8 } from "node:buffer";
import { dirname, join, resolve } from "node:path";
import { exec, git } from "./commands.ts";
import { spawnSync } from "node:child_process";
import { digest } from "./evidence.ts";
import type { Guard } from "./branches.ts";

export function applyImport(target: string, plan: ImportPlan) {
  for (const [name, content] of Object.entries(plan.contents)) {
    const path = join(target, name);
    if (name.split("/").some(protectedPart))
      throw Error(`Refusing protected import path: ${name}`);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, { flag: "w", mode: 0o600 });
  }
  git(target, "--literal-pathspecs", "add", "--", ...plan.files);
}

export type ImportPlan = {
  source: string;
  sourceBranch: string;
  sourceHead: string;
  sourceTree: string;
  files: string[];
  diff: string;
  contents: Record<string, string>;
  provenance: Record<string, string>;
};

const protectedPart = (part: string) =>
  !part ||
  part.startsWith(".") ||
  part.includes("\\") ||
  ["factory", "AGENTS.md", "node_modules"].includes(part) ||
  /\.(pem|key)$/i.test(part);

function inspectTree(dir: string) {
  const walk = (current: string, relative = ""): void => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      const rel = relative ? `${relative}/${entry.name}` : entry.name;
      const stat = lstatSync(path);
      if (
        stat.isSymbolicLink() ||
        (!stat.isDirectory() && (!stat.isFile() || stat.nlink !== 1))
      )
        throw Error(`Refusing linked or special import path: ${rel}`);
      if (stat.isDirectory()) {
        if (!rel.split("/").some(protectedPart)) walk(path, rel);
      }
    }
  };
  walk(dir);
}

/** Read a source without changing it. Only ordinary text files are importable. */
export function planImport(
  root: string,
  guard: Guard,
  ticket: string,
  source: string,
): ImportPlan {
  if (!/^\d+$/.test(ticket))
    throw Error("Import requires a numeric local ticket ID.");
  if (guard.online)
    throw Error("Recovery import currently supports local repositories only.");
  const sourcePath = resolve(source);
  if (!existsSync(sourcePath) || !lstatSync(sourcePath).isDirectory())
    throw Error("Import source is not a directory.");
  if (sourcePath === root || sourcePath.startsWith(root + "/"))
    throw Error("Import source must be outside the current project worktree.");
  const sourceBranch = git(sourcePath, "branch", "--show-current");
  const sourceHead = git(sourcePath, "rev-parse", "HEAD");
  if (!sourceBranch || sourceBranch === guard.base)
    throw Error("Import source must be on a recovery branch.");
  if (git(sourcePath, "rev-parse", "--show-toplevel") !== sourcePath)
    throw Error("Import source must be the root of its worktree.");
  inspectTree(sourcePath);
  const names = exec(
    sourcePath,
    "git",
    ["status", "--porcelain=v1", "--untracked-files=all", "-z"],
    60_000,
    true,
  )
    .split("\0")
    .filter(Boolean);
  if (!names.length) throw Error("Import source has no changes.");
  if (names.length > 40)
    throw Error("Too many import files. Split the recovery.");
  const files: string[] = [];
  for (const entry of names) {
    const status = entry.slice(0, 2);
    const name = entry.slice(3);
    if (
      status.includes("D") ||
      name.split("/").some(protectedPart) ||
      /[\r\n\t]/.test(name)
    )
      throw Error(`Refusing deleted or protected import path: ${name}`);
    const path = join(sourcePath, name);
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.nlink !== 1 || stat.size > 8 * 1024 * 1024)
      throw Error(`Refusing non-file or oversized import path: ${name}`);
    const bytes = readFileSync(path);
    if (bytes.includes(0) || !isUtf8(bytes))
      throw Error(`Refusing binary import file: ${name}`);
    const target = join(root, name);
    if (existsSync(target)) {
      const before = readFileSync(target);
      if (before.equals(bytes)) continue;
      // Three-way check: current target, source and their merge base. This
      // catches independent additions as well as edits on either side.
      const targetHead = git(root, "rev-parse", guard.base);
      const mergeBase = git(root, "merge-base", targetHead, sourceHead);
      const readRevision = (revision: string) => {
        const result = spawnSync("git", ["show", `${revision}:${name}`], {
          cwd: root,
          encoding: "utf8",
          maxBuffer: 8 * 1024 * 1024,
        });
        return result.status === 0 ? result.stdout : null;
      };
      const targetVersion = readRevision(targetHead);
      const baseVersion = readRevision(mergeBase);
      const sourceVersion = readFileSync(path, "utf8");
      const targetChanged = targetVersion !== baseVersion;
      const sourceChanged = sourceVersion !== baseVersion;
      if (targetChanged && sourceChanged && targetVersion !== sourceVersion)
        throw Error(
          `Import would overwrite unrelated current content: ${name}`,
        );
      if (targetVersion === null || !before.equals(Buffer.from(targetVersion)))
        throw Error(
          `Import would overwrite unrelated current content: ${name}`,
        );
    }
    files.push(name);
  }
  if (!files.length) throw Error("Import has no applicable file changes.");
  const diff = exec(
    sourcePath,
    "git",
    ["diff", "HEAD", "--binary", "--no-ext-diff", "--", ...files],
    60_000,
    true,
  );
  const contents = Object.fromEntries(
    files.map((name) => [name, readFileSync(join(sourcePath, name), "utf8")]),
  );
  const sourceTree = git(sourcePath, "write-tree");
  return {
    source: sourcePath,
    sourceBranch,
    sourceHead,
    sourceTree,
    files,
    diff,
    contents,
    provenance: {
      sourceWorktree: sourcePath,
      sourceBranch,
      sourceHead,
      sourceTree,
      importedDiffSha256: digest(diff),
      importedContentSha256: digest(JSON.stringify(contents)),
      importedAt: new Date().toISOString(),
    },
  };
}

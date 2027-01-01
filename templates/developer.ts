import { existsSync, lstatSync, readFileSync, readdirSync } from "node:fs";
import { isUtf8 } from "node:buffer";
import { join } from "node:path";
import { exec, git } from "./commands.ts";
import { agentHome } from "./shared.ts";

function protectedName(name: string) {
  return (
    name.startsWith(".") ||
    ["factory", "AGENTS.md", "node_modules"].includes(name) ||
    /\.(pem|key)$/i.test(name)
  );
}

// Refuse aliases before exposing a writable mount. Keep existing protected
// entries read-only, including the linked worktree's .git pointer.
function inspect(dir: string, mounts: string[]) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = lstatSync(path);
    if (!st.isDirectory() && (!st.isFile() || st.nlink !== 1))
      throw Error(`Refusing linked or special path: ${path}`);
    if (protectedName(name)) mounts.push("--ro-bind", path, path);
    else if (st.isDirectory()) inspect(path, mounts);
  }
}

export function developerCommand(dir: string): string[] {
  const mounts: string[] = [];
  inspect(dir, mounts);
  // Pi needs writable lock files. Its scratch agent home disappears with the
  // namespace; never give the model write access to the user's Pi installation.
  const scratch = "/dev/shm/pi";
  for (const file of ["auth.json", "models.json"]) {
    const path = join(agentHome, file);
    if (existsSync(path)) mounts.push("--ro-bind", path, join(scratch, file));
  }
  return [
    "bwrap",
    "--die-with-parent",
    "--new-session",
    "--unshare-pid",
    "--ro-bind",
    "/",
    "/",
    "--dev",
    "/dev",
    "--proc",
    "/proc",
    "--bind",
    dir,
    dir,
    "--chdir",
    dir,
    "--dir",
    scratch,
    "--setenv",
    "PI_CODING_AGENT_DIR",
    scratch,
    "--setenv",
    "TMPDIR",
    "/dev/shm",
    ...mounts,
    "--",
    "pi",
  ];
}

export function stageDeveloperChanges(dir: string) {
  inspect(dir, []);
  // Include ignored files too: git add must never silently omit developer output.
  const names = exec(
    dir,
    "git",
    ["ls-files", "--modified", "--others", "-z"],
    60000,
    true,
  );
  const paths = [...new Set(names.split("\0").filter(Boolean))];
  if (!paths.length) throw Error("Developer made no file changes.");
  if (paths.length > 40)
    throw Error("Too many developer files. Split this ticket.");
  for (const file of paths) {
    if (file.split("/").some(protectedName) || /[\\\r\n\t]/.test(file))
      throw Error(`Refusing protected file ${file}`);
    const path = join(dir, file);
    const st = lstatSync(path, { throwIfNoEntry: false });
    if (!st?.isFile() || st.size > 8 * 1024 * 1024)
      throw Error(`Refusing removed, non-file or oversized path: ${file}`);
    const bytes = readFileSync(path);
    if (bytes.includes(0) || !isUtf8(bytes))
      throw Error(`Refusing binary file ${file}`);
  }
  git(dir, "--literal-pathspecs", "add", "--", ...paths);
  const staged = exec(
    dir,
    "git",
    ["diff", "--cached", "--name-only", "-z"],
    60000,
    true,
  );
  if (staged.split("\0").filter(Boolean).length > 40)
    throw Error("Too many developer files. Split this ticket.");
}

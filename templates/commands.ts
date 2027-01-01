import { spawnSync } from "node:child_process";

export function capture(
  dir: string,
  cmd: string,
  args: string[],
  timeout: number,
) {
  return spawnSync(cmd, args, {
    cwd: dir,
    timeout,
    killSignal: "SIGKILL",
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function exec(
  dir: string,
  cmd: string,
  args: string[],
  timeout = 60000,
  raw = false,
) {
  const p = capture(dir, cmd, args, timeout);
  if (p.error || p.status !== 0)
    throw Error(
      `${cmd} ${args[0]} failed: ${p.error?.message || p.stderr?.slice(-1500) || p.stdout?.slice(-1500) || p.status}`,
    );
  return raw ? p.stdout : p.stdout.trim();
}
export const git = (dir: string, ...args: string[]) => exec(dir, "git", args);

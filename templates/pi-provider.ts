import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { agentHome, currentModel, probe, thinkingLevels } from "./shared.ts";

// Only a known user installation may supply worker code, never a ticket or project path.
const vibe = join(agentHome, "npm/node_modules/pi-mistral-vibe");
const prefix = "mistral-vibe/";
const fallback = "mistral-vibe-cli-latest";

export function thinkingArgs(level: string | undefined) {
  if (!level || level === "default") return [];
  if (!(thinkingLevels as readonly string[]).includes(level))
    throw new Error(`Unsupported thinking level: ${level}`);
  return ["--thinking", level];
}

export function workerModelArgs(model: string) {
  const selected = model === "default" ? currentModel() : model;
  if (selected.startsWith(prefix))
    return ["--extension", vibe, "--model", selected];
  return model === "default" ? [] : ["--model", model];
}

// Pi auth check cannot discover extension providers. The fallback model triggers
// authenticated catalog discovery on startup but is also listed without a key.
export function vibeCatalog(cwd: string): string[] {
  if (!isAbsolute(vibe) || !existsSync(join(vibe, "package.json"))) return [];
  const result = spawnSync(
    "pi",
    [
      "--mode",
      "rpc",
      "--no-session",
      "--no-extensions",
      "--no-tools",
      "--no-skills",
      "--no-mcp",
      "--no-context-files",
      ...workerModelArgs(prefix + fallback),
    ],
    {
      cwd,
      encoding: "utf8",
      timeout: 15000,
      killSignal: "SIGKILL",
      input: '{"type":"get_available_models"}\n',
      maxBuffer: 8 * 1024 * 1024,
    },
  );
  if (result.status !== 0) return [];
  try {
    for (const line of result.stdout.split("\n")) {
      if (!line) continue;
      const event = JSON.parse(line);
      if (
        event.type !== "response" ||
        event.command !== "get_available_models" ||
        event.success !== true
      )
        continue;
      const ids: string[] = [];
      for (const model of event.data.models) {
        if (
          model.provider === "mistral-vibe" &&
          typeof model.id === "string" &&
          model.id
        )
          ids.push(prefix + model.id);
      }
      return ids.some((id) => id !== prefix + fallback) ? ids : [];
    }
  } catch {
    /* Missing or malformed catalog: do not claim readiness. */
  }
  return [];
}

export function modelReady(cwd: string, model: string) {
  if (model.startsWith(prefix)) return vibeCatalog(cwd).includes(model);
  return (
    !!model &&
    probe(cwd, "pi", "auth", "check", "--model", model, "--no-refresh")
      .status === 0
  );
}

import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { z } from "zod";
import { probe, roles, run, type Role } from "./shared.ts";

export const cockpitFile = ".factory/cockpit.json";
export const cockpitTabs = ["overview", ...roles] as const;
export type CockpitTab = (typeof cockpitTabs)[number];
export type AgentState = "idle" | "working" | "blocked" | "unknown";

export function logFile(root: string, tab: CockpitTab): string {
  return join(
    root,
    ".factory/reports",
    tab === "overview" ? "live.log" : `agent-${tab}.log`,
  );
}

function paneAtShell(root: string, paneId: string): boolean {
  const p = probe(root, "herdr", "pane", "process-info", "--pane", paneId);
  if (p.status !== 0) return false;
  try {
    const info = (
      JSON.parse(p.stdout) as {
        result?: {
          process_info?: {
            shell_pid?: number;
            foreground_processes?: { pid: number }[];
          };
        };
      }
    ).result?.process_info;
    if (!info?.shell_pid || !info.foreground_processes) return false;
    return (
      info.foreground_processes.length === 1 &&
      info.foreground_processes[0].pid === info.shell_pid
    );
  } catch {
    return false;
  }
}

const stateSchema = z.object({
  workspaceId: z.string().min(1),
  label: z.string().min(1),
  panes: z.record(z.string(), z.string()),
});
export type CockpitState = z.infer<typeof stateSchema>;

function herdrJson<T>(root: string, ...args: string[]): T {
  const p = probe(root, "herdr", ...args);
  if (p.status !== 0)
    throw Error(
      `herdr ${args[0] ?? ""} failed: ${p.stderr?.trim() || p.stdout?.trim() || p.status}`,
    );
  return JSON.parse(p.stdout) as T;
}

export function herdrRunning(root: string): boolean {
  const p = probe(root, "herdr", "status", "server");
  return p.status === 0 && /status:\s*running/i.test(p.stdout);
}

export function loadCockpit(root: string): CockpitState | null {
  const path = join(root, cockpitFile);
  if (!existsSync(path)) return null;
  try {
    const parsed = stateSchema.safeParse(
      JSON.parse(readFileSync(path, "utf8")),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function openCockpit(root: string): CockpitState | null {
  if (!herdrRunning(root)) {
    console.log(
      "Herdr server is not running yet. Launching Herdr now — once open, run ./factory cockpit again inside your project to create the workspace and agent tabs.",
    );
    run(root, "herdr");
    return null;
  }

  const project = basename(root);
  const label = `factory: ${project}`;
  const listed = herdrJson<{
    result: { workspaces: { workspace_id: string; label?: string }[] };
  }>(root, "workspace", "list");
  let workspaceId = listed.result.workspaces.find(
    (w) => w.label === label,
  )?.workspace_id;

  const panes: Record<string, string> = {};
  const createdTabs = new Set<string>();
  if (!workspaceId) {
    const created = herdrJson<{
      result: {
        workspace: { workspace_id: string };
        tab: { tab_id: string };
        root_pane: { pane_id: string };
      };
    }>(root, "workspace", "create", "--cwd", root, "--label", label, "--focus");
    workspaceId = created.result.workspace.workspace_id;
    probe(
      root,
      "herdr",
      "tab",
      "rename",
      created.result.tab.tab_id,
      "overview",
    );
    panes.overview = created.result.root_pane.pane_id;
    createdTabs.add("overview");
  } else {
    probe(root, "herdr", "workspace", "focus", workspaceId);
  }

  const tabs = herdrJson<{
    result: { tabs: { tab_id: string; label?: string }[] };
  }>(root, "tab", "list", "--workspace", workspaceId).result.tabs;
  const existingPanes = herdrJson<{
    result: { panes: { pane_id: string; tab_id: string }[] };
  }>(root, "pane", "list", "--workspace", workspaceId).result.panes;

  for (const tab of tabs) {
    if (!tab.label) continue;
    const pane = existingPanes.find((p) => p.tab_id === tab.tab_id);
    if (pane && !panes[tab.label]) panes[tab.label] = pane.pane_id;
  }

  for (const name of cockpitTabs) {
    if (panes[name]) continue;
    const created = herdrJson<{
      result: { tab: { tab_id: string }; root_pane: { pane_id: string } };
    }>(
      root,
      "tab",
      "create",
      "--workspace",
      workspaceId,
      "--cwd",
      root,
      "--label",
      name,
      "--no-focus",
    );
    panes[name] = created.result.root_pane.pane_id;
    createdTabs.add(name);
  }

  const saved: CockpitState = { workspaceId, label, panes };
  mkdirSync(join(root, ".factory/reports"), { recursive: true });
  writeFileSync(join(root, cockpitFile), JSON.stringify(saved, null, 2) + "\n");
  for (const name of cockpitTabs) {
    const file = logFile(root, name);
    if (!existsSync(file)) writeFileSync(file, "");
    const paneId = panes[name];
    if (paneId && (createdTabs.has(name) || paneAtShell(root, paneId))) {
      probe(root, "herdr", "pane", "run", paneId, `./factory watch ${name}`);
    }
  }

  for (const role of roles) {
    if (!panes[role]) continue;
    probe(
      root,
      "herdr",
      "pane",
      "report-agent",
      panes[role],
      "--source",
      "dark-factory",
      "--agent",
      role,
      "--state",
      "idle",
      "--message",
      "Ready",
    );
  }
  probe(
    root,
    "herdr",
    "workspace",
    "report-metadata",
    workspaceId,
    "--source",
    "dark-factory",
    "--token",
    `project=${project}`,
    "--token",
    "state=idle",
  );

  console.log(`Herdr workspace ready: ${label} (${workspaceId})`);
  console.log(`Tabs: ${cockpitTabs.join(", ")}`);
  console.log(
    "Live streams started in idle tabs. Press Ctrl+C in any tab to return to its shell.",
  );
  return saved;
}

export function createReporter(root: string) {
  const project = basename(root);
  const liveLog = join(root, ".factory/reports/live.log");
  let cached: CockpitState | null | undefined;
  let available: boolean | undefined;

  function activeCockpit(): CockpitState | null {
    if (cached === undefined) cached = loadCockpit(root);
    if (!cached) return null;
    if (available === undefined) available = herdrRunning(root);
    return available ? cached : null;
  }

  return {
    report(role: Role, state: AgentState, message: string, ticket?: string) {
      const line = `${new Date().toISOString()} [${role}] [${state}]${ticket ? ` #${ticket}` : ""} ${message}\n`;
      try {
        mkdirSync(join(root, ".factory/reports"), { recursive: true });
        appendFileSync(liveLog, line);
        appendFileSync(logFile(root, role), line);
      } catch {
        // Best-effort log; never interrupt work.
      }
      const cockpit = activeCockpit();
      if (!cockpit) return;
      const paneId = cockpit.panes[role];
      if (paneId) {
        probe(
          root,
          "herdr",
          "pane",
          "report-agent",
          paneId,
          "--source",
          "dark-factory",
          "--agent",
          role,
          "--state",
          state,
          "--message",
          message,
        );
      }
      probe(
        root,
        "herdr",
        "workspace",
        "report-metadata",
        cockpit.workspaceId,
        "--source",
        "dark-factory",
        "--token",
        `project=${project}`,
        "--token",
        `role=${role}`,
        "--token",
        `state=${state}`,
        ...(ticket ? ["--token", `ticket=${ticket}`] : []),
      );
    },
    log(role: Role, detail: string, ticket?: string) {
      const trimmed = detail.trim();
      if (!trimmed) return;
      const body =
        trimmed.length > 4000
          ? trimmed.slice(0, 4000) + "\n... (truncated)"
          : trimmed;
      try {
        mkdirSync(join(root, ".factory/reports"), { recursive: true });
        appendFileSync(
          logFile(root, role),
          `--- ${new Date().toISOString()} [${role}]${ticket ? ` #${ticket}` : ""} ---\n${body}\n`,
        );
      } catch {
        // Best-effort log; never interrupt work.
      }
    },
    stream(role: Role, chunk: string) {
      if (!chunk) return;
      try {
        mkdirSync(join(root, ".factory/reports"), { recursive: true });
        appendFileSync(logFile(root, role), chunk);
      } catch {
        // Best-effort stream; never interrupt work.
      }
    },
  };
}

export async function watchCockpit(
  root: string,
  target = "overview",
  once = false,
) {
  if (!cockpitTabs.includes(target as CockpitTab))
    throw Error(`Use ./factory watch [${cockpitTabs.join("|")}]`);
  const tab = target as CockpitTab;
  const file = logFile(root, tab);
  mkdirSync(join(root, ".factory/reports"), { recursive: true });
  if (!existsSync(file)) writeFileSync(file, "");

  console.log(
    `Dark Factory · ${basename(root)} · ${tab === "overview" ? "Live Overview" : `Agent: ${tab}`}`,
  );
  console.log("Press Ctrl+C to stop watching and return to your shell.\n");

  const initial = readFileSync(file, "utf8");
  let offset = Buffer.byteLength(initial, "utf8");
  if (initial.trim()) {
    const lines = initial.trimEnd().split("\n");
    console.log(lines.slice(-30).join("\n"));
  } else {
    console.log("Waiting for activity...");
  }
  if (once) return;

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      try {
        const size = statSync(file).size;
        if (size < offset) offset = 0;
        if (size === offset) return;
        const fd = openSync(file, "r");
        try {
          const buf = Buffer.alloc(size - offset);
          readSync(fd, buf, 0, buf.length, offset);
          offset = size;
          process.stdout.write(buf.toString("utf8"));
        } finally {
          closeSync(fd);
        }
      } catch {
        // Ignore transient read errors while rotating.
      }
    }, 100);
    const stop = () => {
      clearInterval(timer);
      resolve();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
}

export function showStatus(root: string) {
  const project = basename(root);
  const running = herdrRunning(root);
  const cockpit = loadCockpit(root);
  console.log(`Project: ${project}`);
  console.log(`Herdr server: ${running ? "running" : "not running"}`);
  if (cockpit && running) {
    console.log(`Workspace: ${cockpit.label} (${cockpit.workspaceId})`);
    try {
      const panes = herdrJson<{
        result: {
          panes: { pane_id: string; agent?: string; agent_status?: string }[];
        };
      }>(root, "pane", "list", "--workspace", cockpit.workspaceId).result.panes;
      for (const role of roles) {
        const paneId = cockpit.panes[role];
        const info = panes.find((p) => p.pane_id === paneId);
        console.log(
          `  ${role.padEnd(10)} ${info?.agent_status ?? "unknown"} (${paneId ?? "unlinked"})`,
        );
      }
    } catch {
      console.log(
        "Workspace not found in Herdr. Run ./factory cockpit to recreate it.",
      );
    }
  } else {
    console.log(
      "Run ./factory cockpit to open the project workspace in Herdr.",
    );
  }
  const liveLog = join(root, ".factory/reports/live.log");
  if (existsSync(liveLog)) {
    const lines = readFileSync(liveLog, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean);
    if (lines.length) {
      console.log("\nRecent activity:");
      for (const line of lines.slice(-6)) console.log("  " + line);
    }
  }
}

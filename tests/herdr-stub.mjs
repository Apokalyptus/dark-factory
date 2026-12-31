#!/usr/bin/env node
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const home = process.env.HOME || "/tmp";
const stateFile = join(home, "herdr-state.json");
const logFile = join(home, "herdr.log");
const args = process.argv.slice(2);
appendFileSync(logFile, args.join(" ") + "\n");

const load = () =>
  existsSync(stateFile)
    ? JSON.parse(readFileSync(stateFile, "utf8"))
    : { running: true, seq: 1, workspaces: [], tabs: [], panes: [] };
const save = (s) => writeFileSync(stateFile, JSON.stringify(s, null, 2));
const arg = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

const s = load();
const cmd = args.slice(0, 2).join(" ");

if (args[0] === "--version") {
  console.log("herdr 0.7.5-stub");
} else if (cmd === "status server") {
  console.log(
    s.running ? "status: running\nversion: 0.7.5" : "status: stopped",
  );
  if (!s.running) process.exit(1);
} else if (args.length === 0) {
  console.log("herdr interactive fallback");
} else if (cmd === "workspace list") {
  console.log(
    JSON.stringify({
      id: "cli:workspace:list",
      result: { type: "workspace_list", workspaces: s.workspaces },
    }),
  );
} else if (cmd === "workspace create") {
  const id = `w${s.seq++}`;
  const tabId = `${id}:t1`;
  const paneId = `${id}:p1`;
  const ws = { workspace_id: id, label: arg("--label") || "ws" };
  const tab = { tab_id: tabId, workspace_id: id, label: "shell" };
  const pane = {
    pane_id: paneId,
    tab_id: tabId,
    workspace_id: id,
    agent_status: "unknown",
  };
  s.workspaces.push(ws);
  s.tabs.push(tab);
  s.panes.push(pane);
  save(s);
  console.log(
    JSON.stringify({
      id: "cli:workspace:create",
      result: {
        type: "workspace_created",
        workspace: ws,
        tab,
        root_pane: pane,
      },
    }),
  );
} else if (cmd === "workspace focus" || cmd === "workspace report-metadata") {
  if (!args[2] || args[2].startsWith("-")) {
    process.stderr.write(`unknown option: ${args[3] ?? ""}\n`);
    process.exit(2);
  }
  console.log(JSON.stringify({ id: "cli:ok", result: { type: "ok" } }));
} else if (cmd === "tab list") {
  const wsId = arg("--workspace");
  console.log(
    JSON.stringify({
      id: "cli:tab:list",
      result: {
        type: "tab_list",
        tabs: s.tabs.filter((t) => !wsId || t.workspace_id === wsId),
      },
    }),
  );
} else if (cmd === "tab create") {
  const wsId = arg("--workspace");
  const n = s.seq++;
  const tab = {
    tab_id: `${wsId}:t${n}`,
    workspace_id: wsId,
    label: arg("--label") || "tab",
  };
  const pane = {
    pane_id: `${wsId}:p${n}`,
    tab_id: tab.tab_id,
    workspace_id: wsId,
    agent_status: "unknown",
  };
  s.tabs.push(tab);
  s.panes.push(pane);
  save(s);
  console.log(
    JSON.stringify({
      id: "cli:tab:create",
      result: { type: "tab_created", tab, root_pane: pane },
    }),
  );
} else if (cmd === "tab rename") {
  const tab = s.tabs.find((t) => t.tab_id === args[2]);
  if (tab) tab.label = args[3];
  save(s);
  console.log(
    JSON.stringify({ id: "cli:tab:rename", result: { type: "tab_info", tab } }),
  );
} else if (cmd === "pane list") {
  const wsId = arg("--workspace");
  console.log(
    JSON.stringify({
      id: "cli:pane:list",
      result: {
        type: "pane_list",
        panes: s.panes.filter((p) => !wsId || p.workspace_id === wsId),
      },
    }),
  );
} else if (cmd === "pane process-info") {
  const paneId = arg("--pane");
  const pane = s.panes.find((p) => p.pane_id === paneId);
  const busy = pane?.busy;
  console.log(
    JSON.stringify({
      id: "cli:pane:process_info",
      result: {
        type: "pane_process_info",
        process_info: {
          pane_id: paneId,
          shell_pid: 100,
          foreground_processes: busy
            ? [
                { pid: 100, name: "bash" },
                { pid: 200, name: "node" },
              ]
            : [{ pid: 100, name: "bash" }],
        },
      },
    }),
  );
} else if (cmd === "pane run") {
  const paneId = args[2];
  if (!paneId || paneId.startsWith("-")) {
    process.stderr.write(`unknown option: ${args[2] ?? ""}\n`);
    process.exit(2);
  }
  const pane = s.panes.find((p) => p.pane_id === paneId);
  if (pane) pane.busy = true;
  save(s);
  console.log(JSON.stringify({ id: "cli:pane:run", result: { type: "ok" } }));
} else if (cmd === "pane report-agent") {
  const paneId = args[2];
  if (!paneId || paneId.startsWith("-")) {
    process.stderr.write(`unknown option: ${args[3] ?? ""}\n`);
    process.exit(2);
  }
  const pane = s.panes.find((p) => p.pane_id === paneId);
  if (pane) {
    pane.agent = arg("--agent");
    pane.agent_status = arg("--state");
  }
  save(s);
  console.log(
    JSON.stringify({ id: "cli:pane:report-agent", result: { type: "ok" } }),
  );
} else {
  process.stderr.write(`Unexpected herdr args: ${args.join(" ")}\n`);
  process.exit(2);
}

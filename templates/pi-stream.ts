import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

function formatArgs(args: unknown): string {
  if (!args || typeof args !== "object") return "";
  const rec = args as Record<string, unknown>;
  for (const key of ["path", "pattern", "command", "query", "url"]) {
    if (typeof rec[key] === "string" && rec[key]) {
      const val = rec[key] as string;
      return val.length > 120 ? val.slice(0, 120) + "…" : val;
    }
  }
  const s = JSON.stringify(rec);
  return s.length > 120 ? s.slice(0, 120) + "…" : s;
}

export function runPiStream(
  dir: string,
  args: string[],
  timeout: number,
  write: (chunk: string) => void,
  command: string[] = ["pi"],
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      command[0],
      [...command.slice(1), "--mode", "json", ...args],
      {
        cwd: dir,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const decoder = new StringDecoder("utf8");
    let buffer = "";
    let rawStdout = "";
    let stderr = "";
    let sawEvent = false;
    let finalText = "";
    let inThinking = false;
    let timedOut = false;
    let failed = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeout);

    function handleLine(rawLine: string) {
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (!line) return;
      let ev: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line);
        if (
          !parsed ||
          typeof parsed !== "object" ||
          typeof parsed.type !== "string"
        )
          return;
        ev = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = ev.type as string;
      if (
        type === "session" ||
        type === "agent_start" ||
        type === "turn_start" ||
        type === "message_start" ||
        type === "message_update" ||
        type === "message_end" ||
        type === "tool_execution_start" ||
        type === "tool_execution_end"
      ) {
        sawEvent = true;
      }

      if (type === "message_update") {
        const ame = ev.assistantMessageEvent as
          Record<string, unknown> | undefined;
        if (!ame || typeof ame.type !== "string") return;
        if (ame.type === "thinking_start") {
          inThinking = true;
          write("\n\x1b[2;3m💭 ");
        } else if (
          ame.type === "thinking_delta" &&
          typeof ame.delta === "string"
        ) {
          write(ame.delta);
        } else if (ame.type === "thinking_end") {
          if (inThinking) {
            write("\x1b[0m\n");
            inThinking = false;
          }
        } else if (ame.type === "text_start") {
          if (inThinking) {
            write("\x1b[0m\n");
            inThinking = false;
          }
          write("\n");
        } else if (ame.type === "text_delta" && typeof ame.delta === "string") {
          write(ame.delta);
        } else if (ame.type === "text_end") {
          write("\n");
        }
      } else if (type === "tool_execution_start") {
        if (inThinking) {
          write("\x1b[0m\n");
          inThinking = false;
        }
        const name = String(ev.toolName ?? "tool");
        const detail = formatArgs(ev.args);
        write(
          `\n\x1b[36m▶ ${name}\x1b[0m${detail ? ` \x1b[2m${detail}\x1b[0m` : ""}\n`,
        );
      } else if (type === "tool_execution_end") {
        const name = String(ev.toolName ?? "tool");
        const isError = Boolean(ev.isError);
        const ms =
          typeof ev.durationMs === "number"
            ? ` (${Math.round(ev.durationMs)}ms)`
            : "";
        write(
          `\x1b[${isError ? "31" : "32"}m${isError ? "✗" : "✓"} ${name}\x1b[0m\x1b[2m${ms}\x1b[0m\n`,
        );
      } else if (type === "message_end") {
        if (inThinking) {
          write("\x1b[0m\n");
          inThinking = false;
        }
        const msg = ev.message as Record<string, unknown> | undefined;
        if (msg?.role === "assistant") {
          failed =
            msg.stopReason === "error" ||
            msg.stopReason === "aborted" ||
            msg.stopReason === "length";
          const content = msg.content;
          if (Array.isArray(content)) {
            const text = content
              .filter(
                (b): b is { type: string; text: string } =>
                  !!b &&
                  typeof b === "object" &&
                  (b as Record<string, unknown>).type === "text" &&
                  typeof (b as Record<string, unknown>).text === "string",
              )
              .map((b) => b.text)
              .join("");
            if (text) finalText = text.trim();
          } else if (typeof content === "string" && content.trim()) {
            finalText = content.trim();
          }
          const usage = msg.usage as Record<string, unknown> | undefined;
          const totalTokens =
            typeof usage?.totalTokens === "number" ? usage.totalTokens : 0;
          const costObj = usage?.cost as Record<string, unknown> | undefined;
          const totalCost =
            typeof costObj?.total === "number" ? costObj.total : 0;
          if (totalTokens > 0) {
            const costStr =
              totalCost > 0 ? `, cost: $${totalCost.toFixed(4)}` : "";
            write(`\x1b[2m[tokens: ${totalTokens}${costStr}]\x1b[0m\n`);
          }
        }
      }
    }

    child.stdout.on("data", (chunk: Buffer) => {
      const text = decoder.write(chunk);
      if (!sawEvent && rawStdout.length < 8 * 1024 * 1024) rawStdout += text;
      buffer += text;
      let idx: number;
      while ((idx = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        handleLine(line);
      }
    });

    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-2000);
    });

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(Error(`pi failed: ${err.message}`));
    });

    child.on("close", (code, signal) => {
      clearTimeout(timer);
      const tail = decoder.end();
      if (tail) {
        if (!sawEvent) rawStdout += tail;
        buffer += tail;
      }
      if (buffer) handleLine(buffer);
      if (inThinking) write("\x1b[0m\n");
      if (timedOut) return reject(Error("pi failed: Job time limit reached"));
      if (code !== 0)
        return reject(
          Error(
            `pi failed: ${stderr.trim() || rawStdout.slice(-1500).trim() || signal || code}`,
          ),
        );
      if (failed)
        return reject(
          Error(
            "Pi did not finish its response. Check provider access and output limits.",
          ),
        );
      resolve(sawEvent ? finalText : rawStdout.trim());
    });
  });
}

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exec } from "./commands.ts";

export type ReviewContext = {
  prompt: string;
  files: string[];
  diffBytes: number;
  promptBytes: number;
};

const MAX_PROMPT_BYTES = 24_000;
const MAX_FILE_BYTES = 4_000;
const MAX_HEADER_BYTES = 8_000;

function excerpt(text: string, limit: number) {
  if (Buffer.byteLength(text) <= limit) return text;
  const suffix =
    "\n[... truncated; read the file for the complete content ...]";
  let end = Math.max(0, text.length - 1);
  while (end > 0 && Buffer.byteLength(text.slice(0, end) + suffix) > limit)
    end--;
  return text.slice(0, end) + suffix;
}

/**
 * Give reviewers a small map, not an unbounded inline diff. They retain read
 * tools and must inspect the actual files and test evidence themselves.
 * The complete diff remains available to the coordinator for its gates.
 */
export function reviewContext(
  dir: string,
  ticket: string,
  evidenceCases: unknown,
  diff: string,
): ReviewContext {
  const names = exec(
    dir,
    "git",
    ["diff", "--cached", "--name-only", "-z"],
    60_000,
    true,
  )
    .split("\0")
    .filter(Boolean);
  const stat = exec(dir, "git", [
    "diff",
    "--cached",
    "--stat",
    "--no-ext-diff",
  ]);
  const files = names.slice(0, 40).map((name) => {
    let content = "";
    try {
      content = readFileSync(join(dir, name), "utf8");
    } catch {
      content = "[unavailable; inspect with read tools]";
    }
    return { name, content: excerpt(content, MAX_FILE_BYTES) };
  });
  const header = excerpt(
    [
      "Review the actual staged implementation and tests; do not rely only on this summary.",
      "Use read/grep/find/ls to inspect the cited files and relevant surrounding code.",
      "Verify each acceptance criterion has a real behavioral test and that the implementation satisfies it.",
      "Reject missing coverage, unrelated or vacuous assertions and simulated test output.",
      "Reply with exactly APPROVED or concise, actionable rejection reasons.",
      `Ticket:\n${excerpt(ticket, 5_000)}`,
      `Evidence cases:\n${excerpt(JSON.stringify(evidenceCases), 2_000)}`,
      `Changed files (${names.length}); full diff is ${Buffer.byteLength(diff)} bytes:\n${excerpt(stat, 1_000)}`,
    ].join("\n\n"),
    MAX_HEADER_BYTES,
  );
  let prompt = header;
  for (const file of files) {
    const section = `\n\n--- FILE: ${file.name} ---\n${file.content}`;
    if (Buffer.byteLength(prompt + section) > MAX_PROMPT_BYTES) {
      prompt += `\n\n[... additional files omitted from prompt; inspect them with read tools ...]`;
      break;
    }
    prompt += section;
  }
  const boundedPrompt = excerpt(prompt, MAX_PROMPT_BYTES);
  return {
    prompt: boundedPrompt,
    files: names,
    diffBytes: Buffer.byteLength(diff),
    promptBytes: Buffer.byteLength(boundedPrompt),
  };
}

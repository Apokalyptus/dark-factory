import { z } from "zod";

const patch = z.object({
  files: z
    .array(
      z.object({
        path: z.string().regex(/^[^\r\n\t]+$/),
        content: z.string(),
      }),
    )
    .min(1)
    .max(40),
});

// Preserve formatting outside strings and never reinterpret an existing escape.
function escapeWhitespace(raw: string) {
  let quoted = false,
    start = 0,
    out = "";
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted && c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (quoted && (c === "\n" || c === "\r" || c === "\t")) {
      out += raw.slice(start, i) + JSON.stringify(c).slice(1, -1);
      start = i + 1;
    }
  }
  return out + raw.slice(start);
}

export function developerPatch(raw: string) {
  let value: unknown,
    repaired = false;
  try {
    value = JSON.parse(raw);
  } catch {
    try {
      value = JSON.parse(escapeWhitespace(raw));
      repaired = true;
    } catch {
      return;
    }
  }
  const parsed = patch.safeParse(value);
  if (parsed.success) return { files: parsed.data.files, repaired };
}

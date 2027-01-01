import { stripVTControlCharacters } from "node:util";

// Keep each stream bounded independently so warnings never displace a TAP failure.
// A Pi prompt is a single OS argument, not a place for a multi-MB runner log.
export function diagnosticExcerpt(output: string) {
  const text = stripVTControlCharacters(output).replaceAll("\0", "�").trim();
  if (text.length <= 8000) return text;
  const marker =
    /^(?:[ \t]*(?:not ok\b|[✖×]|FAIL(?:ED)?\b|--- FAIL:|(?:\w*Error|error):|Traceback \()|_+ .+ _+$)/gim;
  const excerpts: string[] = [];
  let end = 0;
  for (const match of text.matchAll(marker)) {
    if (match.index < end) continue;
    const start = Math.max(0, match.index - 200);
    end = match.index + 1800;
    excerpts.push(text.slice(start, end));
    if (excerpts.length === 3) break;
  }
  const gap = "\n[... omitted; see local report ...]\n";
  if (!excerpts.length) return text.slice(0, 3800) + gap + text.slice(-3800);
  if (end < text.length)
    excerpts.push(text.slice(Math.max(end, text.length - 1500)));
  return gap + excerpts.join(gap);
}

// Turns plain resume text into blocks (name, contact, headings, dated lines, bullets).
// Same rules as web/src/resumeFormat.ts, so the PDF looks like the on-screen preview.
export type Block =
  | { kind: "name"; text: string }
  | { kind: "contact"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "entry"; left: string; right: string }
  | { kind: "bullets"; items: string[] };

const BULLET = /^[•●▪◦\-*–]\s*/;
const MONTH = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
const DATE = `(?:${MONTH}\\s+\\d{4}|\\d{4})`;
const DATED = new RegExp(`^(.+?)\\s+(${DATE}(?:\\s*[–—-]\\s*(?:${DATE}|present|current|now))?)$`, "i");
const isHeading = (line: string) => line.length <= 40 && /[A-Z]/.test(line) && line === line.toUpperCase();

export function resumeBlocks(text: string): Block[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const blocks: Block[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length) blocks.push({ kind: "bullets", items: bullets });
    bullets = [];
  };
  lines.forEach((line, i) => {
    if (BULLET.test(line)) {
      bullets.push(line.replace(BULLET, ""));
      return;
    }
    flush();
    if (i === 0) blocks.push({ kind: "name", text: line });
    else if (i <= 2 && blocks.length <= 2 && !isHeading(line)) blocks.push({ kind: "contact", text: line });
    else if (isHeading(line)) blocks.push({ kind: "heading", text: line });
    else {
      const dated = line.length < 120 && !/[.!?]$/.test(line) ? line.match(DATED) : null;
      if (dated && !/^\d{4}$/.test(dated[2])) blocks.push({ kind: "entry", left: dated[1].replace(/[,|·–-]\s*$/, "").trim(), right: dated[2] });
      else blocks.push({ kind: "para", text: line });
    }
  });
  flush();
  return blocks;
}

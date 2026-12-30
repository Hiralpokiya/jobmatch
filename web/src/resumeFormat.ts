// Turns plain resume text into blocks: name, contact lines, section headings, paragraphs, bullet lists.
// Used by the on-screen preview and by the printable PDF, so both look the same.
export type Block =
  | { kind: "name"; text: string }
  | { kind: "contact"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "entry"; left: string; right: string } // "Acme Inc        Jan 2024 – Present"
  | { kind: "bullets"; items: string[] };

const BULLET = /^[•●▪◦\-*–]\s*/;
// A line that ends with a date or date range: company/school on the left, dates on the right.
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
      // a lone year ("... in 2024") is too likely to be part of a sentence
      if (dated && !/^\d{4}$/.test(dated[2])) blocks.push({ kind: "entry", left: dated[1].replace(/[,|·–-]\s*$/, "").trim(), right: dated[2] });
      else blocks.push({ kind: "para", text: line });
    }
  });
  flush();
  return blocks;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// "**40%**" -> bold, for the print page (after escaping).
const boldHtml = (escaped: string) => escaped.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
const strip = (s: string) => s.replace(/\*\*/g, "");

// Splits "Cut time by **40%**" into normal and bold pieces, for the on-screen preview.
export function boldParts(text: string): { text: string; bold: boolean }[] {
  return text.split(/\*\*(.+?)\*\*/g).map((t, i) => ({ text: t, bold: i % 2 === 1 })).filter((p) => p.text);
}

// Puts accepted bullet suggestions into the resume text (each original bullet line replaced).
export function applyBullets(text: string, accepted: { original: string; improved: string }[]): string {
  const norm = (s: string) => s.toLowerCase().replace(/\*\*/g, "").replace(/[^a-z0-9%+#.]+/g, " ").trim();
  const BUL = /^\s*[•●▪◦\-*–]\s*/;
  const lines = text.split("\n");
  for (const a of accepted) {
    const i = lines.findIndex((l) => BUL.test(l) && norm(l.replace(BUL, "")) === norm(a.original));
    if (i >= 0) lines[i] = `${lines[i].match(BUL)?.[0] ?? "• "}${a.improved}`;
  }
  return lines.join("\n");
}

// Opens a print-ready page; in the print dialog choose "Save as PDF".
export function printResume(text: string, title: string): boolean {
  const body = resumeBlocks(text)
    .map((b) => {
      switch (b.kind) {
        case "name": return `<h1>${escapeHtml(strip(b.text))}</h1>`;
        case "contact": return `<p class="contact">${escapeHtml(strip(b.text))}</p>`;
        case "heading": return `<h2>${escapeHtml(strip(b.text))}</h2>`;
        case "para": return `<p>${boldHtml(escapeHtml(b.text))}</p>`;
        case "entry": return `<div class="entry"><b>${escapeHtml(strip(b.left))}</b><span>${escapeHtml(strip(b.right))}</span></div>`;
        case "bullets": return `<ul>${b.items.map((i) => `<li>${boldHtml(escapeHtml(i))}</li>`).join("")}</ul>`;
      }
    })
    .join("\n");
  const win = window.open("", "_blank");
  if (!win) return false; // pop-up blocked
  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
  @page { size: letter; margin: 0.5in 0.6in; }
  body { font: 10.5pt/1.4 Helvetica, Arial, sans-serif; color: #111; margin: 0; }
  h1 { font-size: 20pt; margin: 0 0 2px; letter-spacing: .02em; }
  .contact { margin: 0; color: #333; font-size: 9.5pt; }
  h2 { font-size: 10pt; letter-spacing: .08em; margin: 12px 0 4px; padding-bottom: 2px; border-bottom: 1px solid #999; }
  p { margin: 2px 0; }
  .entry { display: flex; justify-content: space-between; gap: 12px; margin: 8px 0 1px; }
  .entry span { white-space: nowrap; color: #333; }
  ul { margin: 2px 0 6px; padding-left: 16px; }
  li { margin: 1px 0; }
</style></head><body>${body}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}

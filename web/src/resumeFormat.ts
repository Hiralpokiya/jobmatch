// Turns plain resume text into blocks: name, contact lines, section headings, paragraphs, bullet lists.
// Used by the on-screen preview and by the printable PDF, so both look the same.
export type Block =
  | { kind: "name"; text: string }
  | { kind: "contact"; text: string }
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "bullets"; items: string[] };

const BULLET = /^[•●▪◦\-*–]\s*/;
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
    else blocks.push({ kind: "para", text: line });
  });
  flush();
  return blocks;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Opens a print-ready page; in the print dialog choose "Save as PDF".
export function printResume(text: string, title: string): boolean {
  const body = resumeBlocks(text)
    .map((b) => {
      switch (b.kind) {
        case "name": return `<h1>${escapeHtml(b.text)}</h1>`;
        case "contact": return `<p class="contact">${escapeHtml(b.text)}</p>`;
        case "heading": return `<h2>${escapeHtml(b.text)}</h2>`;
        case "para": return `<p>${escapeHtml(b.text)}</p>`;
        case "bullets": return `<ul>${b.items.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul>`;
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
  ul { margin: 2px 0 6px; padding-left: 16px; }
  li { margin: 1px 0; }
</style></head><body>${body}</body></html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}

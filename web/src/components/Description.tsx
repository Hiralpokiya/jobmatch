// Shows a job description with structure: headings, paragraphs and bullet lists.
// Job boards send plain text; we guess headings from short lines that don't end like a sentence.
type Block = { kind: "heading" | "para"; text: string } | { kind: "list"; items: string[] };

const BULLET = /^[•●▪◦\-*–]\s+/;
function looksLikeHeading(line: string, next: string | undefined) {
  if (line.length > 70 || BULLET.test(line)) return false;
  if (/[.!?,;]$/.test(line)) return false;       // ends like a sentence
  if (!next) return false;                       // last line: just text
  return /:$/.test(line) || /^[A-Z0-9]/.test(line);
}

function toBlocks(text: string): Block[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const blocks: Block[] = [];
  lines.forEach((line, i) => {
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, "");
      const last = blocks[blocks.length - 1];
      if (last?.kind === "list") last.items.push(item);
      else blocks.push({ kind: "list", items: [item] });
    } else if (looksLikeHeading(line, lines[i + 1])) {
      blocks.push({ kind: "heading", text: line.replace(/:$/, "") });
    } else {
      blocks.push({ kind: "para", text: line });
    }
  });
  return blocks;
}

export function Description({ text }: { text: string }) {
  if (!text.trim()) return <p className="muted">This posting has no description.</p>;
  return (
    <div className="description">
      {toBlocks(text).map((b, i) =>
        b.kind === "heading" ? <h3 key={i}>{b.text}</h3>
        : b.kind === "list" ? <ul key={i}>{b.items.map((item, j) => <li key={j}>{item}</li>)}</ul>
        : <p key={i}>{b.text}</p>,
      )}
    </div>
  );
}

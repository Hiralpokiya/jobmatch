// PDFs break long sentences into separate lines wherever the page wrapped them:
//   "...data pipelines with React,"
//   "TypeScript, Node.js..."
// This joins those wrapped lines back together, while keeping real line breaks
// (headings, bullets, job titles, dates) where they are.

const BULLET = /^[•●▪◦\-*–]\s/;
// ALL CAPS line like "SUMMARY" or "TECHNICAL SKILLS"
const isHeading = (line: string) => line.length <= 40 && /[A-Z]/.test(line) && line === line.toUpperCase();
// Words a line can't really end on: if it does, the sentence continues on the next line.
const DANGLING = /(,|\b(and|or|the|a|an|of|to|for|with|in|on|by|from|into|using|before|after|its|their|are|is|was|were|that|which)|&|\/|-)$/i;

function shouldJoin(prev: string, next: string): boolean {
  if (!prev || !next) return false;
  if (BULLET.test(next) || isHeading(next) || isHeading(prev)) return false;
  if (/[.!?:]$/.test(prev)) return false;              // previous sentence finished
  if (/^[a-z(]/.test(next)) return true;                // "...changes are" + "merged."
  return DANGLING.test(prev);                           // "...with React," + "TypeScript, ..."
}

export function reflowResume(text: string): string {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const out: string[] = [];
  for (const line of lines) {
    const last = out.length - 1;
    if (last >= 0 && shouldJoin(out[last], line)) {
      out[last] = out[last].endsWith("-") ? out[last].slice(0, -1) + line : `${out[last]} ${line}`;
    } else {
      out.push(line);
    }
  }
  // collapse 3+ blank lines into one blank line
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

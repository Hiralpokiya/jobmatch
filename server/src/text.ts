// Small helpers shared by the adapters.

const ENTITIES: Record<string, string> = {
  "&lt;": "<", "&gt;": ">", "&amp;": "&", "&quot;": '"', "&#39;": "'", "&nbsp;": " ",
};

export function unescapeHtml(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m);
}

// Greenhouse sends HTML that is itself escaped once (&lt;p&gt;), so unescape, strip tags, unescape again.
export function htmlToText(raw: string | null | undefined): string {
  if (!raw) return "";
  const html = unescapeHtml(raw);
  const noTags = html.replace(/<[^>]+>/g, " ");
  return unescapeHtml(noTags).replace(/\s+/g, " ").trim();
}

export function looksRemote(...parts: (string | null | undefined)[]): boolean {
  return parts.some((p) => !!p && p.toLowerCase().includes("remote"));
}

// Like htmlToText, but keeps the shape of the posting: paragraphs and headings on their own lines,
// list items as "• " bullets. Used for job descriptions so the job page is readable.
export function htmlToReadableText(raw: string | null | undefined): string {
  if (!raw) return "";
  const html = unescapeHtml(raw)
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n• ")
    .replace(/<\s*\/?\s*(p|div|ul|ol|li|h[1-6]|tr|section|article|header|footer)\b[^>]*>/gi, "\n")
    .replace(/<\s*\/?\s*(b|strong|i|em|u|span|a|font|small|sup|sub)\b[^>]*>/gi, "") // inline tags: no extra space
    .replace(/<[^>]+>/g, " ");
  return unescapeHtml(html)
    .split("\n")
    .map((line) => line.replace(/[ \t\u00a0]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n") // at most one blank line in a row
    .replace(/^• *$/gm, "")     // empty bullets
    .trim();
}

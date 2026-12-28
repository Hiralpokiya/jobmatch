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

// Job descriptions are the biggest thing the server keeps in memory. JavaScript stores a string with
// 2 bytes per letter as soon as it has one character outside Latin-1, and job posts are full of curly
// quotes and long dashes. Swapping those for plain ones (and capping the length) halves the memory.
const PLAIN: Record<string, string> = {
  "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u2032": "'",
  "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u2033": '"',
  "\u2010": "-", "\u2011": "-", "\u2012": "-", "\u2013": "-", "\u2014": "-", "\u2015": "-", "\u2212": "-",
  "\u2022": "-", "\u25cf": "-", "\u25aa": "-", "\u2023": "-", "\u2043": "-",
  "\u2026": "...", "\u00a0": " ", "\u2002": " ", "\u2003": " ", "\u2009": " ", "\u200a": " ", "\u202f": " ",
  "\u200b": "", "\u200c": "", "\u200d": "", "\ufeff": "", "\u2122": "(TM)",
};
const FANCY = new RegExp(`[${Object.keys(PLAIN).join("")}]`, "g");
const LATIN1 = /^[\x00-\xff]*$/;
export function compactText(text: string, max = 12_000): string {
  const plain = (text.length > max ? text.slice(0, max) : text).replace(FANCY, (c) => PLAIN[c] ?? c);
  // Rebuild as a 1-byte string when every character fits (V8 keeps the 2-byte form otherwise).
  return LATIN1.test(plain) ? Buffer.from(plain, "latin1").toString("latin1") : plain;
}

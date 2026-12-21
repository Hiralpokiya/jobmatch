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

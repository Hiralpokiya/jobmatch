// Reading one email inside JobMatch.
// Safety: the email's HTML is shown in a sandboxed frame. It can't run scripts, can't read this page
// or your sign-in, and remote images (often used to track when you open an email) are blocked
// until you click "Show images". Links open in a new tab.
import { useEffect, useMemo, useState } from "react";
import { fetchEmailMessage, type FullEmail } from "../api";
import { EMAIL_CATEGORY_LABELS, STATUS_LABELS, type InboxEmail } from "../types";

interface Props {
  email: InboxEmail;
  onBack: () => void;
  onUndo?: () => void;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// Cleans the email before it's shown. DOMParser builds an inert copy (nothing runs, nothing loads),
// so we can remove anything active: scripts, frames, forms, on* handlers, javascript: links, and,
// until you click "Show images", every remote image (img src/srcset, CSS backgrounds).
// Browsers fetch images very early, so blocking them in the frame alone isn't enough: they must not be in the HTML.
export function cleanEmailHtml(html: string, showImages: boolean): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, iframe, frame, object, embed, form, link, meta, base, applet").forEach((el) => el.remove());
  const remote = /^\s*(https?:)?\/\//i;
  for (const el of Array.from(doc.body.querySelectorAll("*"))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if ((name === "href" || name === "src" || name === "action") && /^\s*(javascript|vbscript):/i.test(attr.value)) el.removeAttribute(attr.name);
      else if (!showImages && name === "style" && /url\(\s*['"]?\s*(https?:)?\/\//i.test(attr.value)) el.setAttribute("style", attr.value.replace(/url\([^)]*\)/gi, "none"));
      else if (!showImages && name === "background" && remote.test(attr.value)) el.removeAttribute(attr.name);
    }
    if (!showImages && el.tagName === "IMG") {
      if (remote.test(el.getAttribute("src") ?? "")) el.removeAttribute("src");
      el.removeAttribute("srcset");
    }
  }
  if (!showImages) doc.querySelectorAll("style").forEach((st) => { st.textContent = (st.textContent ?? "").replace(/url\(\s*['"]?\s*(https?:)?\/\/[^)]*\)/gi, "none"); });
  return doc.body.innerHTML;
}

// The page shown inside the frame. Second lock: its Content-Security-Policy allows no scripts at all,
// and images only if you allowed them.
function framePage(message: FullEmail, showImages: boolean): string {
  const csp = `default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data: cid:${showImages ? " https: http:" : ""}`;
  const body = (message.html !== null ? cleanEmailHtml(message.html, showImages) : null)
    ?? `<pre style="white-space:pre-wrap;font:14px/1.6 Inter,system-ui,sans-serif;margin:0">${escape(message.text ?? "(This email has no text.)")}</pre>`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><base target="_blank">
<style>body{margin:16px;font:14px/1.6 Inter,system-ui,-apple-system,sans-serif;color:#17181a;overflow-wrap:anywhere}img{max-width:100%;height:auto}img:not([src]){display:none}table{max-width:100%}</style>
</head><body>${body}</body></html>`;
}

export function EmailReader({ email, onBack, onUndo }: Props) {
  const [message, setMessage] = useState<FullEmail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showImages, setShowImages] = useState(false);

  useEffect(() => {
    setMessage(null);
    setError(null);
    setShowImages(false);
    fetchEmailMessage(email.id).then(setMessage).catch((err) => setError((err as Error).message));
  }, [email.id]);

  const hasRemoteImages = useMemo(() => !!message?.html && /<img[^>]+src=["']?https?:/i.test(message.html), [message]);
  const page = useMemo(() => (message ? framePage(message, showImages) : ""), [message, showImages]);
  const when = message?.date ? new Date(message.date) : new Date(email.receivedAt);

  return (
    <article className="reader" aria-labelledby="reader-subject">
      <div className="reader-bar">
        <button type="button" className="btn btn-small" onClick={onBack}>← Back to Inbox</button>
        {message && <a className="link-quiet" href={message.gmailLink} target="_blank" rel="noreferrer">Open in Gmail to reply ↗</a>}
      </div>

      <header className="reader-head">
        <h2 id="reader-subject">{message?.subject || email.subject || "(no subject)"}</h2>
        <div className="reader-meta">
          <span><b>{email.fromName}</b> <span className="muted">&lt;{email.fromEmail}&gt;</span></span>
          <span className="muted">{isNaN(when.getTime()) ? "" : when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
        </div>
        <span className={`mail-tag tag-${email.category}`}>{EMAIL_CATEGORY_LABELS[email.category]}</span>
        {email.statusChange && email.application && (
          <p className="mail-link moved reader-moved">
            <span>Moved <b>{email.application.company}</b> · {email.application.title} from {STATUS_LABELS[email.statusChange.from]} to <b>{STATUS_LABELS[email.statusChange.to]}</b></span>
            {onUndo && <button type="button" className="link-button" onClick={onUndo}>Undo</button>}
          </p>
        )}
      </header>

      {error && <div className="error">{error}</div>}
      {!message && !error && <div className="state">Loading the email from Gmail…</div>}
      {message && (
        <>
          {hasRemoteImages && !showImages && (
            <div className="reader-images">
              <span>Images are hidden to protect your privacy (they can tell the sender you opened this).</span>
              <button type="button" className="link-button" onClick={() => setShowImages(true)}>Show images</button>
            </div>
          )}
          {message.attachments.length > 0 && (
            <p className="reader-attachments muted">
              📎 {message.attachments.join(", ")} · <a href={message.gmailLink} target="_blank" rel="noreferrer">open in Gmail to download</a>
            </p>
          )}
          <iframe
            className="reader-frame"
            title={`Email: ${message.subject}`}
            sandbox="allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
            srcDoc={page}
          />
        </>
      )}
    </article>
  );
}

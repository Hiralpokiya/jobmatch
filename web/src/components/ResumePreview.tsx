// Shows resume text the way a resume looks: name on top, section headings, bullet lists.
// It only reads the plain text; nothing here changes what's saved.
import { boldParts, resumeBlocks } from "../resumeFormat";

// Text with **bold** parts shown in bold.
export function Rich({ text }: { text: string }) {
  return <>{boldParts(text).map((p, i) => (p.bold ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>))}</>;
}

export function ResumePreview({ text }: { text: string }) {
  return (
    <article className="resume-preview">
      {resumeBlocks(text).map((b, i) => {
        switch (b.kind) {
          case "name": return <h2 key={i} className="rp-name">{b.text.replace(/\*\*/g, "")}</h2>;
          case "contact": return <p key={i} className="rp-contact">{b.text}</p>;
          case "heading": return <h3 key={i} className="rp-heading">{b.text}</h3>;
          case "para": return <p key={i}><Rich text={b.text} /></p>;
          case "entry": return <div key={i} className="rp-entry"><b>{b.left}</b><span>{b.right}</span></div>;
          case "bullets": return <ul key={i}>{b.items.map((item, j) => <li key={j}><Rich text={item} /></li>)}</ul>;
        }
      })}
    </article>
  );
}

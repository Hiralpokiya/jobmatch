// Shows resume text the way a resume looks: name on top, section headings, bullet lists.
// It only reads the plain text; nothing here changes what's saved.
import { resumeBlocks } from "../resumeFormat";

export function ResumePreview({ text }: { text: string }) {
  return (
    <article className="resume-preview">
      {resumeBlocks(text).map((b, i) => {
        switch (b.kind) {
          case "name": return <h2 key={i} className="rp-name">{b.text}</h2>;
          case "contact": return <p key={i} className="rp-contact">{b.text}</p>;
          case "heading": return <h3 key={i} className="rp-heading">{b.text}</h3>;
          case "para": return <p key={i}>{b.text}</p>;
          case "entry": return <div key={i} className="rp-entry"><b>{b.left}</b><span>{b.right}</span></div>;
          case "bullets": return <ul key={i}>{b.items.map((item, j) => <li key={j}>{item}</li>)}</ul>;
        }
      })}
    </article>
  );
}

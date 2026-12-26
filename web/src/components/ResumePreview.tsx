// Shows resume text the way a resume looks: name on top, section headings, bullet lists.
// It only reads the plain text; nothing here changes what's saved.
import type { ReactNode } from "react";

const BULLET = /^[•●▪◦\-*–]\s*/;
const isHeading = (line: string) => line.length <= 40 && /[A-Z]/.test(line) && line === line.toUpperCase();

export function ResumePreview({ text }: { text: string }) {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];

  // Bullets that sit next to each other become one <ul>.
  const flushBullets = () => {
    if (bullets.length) {
      blocks.push(<ul key={`ul-${blocks.length}`}>{bullets.map((b, i) => <li key={i}>{b}</li>)}</ul>);
      bullets = [];
    }
  };

  lines.forEach((line, i) => {
    if (BULLET.test(line)) {
      bullets.push(line.replace(BULLET, ""));
      return;
    }
    flushBullets();
    if (i === 0) blocks.push(<h2 key={i} className="rp-name">{line}</h2>);
    else if (i <= 2 && blocks.length <= 2) blocks.push(<p key={i} className="rp-contact">{line}</p>);
    else if (isHeading(line)) blocks.push(<h3 key={i} className="rp-heading">{line}</h3>);
    else blocks.push(<p key={i}>{line}</p>);
  });
  flushBullets();

  return <article className="resume-preview">{blocks}</article>;
}

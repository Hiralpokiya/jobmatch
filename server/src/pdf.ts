// Makes a one-column, ATS-friendly PDF from resume text (real text, standard fonts, no images or tables).
import PDFDocument from "pdfkit";
import { resumeBlocks } from "./resumeBlocks.js";

export function resumePdf(text: string, title: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margins: { top: 40, bottom: 40, left: 46, right: 46 }, info: { Title: title } });
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const left = doc.page.margins.left;
    // PDF standard fonts can't draw some characters (like "•" in every viewer); swap them for safe ones.
    const safe = (s: string) => s.replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"');
    const bare = (s: string) => safe(s).replace(/\*\*/g, ""); // names, headings, dates: no bold markers

    // "Cut load time by **40%**": normal text with the starred parts in bold, wrapped as one paragraph.
    const rich = (line: string, x: number, y: number, w: number) => {
      const parts = safe(line).split(/\*\*(.+?)\*\*/g).map((t, i) => ({ t, bold: i % 2 === 1 })).filter((p) => p.t);
      doc.fillColor("#111").fontSize(10);
      if (!parts.length) return;
      parts.forEach((p, i) => {
        doc.font(p.bold ? "Helvetica-Bold" : "Helvetica");
        const more = i < parts.length - 1;
        if (i === 0) doc.text(p.t, x, y, { width: w, continued: more });
        else doc.text(p.t, { continued: more });
      });
    };

    for (const b of resumeBlocks(text)) {
      switch (b.kind) {
        case "name":
          doc.font("Helvetica-Bold").fontSize(18).fillColor("#111").text(bare(b.text), left, doc.y, { width });
          break;
        case "contact":
          doc.font("Helvetica").fontSize(9.5).fillColor("#333").text(bare(b.text), { width });
          break;
        case "heading":
          doc.moveDown(0.6).font("Helvetica-Bold").fontSize(10.5).fillColor("#111").text(bare(b.text), { width, characterSpacing: 0.6 });
          doc.moveTo(left, doc.y + 1).lineTo(left + width, doc.y + 1).lineWidth(0.6).strokeColor("#999").stroke();
          doc.moveDown(0.3);
          break;
        case "entry": {
          doc.moveDown(0.25);
          const y = doc.y;
          doc.font("Helvetica").fontSize(10).fillColor("#333").text(bare(b.right), left, y, { width, align: "right" });
          doc.font("Helvetica-Bold").fontSize(10).fillColor("#111").text(bare(b.left), left, y, { width: width - doc.widthOfString(b.right) - 12 });
          break;
        }
        case "para":
          rich(b.text, left, doc.y, width);
          break;
        case "bullets":
          for (const item of b.items) {
            const y = doc.y;
            doc.font("Helvetica").fontSize(10).fillColor("#111").text("•", left + 4, y);
            rich(item, left + 14, y, width - 14);
            doc.moveDown(0.1);
          }
          break;
      }
    }
    doc.end();
  });
}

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

    for (const b of resumeBlocks(text)) {
      switch (b.kind) {
        case "name":
          doc.font("Helvetica-Bold").fontSize(18).fillColor("#111").text(safe(b.text), left, doc.y, { width });
          break;
        case "contact":
          doc.font("Helvetica").fontSize(9.5).fillColor("#333").text(safe(b.text), { width });
          break;
        case "heading":
          doc.moveDown(0.6).font("Helvetica-Bold").fontSize(10.5).fillColor("#111").text(safe(b.text), { width, characterSpacing: 0.6 });
          doc.moveTo(left, doc.y + 1).lineTo(left + width, doc.y + 1).lineWidth(0.6).strokeColor("#999").stroke();
          doc.moveDown(0.3);
          break;
        case "entry": {
          doc.moveDown(0.25);
          const y = doc.y;
          doc.font("Helvetica").fontSize(10).fillColor("#333").text(safe(b.right), left, y, { width, align: "right" });
          doc.font("Helvetica-Bold").fontSize(10).fillColor("#111").text(safe(b.left), left, y, { width: width - doc.widthOfString(b.right) - 12 });
          break;
        }
        case "para":
          doc.font("Helvetica").fontSize(10).fillColor("#111").text(safe(b.text), left, doc.y, { width });
          break;
        case "bullets":
          for (const item of b.items) {
            const y = doc.y;
            doc.font("Helvetica").fontSize(10).fillColor("#111").text("•", left + 4, y);
            doc.text(safe(item), left + 14, y, { width: width - 14 });
            doc.moveDown(0.1);
          }
          break;
      }
    }
    doc.end();
  });
}

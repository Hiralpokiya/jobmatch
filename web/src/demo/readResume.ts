// Demo only: reads an uploaded resume INSIDE the browser (nothing is sent anywhere).
// PDF text comes from pdf.js, loaded only when someone actually uploads a PDF.
export async function resumeFileToText(file: Blob, filename: string): Promise<string> {
  const name = filename.toLowerCase();
  if (name.endsWith(".txt")) return (await file.text()).trim();
  if (!name.endsWith(".pdf")) throw new Error("Please upload a PDF or .txt file");

  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent();
    // Each item is a run of text; hasEOL marks the end of a line.
    pages.push(content.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : "")).join(""));
  }
  return pages.join("\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

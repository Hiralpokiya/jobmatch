// Reads an uploaded resume (PDF or plain text) and turns it into plain text for matching.
import { extractText, getDocumentProxy } from "unpdf";
import { reflowResume } from "./reflow.js";

export const MIN_RESUME_CHARS = 200; // less than this usually means a scanned image, not text

export async function resumeToText(file: Buffer, filename: string): Promise<string> {
  const isPdf = filename.toLowerCase().endsWith(".pdf") || file.subarray(0, 4).toString() === "%PDF";
  if (isPdf) {
    const pdf = await getDocumentProxy(new Uint8Array(file));
    const { text } = await extractText(pdf, { mergePages: true });
    return reflowResume(text.replace(/[ \t]+/g, " ").trim()); // re-join lines the PDF wrapped
  }
  if (filename.toLowerCase().endsWith(".txt")) return file.toString("utf8").trim();
  throw new Error("Please upload a PDF or .txt file");
}

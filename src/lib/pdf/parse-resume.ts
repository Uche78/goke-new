import "server-only";

/**
 * PDF text extraction via unpdf (a serverless build of pdf.js; no worker setup).
 *
 * Replaced pdf-parse 1.1.4, whose bundled 2017 pdf.js fails on EVERY PDF
 * ("bad XRef entry") once Node 22+ has loaded its undici-based globals
 * (FormData, Headers, Request, Response, WebSocket) — which Next.js always
 * does. That silently broke all PDF resume uploads.
 */
export async function extractTextFromPDF(buffer: ArrayBuffer): Promise<string> {
  const { getDocumentProxy, extractText } = await import("unpdf");
  // pdf.js may transfer (detach) the buffer it is given, so hand it a copy
  const pdf = await getDocumentProxy(new Uint8Array(buffer.slice(0)));
  try {
    const { text } = await extractText(pdf, { mergePages: true });
    return text.replace(/\s+/g, " ").trim();
  } finally {
    // Releases the document and its (in-process) worker resources
    await pdf.loadingTask.destroy();
  }
}

export async function extractTextFromDocx(buffer: ArrayBuffer): Promise<string> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
  return result.value.replace(/\s+/g, " ").trim();
}

export type ResumeFormat = "pdf" | "docx";

/**
 * Identify a stored resume by its contents, not its name. Uploads keep the
 * original bytes but always name them "<uuid>.pdf", so a stored ".pdf" may
 * really be a DOCX.
 *   PDF:  "%PDF-" within the first 1 KB (the spec allows leading bytes)
 *   DOCX: a ZIP container, which starts with "PK\x03\x04"
 */
export function detectResumeFormat(buffer: ArrayBuffer): ResumeFormat | null {
  const head = new Uint8Array(buffer, 0, Math.min(1024, buffer.byteLength));
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) return "docx";
  const text = Buffer.from(head).toString("latin1");
  if (text.includes("%PDF-")) return "pdf";
  return null;
}

/** Extract text from a stored resume, whichever format it really is. */
export async function extractResumeText(buffer: ArrayBuffer): Promise<string> {
  const format = detectResumeFormat(buffer);
  if (format === "pdf") return extractTextFromPDF(buffer);
  if (format === "docx") return extractTextFromDocx(buffer);
  throw new Error("unsupported_resume_format");
}

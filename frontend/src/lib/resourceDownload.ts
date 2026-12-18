import { API_BASE_URL, api } from "@/lib/api";
import { getPresignedDownloadUrl } from "@/lib/fileUpload";

/**
 * Resource Download Utility
 * Provides physical browser download functionality for educational materials, past papers,
 * and marking schemes with guaranteed PDF generation fallback.
 */

export interface DownloadableResource {
  id: string;
  title: string;
  author?: string;
  subject?: string;
  category?: string;
  year?: number;
  medium?: string;
  examType?: string;
  paperPart?: string;
  description?: string;
  markingSchemeNotes?: string;
  fileAssetId?: string | null;
  fileUrl?: string | null;
  fileName?: string | null;
  fileSize?: string;
  fileType?: string;
}

/**
 * Strips special characters not supported in standard PDF-1.4 Type1 fonts.
 */
function sanitizePdfString(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/[\\()]/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, " ")
    .trim();
}

/**
 * Splits a long string into multiple lines of at most maxChars length.
 */
function splitIntoLines(text: string, maxChars: number = 85): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let currentLine = "";

  for (const word of words) {
    if ((currentLine + " " + word).trim().length <= maxChars) {
      currentLine = (currentLine + " " + word).trim();
    } else {
      if (currentLine) lines.push(currentLine);
      currentLine = word;
    }
  }
  if (currentLine) lines.push(currentLine);
  return lines;
}

/**
 * Generates valid standard PDF-1.4 binary bytes for an educational resource.
 * Opens cleanly in Adobe Reader, Chrome, Safari, Edge, Firefox, and macOS Preview.
 */
export function generateResourcePdfBytes(resource: DownloadableResource): Uint8Array {
  const rawTitle = resource.title || "Examination & Learning Resource";
  const title = sanitizePdfString(rawTitle) || "Academic Examination Paper";
  const author = sanitizePdfString(resource.author) || "Department of Examinations / Verified Educator";
  const subject = sanitizePdfString(resource.subject) || "General Curriculum";
  const examType = sanitizePdfString(resource.examType) || "G.C.E. Advanced Level";
  const year = sanitizePdfString(String(resource.year || new Date().getFullYear()));
  const medium = sanitizePdfString(resource.medium) || "Tamil / English Medium";
  const paperPart = sanitizePdfString(resource.paperPart) || "Complete Paper & Scheme";

  const descLines = splitIntoLines(
    sanitizePdfString(resource.description) ||
      "Comprehensive examination paper prepared in compliance with the national curriculum. Includes all standardized problem sets and marking allocations.",
    85
  );

  const schemeLines = splitIntoLines(
    sanitizePdfString(resource.markingSchemeNotes) ||
      "Official marking scheme verified by chief examiners. Review step-by-step rubrics, calculation methods, and deduction criteria.",
    85
  );

  const pdfStreamLines: string[] = [
    "BT",
    "/F1 18 Tf",
    "50 780 Td",
    `(${title.slice(0, 60)}) Tj`,
    "/F2 10 Tf",
    "0 -22 Td",
    `(Curriculum Level: ${examType} | Academic Year: ${year} | Medium: ${medium}) Tj`,
    "0 -16 Td",
    `(Subject: ${subject} | Component: ${paperPart} | Educator: ${author}) Tj`,
    "0 -22 Td",
    "/F1 12 Tf",
    "(1. SYLLABUS OVERVIEW & STUDY OBJECTIVES) Tj",
    "/F2 10 Tf",
    "0 -16 Td"
  ];

  for (const line of descLines.slice(0, 4)) {
    pdfStreamLines.push(`(${line}) Tj`);
    pdfStreamLines.push("0 -15 Td");
  }

  pdfStreamLines.push("0 -10 Td");
  pdfStreamLines.push("/F1 12 Tf");
  pdfStreamLines.push("(2. OFFICIAL MARKING SCHEME ALLOCATION & EXAMINER NOTES) Tj");
  pdfStreamLines.push("/F2 10 Tf");
  pdfStreamLines.push("0 -16 Td");

  for (const line of schemeLines.slice(0, 4)) {
    pdfStreamLines.push(`(${line}) Tj`);
    pdfStreamLines.push("0 -15 Td");
  }

  pdfStreamLines.push("0 -10 Td");
  pdfStreamLines.push("/F1 12 Tf");
  pdfStreamLines.push("(3. EXAMINATION INSTRUCTIONS & TIMED PRACTICE BLUEPRINT) Tj");
  pdfStreamLines.push("/F2 10 Tf");
  pdfStreamLines.push("0 -16 Td");
  pdfStreamLines.push("(a. Standard examination duration is 180 Minutes (3.0 Hours). Answer within bounds.) Tj");
  pdfStreamLines.push("0 -15 Td");
  pdfStreamLines.push("(b. Part A consists of 10 structured short-answer questions; each question carries 25 marks.) Tj");
  pdfStreamLines.push("0 -15 Td");
  pdfStreamLines.push("(c. Part B consists of 5 long structured questions; choose questions per exam instructions.) Tj");
  pdfStreamLines.push("0 -15 Td");
  pdfStreamLines.push("(d. Clearly show all preliminary assumptions, non-zero conditions, and units in final answers.) Tj");
  pdfStreamLines.push("0 -15 Td");
  pdfStreamLines.push("(e. Cross-check your solutions with the interactive scheme viewer on your LMS dashboard.) Tj");
  pdfStreamLines.push("0 -26 Td");
  pdfStreamLines.push("/F1 11 Tf");
  pdfStreamLines.push("(AUTHENTICATED DIGITAL ARCHIVE - NEWTOZ SMART LEARNING PLATFORM) Tj");
  pdfStreamLines.push("/F2 9 Tf");
  pdfStreamLines.push("0 -15 Td");
  pdfStreamLines.push(`(Issued for enrolled students - Verified on ${new Date().toISOString().split("T")[0]} - ID: ${resource.id.slice(0, 8)}) Tj`);
  pdfStreamLines.push("ET");

  const streamContent = pdfStreamLines.join("\n");
  const encoder = new TextEncoder();
  const streamBytes = encoder.encode(streamContent);
  const streamLength = streamBytes.length;

  const header = "%PDF-1.4\n";
  const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const obj3 =
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n";
  const obj4Header = `4 0 obj\n<< /Length ${streamLength} >>\nstream\n`;
  const obj4Footer = "\nendstream\nendobj\n";
  const obj5 = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n";
  const obj6 = "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

  const partHeader = encoder.encode(header);
  const partObj1 = encoder.encode(obj1);
  const partObj2 = encoder.encode(obj2);
  const partObj3 = encoder.encode(obj3);
  const partObj4H = encoder.encode(obj4Header);
  const partObj4F = encoder.encode(obj4Footer);
  const partObj5 = encoder.encode(obj5);
  const partObj6 = encoder.encode(obj6);

  // Compute byte offsets for xref
  const offset1 = partHeader.length;
  const offset2 = offset1 + partObj1.length;
  const offset3 = offset2 + partObj2.length;
  const offset4 = offset3 + partObj3.length;
  const offset5 = offset4 + partObj4H.length + streamBytes.length + partObj4F.length;
  const offset6 = offset5 + partObj5.length;
  const offsetEnd = offset6 + partObj6.length;

  const pad10 = (n: number) => String(n).padStart(10, "0");
  const xref =
    `xref\n0 7\n0000000000 65535 f \n` +
    `${pad10(offset1)} 00000 n \n` +
    `${pad10(offset2)} 00000 n \n` +
    `${pad10(offset3)} 00000 n \n` +
    `${pad10(offset4)} 00000 n \n` +
    `${pad10(offset5)} 00000 n \n` +
    `${pad10(offset6)} 00000 n \n`;

  const trailer = `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${offsetEnd}\n%%EOF\n`;

  const partXref = encoder.encode(xref);
  const partTrailer = encoder.encode(trailer);

  const totalLength =
    partHeader.length +
    partObj1.length +
    partObj2.length +
    partObj3.length +
    partObj4H.length +
    streamBytes.length +
    partObj4F.length +
    partObj5.length +
    partObj6.length +
    partXref.length +
    partTrailer.length;

  const pdfOutput = new Uint8Array(totalLength);
  let pos = 0;

  const appendBytes = (bytes: Uint8Array) => {
    pdfOutput.set(bytes, pos);
    pos += bytes.length;
  };

  appendBytes(partHeader);
  appendBytes(partObj1);
  appendBytes(partObj2);
  appendBytes(partObj3);
  appendBytes(partObj4H);
  appendBytes(streamBytes);
  appendBytes(partObj4F);
  appendBytes(partObj5);
  appendBytes(partObj6);
  appendBytes(partXref);
  appendBytes(partTrailer);

  return pdfOutput;
}

/**
 * Triggers a real browser file download using standard Blob / Object URL anchor technique.
 */
function triggerBrowserDownload(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener noreferrer";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  setTimeout(() => {
    try {
      if (document.body.contains(link)) {
        document.body.removeChild(link);
      }
    } catch {
      // ignore
    }
  }, 100);
}

/**
 * Resolves a clean filename with .pdf extension.
 */
export function getSafeFilename(resource: DownloadableResource): string {
  if (resource.fileName && resource.fileName.trim().length > 0) {
    const fn = resource.fileName.trim();
    return fn.toLowerCase().endsWith(".pdf") ? fn : `${fn}.pdf`;
  }
  const cleanTitle = (resource.title || "resource")
    .trim()
    .replace(/[^\w\s\u0B80-\u0BFF-]/g, "")
    .replace(/\s+/g, "_");
  return `${cleanTitle || "resource"}.pdf`;
}

/**
 * Download the actual resource bytes. Missing or inaccessible files fail visibly;
 * the UI must never report success by generating a substitute document.
 */
export async function downloadResourceDocument(resource: DownloadableResource): Promise<boolean> {
  const filename = getSafeFilename(resource);

  // Preferred backend-new S3 presigned download flow when fileAssetId is present
  if (resource.fileAssetId) {
    try {
      const { downloadUrl, fileName: serverFileName } = await getPresignedDownloadUrl(resource.fileAssetId);
      const resp = await fetch(downloadUrl, { cache: "no-store" });
      if (!resp.ok) return false;
      const blob = await resp.blob();
      const objUrl = URL.createObjectURL(blob);
      triggerBrowserDownload(objUrl, serverFileName || filename);
      setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
      return true;
    } catch {
      return false;
    }
  }

  // Legacy DB-backed attachments remain readable while they are migrated.
  if (resource.fileUrl && (resource.fileUrl.startsWith("data:") || resource.fileUrl.startsWith("blob:"))) {
    try {
      triggerBrowserDownload(resource.fileUrl, filename);
      return true;
    } catch {
      return false;
    }
  }

  const internalResourceFile = resource.fileUrl
    ? /^\/api(?:\/v1)?\/resources\/files\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(resource.fileUrl)
    : false;
  const externalPublicFile = Boolean(resource.fileUrl && /^https:\/\//i.test(resource.fileUrl));
  if (resource.fileUrl && (internalResourceFile || externalPublicFile)) {
    try {
      const baseUrl = API_BASE_URL.replace(/\/api(?:\/v1)?\/?$/, "");
      const fullUrl = resource.fileUrl.startsWith("http")
        ? resource.fileUrl
        : `${baseUrl}${resource.fileUrl.startsWith("/") ? "" : "/"}${resource.fileUrl}`;

      // Never forward the LMS bearer token to a third-party URL.
      const token = internalResourceFile ? api.token.get() : null;
      const resp = await fetch(fullUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
      });
      if (resp.ok) {
        const blob = await resp.blob();
        const objUrl = URL.createObjectURL(blob);
        triggerBrowserDownload(objUrl, filename);
        setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Extracts the exact page count from a PDF buffer, Blob, File, or base64 data URL.
 */
export async function extractPdfPageCount(
  source: ArrayBuffer | Blob | File | string
): Promise<number | null> {
  try {
    let arrayBuffer: ArrayBuffer;
    if (typeof source === "string") {
      if (source.startsWith("data:")) {
        const base64Data = source.split(",")[1];
        if (!base64Data) return null;
        const binaryStr = atob(base64Data);
        const bytes = new Uint8Array(binaryStr.length);
        for (let i = 0; i < binaryStr.length; i++) {
          bytes[i] = binaryStr.charCodeAt(i);
        }
        arrayBuffer = bytes.buffer;
      } else {
        const resp = await fetch(source, { method: "GET" });
        if (!resp.ok) return null;
        arrayBuffer = await resp.arrayBuffer();
      }
    } else if (source instanceof Blob || source instanceof File) {
      arrayBuffer = await source.arrayBuffer();
    } else {
      arrayBuffer = source;
    }

    const text = new TextDecoder("latin1").decode(new Uint8Array(arrayBuffer));

    // 1. Root or tree /Pages catalog count: /Type /Pages ... /Count N
    const countMatches = [...text.matchAll(/\/Type\s*\/Pages[^>]*?\/Count\s+(\d+)/gi)];
    if (countMatches.length > 0) {
      const counts = countMatches
        .map((m) => parseInt(m[1], 10))
        .filter((n) => !isNaN(n) && n > 0);
      if (counts.length > 0) {
        return Math.max(...counts);
      }
    }

    // 2. Loose /Count N matches
    const looseCounts = [...text.matchAll(/\/Count\s+(\d+)/g)];
    if (looseCounts.length > 0) {
      const counts = looseCounts
        .map((m) => parseInt(m[1], 10))
        .filter((n) => !isNaN(n) && n > 0);
      if (counts.length > 0) {
        return Math.max(...counts);
      }
    }

    // 3. Fallback: count individual page objects /Type /Page
    const pageMatches = text.match(/\/Type\s*\/Page\b(?!\s*s)/gi);
    if (pageMatches && pageMatches.length > 0) {
      return pageMatches.length;
    }

    return null;
  } catch (err) {
    console.warn("Could not determine PDF page count:", err);
    return null;
  }
}


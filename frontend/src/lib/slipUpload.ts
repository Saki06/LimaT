/**
 * Client-side payment slip compression & validation utility.
 * Keeps Base64 payloads safely under Vercel's 4.5 MB serverless request body limit
 * while preserving bank receipt readability and PDF upload support.
 */

export const MAX_PDF_SLIP_BYTES = 2.5 * 1024 * 1024; // 2.5 MB raw PDF (~3.33 MB Base64)
export const MAX_IMAGE_INPUT_BYTES = 15 * 1024 * 1024; // 15 MB raw photo cap
export const TARGET_MAX_SLIP_DATA_URL_BYTES = 1.5 * 1024 * 1024; // 1.5 MB max Base64 image payload
export const MAX_SLIP_IMAGE_DIMENSION = 1400; // Preserves crisp receipt text & reference numbers

export interface PreparedPaymentSlip {
  dataUrl: string;
  fileName: string;
  originalBytes: number;
  outputBytes: number;
  wasCompressed: boolean;
}

const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected file. Please try again."));
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
      } else {
        reject(new Error("Unexpected file format while reading payment slip."));
      }
    };
    reader.readAsDataURL(file);
  });

const loadImageFromFile = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Could not decode the selected image. Please upload a valid JPEG or PNG receipt."));
    };
    img.src = objectUrl;
  });

const encodeImageToJpeg = (img: HTMLImageElement, maxSide: number, quality: number): string => {
  const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize image compressor in this browser.");
  }

  // Fill white background so transparent PNG receipts remain readable as JPEG
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  return canvas.toDataURL("image/jpeg", quality);
};

const normalizeJpegFileName = (name: string): string => {
  if (/\.(jpe?g)$/i.test(name)) return name;
  return name.replace(/\.[^.]+$/, "") + ".jpg";
};

export async function preparePaymentSlipFile(file: File): Promise<PreparedPaymentSlip> {
  const lowerName = file.name.toLowerCase();
  const isPdf = file.type === "application/pdf" || lowerName.endsWith(".pdf");
  const isImage =
    file.type === "image/jpeg" ||
    file.type === "image/jpg" ||
    file.type === "image/png" ||
    file.type === "image/webp" ||
    /\.(jpe?g|png|webp)$/i.test(lowerName);

  if (!isPdf && !isImage) {
    throw new Error("Unsupported file type. Please upload a JPEG, PNG, or PDF bank slip.");
  }

  if (isPdf) {
    if (file.size > MAX_PDF_SLIP_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
      throw new Error(
        `PDF file is too large (${sizeMb} MB). Please upload a PDF smaller than 2.5 MB.`
      );
    }

    const dataUrl = await readFileAsDataUrl(file);
    return {
      dataUrl,
      fileName: file.name,
      originalBytes: file.size,
      outputBytes: dataUrl.length,
      wasCompressed: false,
    };
  }

  if (file.size > MAX_IMAGE_INPUT_BYTES) {
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Image file is too large (${sizeMb} MB). Please choose an image under 15 MB.`
    );
  }

  const img = await loadImageFromFile(file);

  // Start with crisp quality (0.82 @ <=1400px) and step down only if still above target budget
  const attempts: Array<{ maxSide: number; quality: number }> = [
    { maxSide: MAX_SLIP_IMAGE_DIMENSION, quality: 0.82 },
    { maxSide: MAX_SLIP_IMAGE_DIMENSION, quality: 0.72 },
    { maxSide: 1200, quality: 0.65 },
    { maxSide: 1000, quality: 0.58 },
  ];

  let compressedUrl = "";
  for (const attempt of attempts) {
    compressedUrl = encodeImageToJpeg(img, attempt.maxSide, attempt.quality);
    if (compressedUrl.length <= TARGET_MAX_SLIP_DATA_URL_BYTES) {
      break;
    }
  }

  if (compressedUrl.length > 3.5 * 1024 * 1024) {
    throw new Error(
      "Compressed receipt image is still too large to upload. Please crop or use a smaller photo."
    );
  }

  return {
    dataUrl: compressedUrl,
    fileName: normalizeJpegFileName(file.name),
    originalBytes: file.size,
    outputBytes: compressedUrl.length,
    wasCompressed: true,
  };
}

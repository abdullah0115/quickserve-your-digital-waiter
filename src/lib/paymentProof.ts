// Prepares a customer's payment screenshot for upload to the
// submit-payment-proof edge function (which re-checks everything itself —
// this is only about size and privacy, not security).
//
// * PNG / WebP up to 3 MB go as-is. Phone screenshots are PNG, and sending
//   the exact file lets the server spot the same screenshot being reused.
// * JPEGs are always re-drawn: camera photos carry EXIF data (often the GPS
//   location), and re-encoding strips it before it ever leaves the phone.
// * Anything too big (or HEIC etc.) is re-drawn as a JPEG, max 1800px.

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_DIM = 1800;

export async function prepareProofFile(file: File): Promise<Blob> {
  const keepAsIs = (file.type === "image/png" || file.type === "image/webp") && file.size <= MAX_BYTES;
  if (keepAsIs) return file;

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("That file isn't an image this phone can read. Please take a screenshot and upload that.");
  }
  let { width, height } = bitmap;
  if (width > MAX_DIM || height > MAX_DIM) {
    const scale = MAX_DIM / Math.max(width, height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Couldn't prepare the image on this phone.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error("Couldn't prepare the image on this phone.");
  if (blob.size > MAX_BYTES) throw new Error("The screenshot is too large. Please crop it and try again.");
  return blob;
}

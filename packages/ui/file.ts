// Files picked in the browser, ready to send as base64 JSON. A photo is shrunk to a 1600 px JPEG, so
// a phone's 5 MB picture fits the 2 MB limit and loses its embedded GPS position; a PDF goes as it is.
import type { FileType } from '../api-client/src/operations.ts';

export const MAX_FILE_BYTES = 2_097_152;
export const FILE_ACCEPT = 'application/pdf,image/jpeg,image/png';

export async function readyFile(file: File): Promise<{ label: string; contentType: FileType; data: string } | null> {
  let blob: Blob = file;
  if (file.type.startsWith('image/')) {
    const image = await createImageBitmap(file).catch(() => null);
    if (!image) return null;
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const paint = canvas.getContext('2d')!;
    paint.fillStyle = '#fff'; // a JPEG has no transparency: a see-through scan would turn black
    paint.fillRect(0, 0, canvas.width, canvas.height);
    paint.drawImage(image, 0, 0, canvas.width, canvas.height);
    const shrunk = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/jpeg', 0.8));
    if (!shrunk) return null;
    blob = shrunk;
  } else if (file.type !== 'application/pdf') return null;
  if (blob.size > MAX_FILE_BYTES) return null;
  const url = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result));
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
  return { label: file.name.slice(-120) || 'file', contentType: blob.type as FileType, data: url.slice(url.indexOf(',') + 1) };
}

// Saves a file the server sent. Never opened in the page: it came from someone else.
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

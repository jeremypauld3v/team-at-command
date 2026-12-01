import type { ImageAttachment } from '../../shared/types';

export const MAX_ATTACHMENTS = 3;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Could not read image "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted image file'));
    img.src = src;
  });
}

/**
 * Compresses camera photos / gallery screenshots on-device to max 1280px
 * so IndexedDB and multimodal AI requests stay fast and lightweight.
 */
export async function compressImageFile(
  file: File,
  maxDim = 1280,
  quality = 0.82
): Promise<ImageAttachment> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`"${file.name}" is not an image file.`);
  }
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = await loadImage(rawDataUrl);
  const origW = img.naturalWidth || img.width || 640;
  const origH = img.naturalHeight || img.height || 480;

  const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  // Keep small crisp PNG mockups untouched
  if (file.type === 'image/png' && file.size <= 120_000 && origW <= maxDim && origH <= maxDim) {
    return {
      id,
      name: file.name || 'screenshot.png',
      mimeType: 'image/png',
      dataUrl: rawDataUrl,
      width: origW,
      height: origH,
    };
  }

  const scale = Math.min(1, maxDim / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas unavailable for image compression.');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const jpegUrl = canvas.toDataURL('image/jpeg', quality);
  return {
    id,
    name: file.name || 'attachment.jpg',
    mimeType: 'image/jpeg',
    dataUrl: jpegUrl,
    width: targetW,
    height: targetH,
  };
}

export async function compressImageFiles(
  files: FileList | File[],
  existingCount = 0
): Promise<ImageAttachment[]> {
  const list = Array.from(files);
  const slots = Math.max(0, MAX_ATTACHMENTS - existingCount);
  if (slots === 0) {
    throw new Error(`Maximum ${MAX_ATTACHMENTS} images per message.`);
  }
  const toProcess = list.slice(0, slots);
  const results: ImageAttachment[] = [];
  for (const f of toProcess) {
    results.push(await compressImageFile(f));
  }
  return results;
}

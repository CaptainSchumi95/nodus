import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { CopilotUiAttachment } from '../types/nodus';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_PDF_PAGES = 12;
export const MAX_TOTAL_ATTACHMENTS = 12;

const MAX_PDF_DIM = 1800;
const MAX_IMG_DIM = 2200;
const PNG_SOFT_CHAR_LIMIT = 3_400_000; // ~2.5 MB base64

let seqCounter = 0;
function nextAttId(): string {
  seqCounter += 1;
  return `att_${Date.now()}_${seqCounter}`;
}

function stripDataUrl(dataUrl: string): { mime_type: string; data_base64: string } {
  const comma = dataUrl.indexOf(',');
  if (comma === -1) {
    return { mime_type: 'image/png', data_base64: dataUrl };
  }
  const header = dataUrl.slice(0, comma);
  const match = header.match(/^data:([^;]+);base64$/i);
  return {
    mime_type: match?.[1] ?? 'image/png',
    data_base64: dataUrl.slice(comma + 1),
  };
}

function canvasToAttachmentData(canvas: HTMLCanvasElement): {
  preview_url: string;
  mime_type: string;
  data_base64: string;
} {
  let dataUrl = canvas.toDataURL('image/png');
  if (dataUrl.length > PNG_SOFT_CHAR_LIMIT) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.9);
  }
  const { mime_type, data_base64 } = stripDataUrl(dataUrl);
  return { preview_url: dataUrl, mime_type, data_base64 };
}

function isPdfFile(file: File): boolean {
  return (
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf')
  );
}

function isSupportedImageFile(file: File): boolean {
  if (
    ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'].includes(
      file.type.toLowerCase(),
    )
  ) {
    return true;
  }
  return /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
}

function extractTextFromItems(items: unknown[]): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;

  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as {
      str?: string;
      hasEOL?: boolean;
      transform?: number[];
    };
    const str = typeof item.str === 'string' ? item.str : '';
    const y = Array.isArray(item.transform) && typeof item.transform[5] === 'number'
      ? item.transform[5]
      : null;

    if (y !== null && lastY !== null && Math.abs(y - lastY) > 4 && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
    }
    if (str) {
      if (currentLine && !currentLine.endsWith(' ') && !str.startsWith(' ')) {
        currentLine += ' ';
      }
      currentLine += str;
    }
    if (item.hasEOL && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
    }
    if (y !== null) {
      lastY = y;
    }
  }
  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }
  return lines.join('\n').trim();
}

async function processPdfFile(
  file: File,
  remainingSlots: number,
): Promise<{ items: CopilotUiAttachment[]; warnings: string[] }> {
  const warnings: string[] = [];
  const items: CopilotUiAttachment[] = [];
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await getDocument({ data: bytes }).promise;
  const totalPages = pdf.numPages;
  const limit = Math.min(totalPages, MAX_PDF_PAGES, Math.max(1, remainingSlots));

  if (totalPages > limit) {
    warnings.push(
      `${file.name}: rendered first ${limit} of ${totalPages} pages (limit ${MAX_PDF_PAGES}).`,
    );
  }

  for (let pageNum = 1; pageNum <= limit; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const baseVp = page.getViewport({ scale: 1.0 });
    const maxSide = Math.max(baseVp.width, baseVp.height, 1);
    const scale = Math.min(2.0, MAX_PDF_DIM / maxSide);
    const vp = page.getViewport({ scale: Math.max(0.5, scale) });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      warnings.push(`${file.name} p.${pageNum}: could not create 2D canvas context.`);
      continue;
    }
    // Paint white background so transparent vector diagrams/labels stay legible
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    const textContent = await page.getTextContent();
    const extractedText = extractTextFromItems(textContent.items as unknown[]);
    const rendered = canvasToAttachmentData(canvas);

    items.push({
      id: nextAttId(),
      kind: 'pdf',
      name: `${file.name} (p.${pageNum}/${totalPages})`,
      mime_type: rendered.mime_type,
      data_base64: rendered.data_base64,
      preview_url: rendered.preview_url,
      extracted_text: extractedText || undefined,
      page_number: pageNum,
      total_pages: totalPages,
      width: canvas.width,
      height: canvas.height,
    });
  }

  return { items, warnings };
}

async function processImageFile(file: File): Promise<CopilotUiAttachment> {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = Math.max(bitmap.width, bitmap.height, 1);
    const ratio = maxSide > MAX_IMG_DIM ? MAX_IMG_DIM / maxSide : 1;
    const w = Math.max(1, Math.round(bitmap.width * ratio));
    const h = Math.max(1, Math.round(bitmap.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize image conversion canvas.');
    }
    ctx.drawImage(bitmap, 0, 0, w, h);
    const rendered = canvasToAttachmentData(canvas);

    return {
      id: nextAttId(),
      kind: 'image',
      name: file.name || `screenshot-${Date.now()}.png`,
      mime_type: rendered.mime_type,
      data_base64: rendered.data_base64,
      preview_url: rendered.preview_url,
      width: w,
      height: h,
    };
  } finally {
    bitmap.close();
  }
}

export async function processFilesToAttachments(
  files: FileList | File[],
  existingCount = 0,
): Promise<{ attachments: CopilotUiAttachment[]; warnings: string[] }> {
  const list = Array.from(files);
  const attachments: CopilotUiAttachment[] = [];
  const warnings: string[] = [];

  for (const file of list) {
    const remaining = MAX_TOTAL_ATTACHMENTS - existingCount - attachments.length;
    if (remaining <= 0) {
      warnings.push(`Attachment limit (${MAX_TOTAL_ATTACHMENTS}) reached.`);
      break;
    }

    try {
      if (isPdfFile(file)) {
        const res = await processPdfFile(file, remaining);
        attachments.push(...res.items);
        warnings.push(...res.warnings);
      } else if (isSupportedImageFile(file)) {
        const att = await processImageFile(file);
        attachments.push(att);
      } else {
        warnings.push(`Unsupported file type: ${file.name}`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`${file.name}: ${msg}`);
    }
  }

  return { attachments, warnings };
}

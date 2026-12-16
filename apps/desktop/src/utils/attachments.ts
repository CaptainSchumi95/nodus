import { GlobalWorkerOptions, OPS, getDocument, type PDFPageProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { CopilotUiAttachment } from '../types/nodus';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const MAX_PDF_PAGES = 150;
export const MAX_DIAGRAM_RENDERS = 36;
export const MAX_STANDALONE_IMAGES = 50;

const PDF_IMAGE_BUDGET_CHARS = 12_000_000;
const STANDALONE_IMG_DIM = 2200;
const STANDALONE_PNG_CHAR_LIMIT = 3_400_000;

let seqCounter = 0;
function nextId(prefix: string): string {
  seqCounter += 1;
  return `${prefix}_${Date.now()}_${seqCounter}`;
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

type PdfImageTier = 'high' | 'low' | 'none';

async function detectDiagramPageTier(page: PDFPageProxy, extractedText: string): Promise<PdfImageTier> {
  if (extractedText.length < 60) {
    return 'high';
  }
  try {
    const opList = await page.getOperatorList();
    let imageOps = 0;
    let pathOps = 0;
    for (const fn of opList.fnArray) {
      if (
        fn === OPS.paintImageXObject ||
        fn === OPS.paintInlineImageXObject ||
        fn === OPS.paintImageMaskXObject
      ) {
        imageOps += 1;
      } else if (fn === OPS.constructPath) {
        pathOps += 1;
      }
    }
    if (imageOps >= 2) return 'high';
    if (imageOps === 1) {
      if (extractedText.length >= 1400) return 'none';
      if (extractedText.length >= 700) return 'low';
      return 'high';
    }
    if (pathOps >= 90 && extractedText.length < 900) return 'high';
    return 'none';
  } catch {
    return 'high';
  }
}

async function renderPdfPage(
  page: PDFPageProxy,
  tier: 'high' | 'low',
  tightBudget: boolean,
): Promise<{
  preview_url: string;
  mime_type: string;
  data_base64: string;
  width: number;
  height: number;
} | null> {
  const baseVp = page.getViewport({ scale: 1.0 });
  const maxSide = Math.max(baseVp.width, baseVp.height, 1);
  const targetMaxDim = tier === 'high' ? (tightBudget ? 1120 : 1360) : 820;
  const maxScale = tier === 'high' ? 1.85 : 1.15;
  const scale = Math.max(0.45, Math.min(maxScale, targetMaxDim / maxSide));
  const vp = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;

  const quality = tier === 'high' ? (tightBudget ? 0.74 : 0.82) : 0.7;
  const dataUrl = canvas.toDataURL('image/jpeg', quality);

  const { mime_type, data_base64 } = stripDataUrl(dataUrl);
  return {
    preview_url: dataUrl,
    mime_type,
    data_base64,
    width: canvas.width,
    height: canvas.height,
  };
}

export interface AttachmentProgressInfo {
  fileName: string;
  page: number;
  total: number;
}

async function processPdfFile(
  file: File,
  onProgress?: (info: AttachmentProgressInfo) => void,
): Promise<{ items: CopilotUiAttachment[]; warnings: string[] }> {
  const warnings: string[] = [];
  const items: CopilotUiAttachment[] = [];
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdf = await getDocument({ data: bytes }).promise;
  const totalPages = pdf.numPages;
  const pageLimit = Math.min(totalPages, MAX_PDF_PAGES);
  const groupId = nextId('pdf');

  if (totalPages > MAX_PDF_PAGES) {
    warnings.push(
      `${file.name}: extracted text & diagrams from first ${pageLimit} of ${totalPages} pages (max ${MAX_PDF_PAGES}).`,
    );
  }

  interface PageMeta {
    pageNum: number;
    page: PDFPageProxy;
    extractedText: string;
    tier: PdfImageTier;
  }

  // Pass 1: extract selectable text and classify diagram vs text/table pages across the whole PDF
  const metas: PageMeta[] = [];
  for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
    onProgress?.({ fileName: file.name, page: pageNum, total: pageLimit });
    const page = await pdf.getPage(pageNum);
    const textContent = await page.getTextContent();
    const extractedText = extractTextFromItems(textContent.items as unknown[]);
    const tier = await detectDiagramPageTier(page, extractedText);
    metas.push({ pageNum, page, extractedText, tier });
  }

  // Pass 2: render images only for diagram/scanned pages within count and byte budgets
  let diagramRenderCount = 0;
  let usedChars = 0;

  for (const meta of metas) {
    const isDiagram = meta.tier !== 'none';
    const overBudget = usedChars >= PDF_IMAGE_BUDGET_CHARS;
    const tightBudget = usedChars >= PDF_IMAGE_BUDGET_CHARS * 0.65;
    const allowImage =
      isDiagram &&
      diagramRenderCount < MAX_DIAGRAM_RENDERS &&
      !overBudget;

    let rendered: Awaited<ReturnType<typeof renderPdfPage>> = null;
    if (allowImage && meta.tier !== 'none') {
      diagramRenderCount += 1;
      onProgress?.({ fileName: file.name, page: meta.pageNum, total: pageLimit });
      rendered = await renderPdfPage(meta.page, meta.tier, tightBudget);
      if (rendered) {
        usedChars += rendered.data_base64.length;
      }
    }

    items.push({
      id: nextId('att'),
      kind: 'pdf',
      group_id: groupId,
      source_name: file.name,
      is_diagram_page: isDiagram,
      name: `${file.name} (p.${meta.pageNum}/${totalPages})`,
      mime_type: rendered ? rendered.mime_type : 'text/plain',
      data_base64: rendered ? rendered.data_base64 : '',
      preview_url: rendered ? rendered.preview_url : '',
      extracted_text: meta.extractedText || undefined,
      image_detail: rendered && meta.tier !== 'none' ? meta.tier : undefined,
      page_number: meta.pageNum,
      total_pages: totalPages,
      width: rendered?.width,
      height: rendered?.height,
    });
  }

  return { items, warnings };
}

async function processImageFile(file: File): Promise<CopilotUiAttachment> {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = Math.max(bitmap.width, bitmap.height, 1);
    const ratio = maxSide > STANDALONE_IMG_DIM ? STANDALONE_IMG_DIM / maxSide : 1;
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
    let dataUrl = canvas.toDataURL('image/png');
    if (dataUrl.length > STANDALONE_PNG_CHAR_LIMIT) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    }
    const { mime_type, data_base64 } = stripDataUrl(dataUrl);

    return {
      id: nextId('att'),
      kind: 'image',
      source_name: file.name || `screenshot-${Date.now()}.png`,
      is_diagram_page: true,
      name: file.name || `screenshot-${Date.now()}.png`,
      mime_type,
      data_base64,
      preview_url: dataUrl,
      image_detail: 'high',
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
  onProgress?: (info: AttachmentProgressInfo) => void,
): Promise<{ attachments: CopilotUiAttachment[]; warnings: string[] }> {
  const list = Array.from(files);
  const attachments: CopilotUiAttachment[] = [];
  const warnings: string[] = [];
  let standaloneImagesAdded = 0;

  for (const file of list) {
    try {
      if (isPdfFile(file)) {
        const res = await processPdfFile(file, onProgress);
        attachments.push(...res.items);
        warnings.push(...res.warnings);
      } else if (isSupportedImageFile(file)) {
        if (existingCount + standaloneImagesAdded >= MAX_STANDALONE_IMAGES) {
          warnings.push(`Image attachment limit (${MAX_STANDALONE_IMAGES}) reached.`);
          continue;
        }
        const att = await processImageFile(file);
        standaloneImagesAdded += 1;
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

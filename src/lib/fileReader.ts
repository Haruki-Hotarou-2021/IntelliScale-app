import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import * as XLSX from 'xlsx';

if (typeof pdfWorkerUrl === 'string' && pdfWorkerUrl) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface PreparedAttachments {
  extractedText: string;
  images: string[];
  documents: string[];
}

interface PdfRawToken {
  s: string;
  x: number;
  y: number;
  w: number;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function shrinkImageToDataUrl(f: File): Promise<string> {
  try {
    const b = await createImageBitmap(f);
    try {
      const maxDim = Math.max(b.width || 1, b.height || 1);
      const s = Math.min(1, 2048 / maxDim);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(b.width * s));
      c.height = Math.max(1, Math.round(b.height * s));
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(b, 0, 0, c.width, c.height);
      }
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
      if (blob) return await blobToDataUrl(blob);
    } finally {
      b.close();
    }
  } catch {
    // Fallback to HTMLImageElement
  }
  try {
    const rawUrl = await blobToDataUrl(f);
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = rawUrl;
    });
    const maxDim = Math.max(img.width || 1, img.height || 1);
    const s = Math.min(1, 2048 / maxDim);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.width * s));
    c.height = Math.max(1, Math.round(img.height * s));
    const ctx = c.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
    }
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    if (blob) return await blobToDataUrl(blob);
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawUrl) ? rawUrl : '';
  } catch {
    const rawUrl = await blobToDataUrl(f).catch(() => '');
    return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawUrl) ? rawUrl : '';
  }
}

function formatPdfRowLayout(tokens: PdfRawToken[], minX: number, charStep: number): string {
  if (!tokens.length) return '';
  const sorted = tokens.slice().sort((a, b) => a.x - b.x);
  let line = '';
  let cursorX = minX;
  for (let i = 0; i < sorted.length; i++) {
    const curr = sorted[i];
    if (i === 0) {
      const padCols = Math.min(80, Math.max(0, Math.round((curr.x - minX) / charStep)));
      line += ' '.repeat(padCols) + curr.s;
      cursorX = curr.x + curr.w;
      continue;
    }
    const gapPt = curr.x - cursorX;
    if (gapPt <= 1.2) {
      line += curr.s;
    } else {
      const targetCol = Math.max(line.length + 1, Math.round((curr.x - minX) / charStep));
      const pad = Math.min(120, targetCol - line.length);
      line += ' '.repeat(pad) + curr.s;
    }
    cursorX = Math.max(cursorX, curr.x + curr.w);
  }
  return line.trimEnd();
}

async function extractPdfRawContent(file: File): Promise<{
  text: string;
  renderedImages: string[];
  pdfDataUrl?: string;
}> {
  const buf = await file.arrayBuffer();
  let doc;
  try {
    doc = await pdfjsLib.getDocument({ data: buf, verbosity: 0 }).promise;
  } catch {
    doc = await pdfjsLib.getDocument({
      data: buf,
      disableWorker: true,
      verbosity: 0,
    } as unknown as { data: ArrayBuffer }).promise;
  }

  const numPages = Math.min(doc.numPages, 10);
  const pageTexts: string[] = [];
  const pages = [];

  for (let p = 1; p <= numPages; p++) {
    const page = await doc.getPage(p);
    pages.push(page);
    const v1 = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();

    const tokens: PdfRawToken[] = [];
    for (const raw of tc.items as Array<{ str?: string; transform?: number[]; width?: number }>) {
      const s = (raw.str || '').trim();
      if (!s || !Array.isArray(raw.transform)) continue;
      const tr = raw.transform;
      const [x0, y0] = v1.convertToViewportPoint(tr[4] || 0, tr[5] || 0);
      const rawW = raw.width || 0;
      let x = x0;
      let w = rawW;
      if (rawW > 0) {
        const len = Math.hypot(tr[0] || 0, tr[1] || 0) || 1;
        const ux = (tr[0] || len) / len;
        const uy = (tr[1] || 0) / len;
        const [x1] = v1.convertToViewportPoint((tr[4] || 0) + rawW * ux, (tr[5] || 0) + rawW * uy);
        x = Math.min(x0, x1);
        w = Math.abs(x1 - x0);
      }
      tokens.push({ s, x, y: y0, w });
    }

    tokens.sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: Array<{ y: number; items: PdfRawToken[] }> = [];
    for (const it of tokens) {
      const lastRow = rows[rows.length - 1];
      if (lastRow && Math.abs(lastRow.y - it.y) <= 4.5) {
        lastRow.items.push(it);
      } else {
        rows.push({ y: it.y, items: [it] });
      }
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let totalW = 0;
    let totalChars = 0;
    for (const t of tokens) {
      if (t.x < minX) minX = t.x;
      const right = t.x + Math.max(t.w, t.s.length * 4);
      if (right > maxX) maxX = right;
      if (t.w > 0 && t.s.length > 0) {
        totalW += t.w;
        totalChars += t.s.length;
      }
    }
    if (!Number.isFinite(minX)) minX = 0;
    const spanW = Math.max(200, maxX - minX);
    const estCharW = totalChars > 0 ? Math.max(3.0, Math.min(7.5, totalW / totalChars)) : 4.5;
    const charStep = Math.max(estCharW, spanW / 210);

    const lines = rows.map((r) => formatPdfRowLayout(r.items, minX, charStep)).filter(Boolean);
    if (lines.length > 0) {
      pageTexts.push(numPages > 1 ? `[Página ${p}]\n${lines.join('\n')}` : lines.join('\n'));
    }
  }

  const text = pageTexts.join('\n\n');
  let pdfDataUrl: string | undefined;
  if (file.size <= 4 * 1024 * 1024) {
    const rawUrl = await blobToDataUrl(file).catch(() => '');
    const b64Idx = rawUrl.indexOf(';base64,');
    if (b64Idx >= 0) {
      pdfDataUrl = 'data:application/pdf;base64,' + rawUrl.slice(b64Idx + 8);
    }
  }

  const renderedImages: string[] = [];
  if (text.trim().length < 80 || !pdfDataUrl) {
    for (const page of pages.slice(0, 3)) {
      const v0 = page.getViewport({ scale: 1 });
      const scale = Math.min(2.5, 1800 / Math.max(v0.width || 1, v0.height || 1));
      const v = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(v.width));
      canvas.height = Math.max(1, Math.round(v.height));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport: v, canvas }).promise;
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
        if (blob) renderedImages.push(await blobToDataUrl(blob));
      }
    }
  }

  return { text, renderedImages, pdfDataUrl };
}

async function extractSpreadsheetRawText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', raw: false });
  const parts: string[] = [];

  for (const sheetName of wb.SheetNames.slice(0, 5)) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const matrix = XLSX.utils.sheet_to_json<string[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });

    const merges = ws['!merges'] || [];
    for (const m of merges) {
      let val = '';
      for (let r = m.s.r; r <= m.e.r && !val; r++) {
        for (let c = m.s.c; c <= m.e.c && !val; c++) {
          const candidate = String(matrix[r]?.[c] ?? '').trim();
          if (candidate) val = candidate;
        }
      }
      if (!val) continue;
      for (let r = m.s.r; r <= m.e.r; r++) {
        const row = matrix[r];
        if (!row) continue;
        for (let c = m.s.c; c <= m.e.c; c++) {
          row[c] = val;
        }
      }
    }

    const lines = matrix
      .map((row) => {
        const trimmed = row.map((c) => String(c ?? '').trim());
        while (trimmed.length > 0 && !trimmed[trimmed.length - 1]) {
          trimmed.pop();
        }
        return trimmed.some(Boolean) ? trimmed.join(' | ') : '';
      })
      .filter(Boolean);

    if (lines.length > 0) {
      parts.push(`[Planilha ${sheetName}]\n${lines.join('\n')}`);
    }
  }

  return parts.join('\n\n');
}

export async function prepareUploadedFiles(files: File[]): Promise<PreparedAttachments> {
  const images: string[] = [];
  const documents: string[] = [];
  const textSections: string[] = [];

  const isImgFile = (x: File) =>
    x.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(x.name);
  const isPdfFile = (x: File) => /pdf/i.test(x.type) || /\.pdf$/i.test(x.name);
  const isSpreadsheetFile = (x: File) =>
    /\.(xlsx|xls|ods)$/i.test(x.name) ||
    /spreadsheet|excel|officedocument\.spreadsheetml/i.test(x.type);

  for (const file of files.slice(0, 4)) {
    try {
      if (isImgFile(file)) {
        const dataUrl = await shrinkImageToDataUrl(file);
        if (dataUrl && images.length < 3) {
          images.push(dataUrl);
        }
        continue;
      }

      if (isPdfFile(file)) {
        try {
          const pdfRes = await extractPdfRawContent(file);
          if (pdfRes.pdfDataUrl && documents.length < 2) {
            documents.push(pdfRes.pdfDataUrl);
          }
          if (pdfRes.text.trim()) {
            textSections.push(`\n[PDF ${file.name.slice(0, 32)}]\n${pdfRes.text}`);
          }
          for (const img of pdfRes.renderedImages) {
            if (images.length < 3) images.push(img);
          }
        } catch {
          if (file.size <= 4 * 1024 * 1024 && documents.length < 2) {
            const rawUrl = await blobToDataUrl(file).catch(() => '');
            const b64Idx = rawUrl.indexOf(';base64,');
            if (b64Idx >= 0) {
              documents.push('data:application/pdf;base64,' + rawUrl.slice(b64Idx + 8));
            }
          }
        }
        continue;
      }

      if (isSpreadsheetFile(file)) {
        const sheetText = await extractSpreadsheetRawText(file);
        if (sheetText.trim()) {
          textSections.push(`\n[Arquivo ${file.name.slice(0, 32)}]\n${sheetText}`);
        }
        continue;
      }

      const rawText = await file.text();
      if (rawText.trim()) {
        textSections.push(`\n[Arquivo ${file.name.slice(0, 32)}]\n${rawText}`);
      }
    } catch {
      // ignore unreadable file
    }
  }

  return {
    extractedText: textSections.join('\n').slice(0, 32000),
    images,
    documents,
  };
}

import type { ExportUrlsResponse } from '../types/domain';

export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const LOW_RES_THRESHOLD_PX = 800;
const THUMB_MAX_DIM = 320;

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']);
const HEIC_MIME_TYPES = new Set(['image/heic', 'image/heif', 'image/heic-sequence', 'image/heif-sequence']);
const DIRECT_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export interface ProcessedImageResult {
  originalBlob: Blob;
  originalMimeType: string;
  originalFilename: string;
  thumbBlob: Blob;
  thumbMimeType: string;
  fileHash: string;
  width: number;
  height: number;
  isLowRes: boolean;
  wasHeicConverted: boolean;
}

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  if (idx < 0) return '';
  return filename.slice(idx + 1).toLowerCase();
}

export function isHeicFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();
  return ext === 'heic' || ext === 'heif' || HEIC_MIME_TYPES.has(mime);
}

export function isSupportedImageFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();
  return ALLOWED_EXTENSIONS.has(ext) || DIRECT_MIME_TYPES.has(mime) || HEIC_MIME_TYPES.has(mime);
}

export async function computeSha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function generateThumbnailAndDimensions(
  blob: Blob,
): Promise<{ width: number; height: number; thumbBlob: Blob }> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้ กรุณาลองเลือกรูปอื่น'));
      el.src = objectUrl;
    });

    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;

    const scale = Math.min(1, THUMB_MAX_DIM / Math.max(width, height, 1));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('เบราว์เซอร์ไม่รองรับการสร้างภาพตัวอย่าง (Canvas)');
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const thumbBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('ไม่สามารถสร้างภาพตัวอย่างได้'));
        },
        'image/jpeg',
        0.82,
      );
    });

    return { width, height, thumbBlob };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function processImageForUpload(
  file: File,
  onStage?: (stage: 'converting' | 'hashing' | 'thumbnail') => void,
): Promise<ProcessedImageResult> {
  if (!isSupportedImageFile(file)) {
    throw new Error('รองรับเฉพาะไฟล์ .jpg, .jpeg, .png, .webp, .heic และ .heif เท่านั้น');
  }

  let workingBlob: Blob = file;
  let workingMime = (file.type || '').toLowerCase();
  let wasHeicConverted = false;

  if (isHeicFile(file)) {
    onStage?.('converting');
    try {
      const { default: heic2any } = await import('heic2any');
      const converted = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.92,
      });
      workingBlob = Array.isArray(converted) ? converted[0] : converted;
      workingMime = 'image/jpeg';
      wasHeicConverted = true;
    } catch {
      throw new Error(
        'ไม่สามารถแปลงไฟล์ HEIC บนเบราว์เซอร์นี้ได้ แนะนำให้เปิดผ่าน Safari / Chrome หรือบันทึกเป็น JPG ก่อนอัปโหลด',
      );
    }
  } else if (!DIRECT_MIME_TYPES.has(workingMime)) {
    const ext = getFileExtension(file.name);
    if (ext === 'png') workingMime = 'image/png';
    else if (ext === 'webp') workingMime = 'image/webp';
    else workingMime = 'image/jpeg';
  }

  if (workingBlob.size > MAX_FILE_SIZE_BYTES) {
    throw new Error('ขนาดไฟล์เกิน 15 MB กรุณาลดขนาดภาพก่อนอัปโหลด');
  }

  onStage?.('hashing');
  const fileHash = await computeSha256Hex(workingBlob);

  onStage?.('thumbnail');
  const { width, height, thumbBlob } = await generateThumbnailAndDimensions(workingBlob);

  return {
    originalBlob: workingBlob,
    originalMimeType: workingMime,
    originalFilename: file.name,
    thumbBlob,
    thumbMimeType: 'image/jpeg',
    fileHash,
    width,
    height,
    isLowRes: width < LOW_RES_THRESHOLD_PX || height < LOW_RES_THRESHOLD_PX,
    wasHeicConverted,
  };
}

export function uploadBlobToPresignedUrl(
  url: string,
  blob: Blob,
  contentType: string,
  onProgress?: (percent: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Type', contentType);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && onProgress) {
        onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(100);
        resolve();
      } else {
        reject(new Error(`อัปโหลดไฟล์ไปยังพื้นที่จัดเก็บไม่สำเร็จ (HTTP ${xhr.status})`));
      }
    };

    xhr.onerror = () => {
      reject(
        new Error(
          'การเชื่อมต่ออัปโหลดขัดข้อง (อาจเกิดจากเครือข่ายหรือการตั้งค่า R2 CORS)',
        ),
      );
    };

    xhr.send(blob);
  });
}

function buildOrderSummaryText(data: ExportUrlsResponse): string {
  const { order, product, fields, files } = data;
  const lines: string[] = [
    '====================================================',
    `YIMORY STUDIO — ORDER EXPORT SUMMARY`,
    '====================================================',
    `Order Code    : ${order.order_code}`,
    `Status        : ${order.status}`,
    `Channel       : ${order.channel}`,
    `External Ref  : ${order.external_ref ?? '-'}`,
    `Customer Name : ${order.customer_name ?? '-'}`,
    `Product       : ${product.name} (${product.slug})`,
    `Submitted At  : ${order.submitted_at ?? '-'}`,
    `Exported At   : ${new Date().toISOString()}`,
    '',
    '--- SELECTED VARIANTS ---',
  ];

  for (const variantDef of product.variants ?? []) {
    const val = order.selected_variant?.[variantDef.key];
    const opt = variantDef.options?.find((o) => o.value === val);
    lines.push(`${variantDef.label} (${variantDef.key}): ${opt ? `${opt.label} [${val}]` : val ?? '-'}`);
  }

  lines.push('', '--- CUSTOM FIELDS ---');
  for (const f of fields) {
    const val = order.field_values?.[f.field_key] ?? '';
    lines.push(`${f.label_th} (${f.field_key}): ${val || '-'}`);
  }

  if (order.customer_note && !order.field_values?.customer_note) {
    lines.push(`หมายเหตุ (customer_note): ${order.customer_note}`);
  }

  // เช็กรูปซ้ำจาก fileHash
  const hashCounts = new Map<string, number>();
  for (const file of files) {
    hashCounts.set(file.fileHash, (hashCounts.get(file.fileHash) ?? 0) + 1);
  }

  lines.push('', `--- FILES (${files.length}) ---`);
  for (const f of files) {
    const flags: string[] = [];
    if ((f.width && f.width < LOW_RES_THRESHOLD_PX) || (f.height && f.height < LOW_RES_THRESHOLD_PX)) {
      flags.push('LOW_RES');
    }
    if ((hashCounts.get(f.fileHash) ?? 0) > 1) {
      flags.push('DUPLICATE');
    }
    const sizeKb = Math.round(f.fileSizeBytes / 1024);
    const dim = f.width && f.height ? `${f.width}x${f.height}px` : 'unknown';
    const flagStr = flags.length > 0 ? ` [${flags.join(', ')}]` : '';
    lines.push(
      `${f.renamedFilename} | ${f.labelDisplay} | ${dim} | ${sizeKb} KB${flagStr}`,
    );
  }

  lines.push('');
  return lines.join('\n');
}

export async function exportOrderAsZip(
  exportData: ExportUrlsResponse,
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const { strToU8, zipSync } = await import('fflate');
  const { order, files } = exportData;
  const total = files.length;
  const zipEntries: Record<string, Uint8Array | [Uint8Array, { level: 0 | 6 }]> = {};

  // เพิ่ม order_summary.txt
  const summaryText = buildOrderSummaryText(exportData);
  zipEntries['order_summary.txt'] = [strToU8(summaryText), { level: 6 }];

  // ดาวน์โหลดทีละชุด (สูงสุด 3 ไฟล์พร้อมกัน) เพื่อประหยัด RAM บนเบราว์เซอร์
  let completed = 0;
  const concurrency = 3;
  let cursor = 0;

  async function worker() {
    while (cursor < files.length) {
      const idx = cursor++;
      const item = files[idx];
      const res = await fetch(item.downloadUrl);
      if (!res.ok) {
        throw new Error(`ดาวน์โหลดไฟล์ ${item.renamedFilename} ไม่สำเร็จ (HTTP ${res.status})`);
      }
      const buf = new Uint8Array(await res.arrayBuffer());
      // level: 0 (store) เพราะรูปภาพถูกบีบอัดมาแล้ว ทำให้รวม ZIP เร็วมากและไม่กิน CPU
      zipEntries[item.renamedFilename] = [buf, { level: 0 }];
      completed += 1;
      onProgress?.(completed, total);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(files.length, 1)) }, () => worker()),
  );

  const zipped = zipSync(zipEntries);
  const blob = new Blob([zipped], { type: 'application/zip' });
  const downloadUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `${order.order_code}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 5000);
  }
}

/**
 * สร้างภาพดราฟต์สำหรับตรวจแบบ (Phase 2) โดยย่อความละเอียดสูงสุด 1600px
 * และประทับลายน้ำแนวทแยง "YIMORY • PREVIEW ONLY" ฝั่งเบราว์เซอร์ก่อนอัปโหลดขึ้น R2
 */
export async function createWatermarkedProofBlob(
  file: File,
  watermarkText = 'YIMORY • PREVIEW ONLY',
): Promise<{ blob: Blob; mimeType: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ดราฟต์ได้'));
      el.src = objectUrl;
    });

    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const width = Math.max(1, Math.round(img.naturalWidth * scale));
    const height = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('เบราว์เซอร์ไม่รองรับ Canvas สำหรับติดลายน้ำ');

    ctx.drawImage(img, 0, 0, width, height);

    // ประทับลายน้ำแนวทแยงแบบโปร่งแสง
    ctx.save();
    const fontSize = Math.max(18, Math.round(Math.min(width, height) * 0.038));
    ctx.font = `600 ${fontSize}px Inter, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.strokeStyle = 'rgba(44, 42, 41, 0.22)';
    ctx.lineWidth = Math.max(1, Math.round(fontSize * 0.04));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.translate(width / 2, height / 2);
    ctx.rotate(-Math.PI / 6);

    const stepX = fontSize * 12;
    const stepY = fontSize * 5.2;
    const diag = Math.hypot(width, height);

    for (let y = -diag; y <= diag; y += stepY) {
      for (let x = -diag; x <= diag; x += stepX) {
        ctx.strokeText(watermarkText, x, y);
        ctx.fillText(watermarkText, x, y);
      }
    }
    ctx.restore();

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result);
          else reject(new Error('ไม่สามารถสร้างไฟล์ดราฟต์ติดลายน้ำได้'));
        },
        'image/jpeg',
        0.86,
      );
    });

    return { blob, mimeType: 'image/jpeg' };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

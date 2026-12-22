export const ALLOWED_UPLOAD_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export const MAX_ORIGINAL_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_THUMB_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export function extFromMimeType(mimeType: string): string {
  switch (mimeType.toLowerCase()) {
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/jpeg':
    case 'image/jpg':
    default:
      return 'jpg';
  }
}

export function buildRenamedFilename(
  orderCode: string,
  sortOrder: number,
  slotKey: string,
  mimeType: string,
): string {
  const paddedOrder = String(sortOrder).padStart(2, '0');
  const safeOrderCode = orderCode.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSlotKey = slotKey.replace(/[^a-zA-Z0-9_-]/g, '');
  const ext = extFromMimeType(mimeType);
  return `${safeOrderCode}_${paddedOrder}_${safeSlotKey}.${ext}`;
}

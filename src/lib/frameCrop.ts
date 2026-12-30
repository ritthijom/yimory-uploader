import type { CSSProperties } from 'react';
import type { OrderUpload } from '../types/domain';

export type FrameOrientation = 'portrait' | 'landscape';

export interface FrameTransform {
  orientation: FrameOrientation;
  /** Scale factor 1.0 .. 2.5 */
  zoom: number;
  /** Horizontal offset -50 .. 50 (0 = centered) */
  panX: number;
  /** Vertical offset -50 .. 50 (0 = centered) */
  panY: number;
}

export const DEFAULT_SHIPPING_FEE_THB = 50;

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function resolveSlotOrientation(
  slotKey: string,
  fieldValues: Record<string, string>,
  upload?: OrderUpload,
): FrameOrientation {
  const saved = fieldValues[`orient_${slotKey}`];
  if (saved === 'landscape' || saved === 'portrait') return saved;
  if (upload?.width && upload?.height && upload.width > upload.height * 1.05) {
    return 'landscape';
  }
  return 'portrait';
}

export function resolveFrameTransform(
  slotKey: string,
  fieldValues: Record<string, string>,
  upload?: OrderUpload,
): FrameTransform {
  const orientation = resolveSlotOrientation(slotKey, fieldValues, upload);
  const rawCrop = fieldValues[`crop_${slotKey}`];
  if (!rawCrop) {
    return { orientation, zoom: 1, panX: 0, panY: 0 };
  }
  try {
    const parsed = JSON.parse(rawCrop) as Partial<FrameTransform>;
    return {
      orientation,
      zoom: clamp(Number(parsed.zoom) || 1, 1, 2.5),
      panX: clamp(Number(parsed.panX) || 0, -50, 50),
      panY: clamp(Number(parsed.panY) || 0, -50, 50),
    };
  } catch {
    return { orientation, zoom: 1, panX: 0, panY: 0 };
  }
}

export function serializeFrameCrop(crop: { zoom: number; panX: number; panY: number }): string {
  return JSON.stringify({
    zoom: Number(clamp(crop.zoom, 1, 2.5).toFixed(2)),
    panX: Math.round(clamp(crop.panX, -50, 50)),
    panY: Math.round(clamp(crop.panY, -50, 50)),
  });
}

export function isCropModified(transform: FrameTransform): boolean {
  return transform.zoom > 1.01 || Math.abs(transform.panX) > 1 || Math.abs(transform.panY) > 1;
}

/**
 * Shared CSS transform so Customer Preview (Step 1 & 3), Crop Modal,
 * and Admin Detail Drawer render the EXACT same framed print crop.
 */
export function getFrameImageStyle(transform: FrameTransform): CSSProperties {
  const posX = clamp(50 - transform.panX, 0, 100);
  const posY = clamp(50 - transform.panY, 0, 100);
  return {
    objectFit: 'cover',
    objectPosition: `${posX}% ${posY}%`,
    transform: transform.zoom > 1 ? `scale(${transform.zoom})` : undefined,
    transformOrigin: `${posX}% ${posY}%`,
  };
}

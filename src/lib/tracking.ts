export interface CourierOption {
  value: string;
  label: string;
  buildUrl: (trackingNumber: string) => string;
}

export const COURIER_OPTIONS: CourierOption[] = [
  {
    value: 'flash',
    label: 'Flash Express',
    buildUrl: (code) =>
      `https://www.flashexpress.co.th/fle/tracking?se=${encodeURIComponent(code)}`,
  },
  {
    value: 'thailandpost',
    label: 'ไปรษณีย์ไทย (EMS / ลงทะเบียน)',
    buildUrl: (code) =>
      `https://track.thailandpost.co.th/?trackNumber=${encodeURIComponent(code)}`,
  },
  {
    value: 'jnt',
    label: 'J&T Express',
    buildUrl: (code) =>
      `https://www.jtexpress.co.th/service/track?waybillNo=${encodeURIComponent(code)}`,
  },
  {
    value: 'kex',
    label: 'KEX (Kerry Express)',
    buildUrl: (code) =>
      `https://th.kex-express.com/th/track/?track=${encodeURIComponent(code)}`,
  },
  {
    value: 'spx',
    label: 'SPX (Shopee Express)',
    buildUrl: (code) => `https://spx.co.th/track?${encodeURIComponent(code)}`,
  },
  {
    value: 'other',
    label: 'ขนส่งอื่น ๆ (เช็กผ่าน 17TRACK)',
    buildUrl: (code) => `https://t.17track.net/th#nums=${encodeURIComponent(code)}`,
  },
];

export function getCourierOption(carrierKey?: string | null): CourierOption {
  return (
    COURIER_OPTIONS.find((c) => c.value === carrierKey) ??
    COURIER_OPTIONS[COURIER_OPTIONS.length - 1]
  );
}

export function getTrackingUrl(carrierKey: string | undefined, trackingNumber: string): string {
  const cleanCode = trackingNumber.trim();
  const courier = getCourierOption(carrierKey);
  return courier.buildUrl(cleanCode);
}

export function buildShippedNotifyMessage(params: {
  orderCode: string;
  customerName?: string | null;
  carrierKey?: string;
  trackingNumber: string;
}): string {
  const courier = getCourierOption(params.carrierKey);
  const trackUrl = courier.buildUrl(params.trackingNumber.trim());
  const greeting = params.customerName?.trim()
    ? `สวัสดีค่ะ คุณ ${params.customerName.trim()} 💛✨`
    : 'สวัสดีค่ะ 💛✨';
  return [
    greeting,
    `ทางร้าน YIMORY จัดส่งกรอบรูปสั่งทำ (ออเดอร์ ${params.orderCode}) เรียบร้อยแล้วนะคะ 📦🚚`,
    '',
    `ขนส่ง: ${courier.label}`,
    `เลขพัสดุ: ${params.trackingNumber.trim()}`,
    `เช็กสถานะพัสดุได้ที่: ${trackUrl}`,
    '',
    'ขอบพระคุณที่ไว้วางใจ YIMORY Studio นะคะ 🫶',
  ].join('\n');
}

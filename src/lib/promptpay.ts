/**
 * EMVCo Thai PromptPay QR Payload Generator (Bank of Thailand standard)
 * Supports:
 * - 10-digit Thai mobile number (e.g. 0812345678 -> 0066812345678, subtag 01)
 * - 13-digit National ID / Tax ID (subtag 02)
 * - 15-digit e-Wallet ID (subtag 03)
 */

export type PromptPayTargetType = 'MOBILE' | 'NATIONAL_ID' | 'EWALLET';

export interface ParsedPromptPayId {
  digits: string;
  type: PromptPayTargetType;
  display: string;
}

function tlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * Standard CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF)
 */
export function crc16CcittFalse(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i++) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function sanitizePromptPayDigits(raw: string): string {
  return raw.replace(/\D/g, '');
}

export function parsePromptPayId(raw: string): ParsedPromptPayId | null {
  const digits = sanitizePromptPayDigits(raw);

  // Thai mobile number (10 digits starting with 0, e.g., 06x, 08x, 09x)
  if (digits.length === 10 && digits.startsWith('0')) {
    return {
      digits,
      type: 'MOBILE',
      display: `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`,
    };
  }

  // Thai National ID / Juristic Tax ID (13 digits)
  if (digits.length === 13) {
    return {
      digits,
      type: 'NATIONAL_ID',
      display: `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`,
    };
  }

  // e-Wallet ID (15 digits)
  if (digits.length === 15) {
    return {
      digits,
      type: 'EWALLET',
      display: digits,
    };
  }

  return null;
}

export function generatePromptPayPayload(rawTarget: string, amount?: number): string | null {
  const parsed = parsePromptPayId(rawTarget);
  if (!parsed) return null;

  let targetTag = '01';
  let targetValue = '';

  if (parsed.type === 'MOBILE') {
    targetTag = '01';
    // Strip leading '0' and prefix '0066' -> 13 digits total
    targetValue = `0066${parsed.digits.slice(1)}`;
  } else if (parsed.type === 'NATIONAL_ID') {
    targetTag = '02';
    targetValue = parsed.digits;
  } else {
    targetTag = '03';
    targetValue = parsed.digits;
  }

  const normalizedAmount =
    typeof amount === 'number' && Number.isFinite(amount) && amount > 0
      ? Number(amount.toFixed(2))
      : null;

  const merchantAccountInfo = [
    tlv('00', 'A000000677010111'), // PromptPay AID
    tlv(targetTag, targetValue),
  ].join('');

  const payloadParts = [
    tlv('00', '01'), // Payload Format Indicator
    tlv('01', normalizedAmount !== null ? '12' : '11'), // 12 = Dynamic (locked amount), 11 = Static
    tlv('29', merchantAccountInfo), // Merchant Account Info (PromptPay)
    tlv('58', 'TH'), // Country Code
    tlv('53', '764'), // Transaction Currency (THB)
  ];

  if (normalizedAmount !== null) {
    payloadParts.push(tlv('54', normalizedAmount.toFixed(2)));
  }

  const bodyWithCrcPrefix = `${payloadParts.join('')}6304`;
  const crc = crc16CcittFalse(bodyWithCrcPrefix);
  return `${bodyWithCrcPrefix}${crc}`;
}

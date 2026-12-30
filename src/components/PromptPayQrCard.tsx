import { Check, Copy, Download, PencilLine, QrCode, Share2 } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  generatePromptPayPayload,
  parsePromptPayId,
  sanitizePromptPayDigits,
} from '../lib/promptpay';

interface PromptPayQrCardProps {
  promptPayId: string;
  accountName: string;
  amount: number;
  onChangePromptPayId: (nextId: string) => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Draws the official-style crisp vector PromptPay ("พร้อมเพย์ | PromptPay") badge
 */
function drawPromptPayBadge(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  topY: number,
  width: number,
  height: number,
) {
  const navy = '#113A6D';
  const x = centerX - width / 2;
  const y = topY;

  ctx.save();

  // Outer crisp rectangular frame
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(x, y, width, height);
  ctx.lineWidth = Math.max(2.5, height * 0.038);
  ctx.strokeStyle = navy;
  ctx.strokeRect(x, y, width, height);

  // Inner left navy pill/block for "Prompt"
  const pad = Math.round(height * 0.14);
  const blockW = Math.round((width - pad * 2) * 0.56);
  const blockH = Math.round(height * 0.52);
  const blockX = x + pad;
  const blockY = y + height - pad - blockH;

  ctx.fillStyle = navy;
  ctx.fillRect(blockX, blockY, blockW, blockH);

  // "Prompt" in white inside navy block
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(blockH * 0.72)}px "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Prompt', blockX + blockW / 2, blockY + blockH / 2 + 1);

  // Right side: Thai "พร้อมเพย์" above bold "Pay"
  const rightCenterX = blockX + blockW + (width - pad - (blockX + blockW)) / 2;

  ctx.fillStyle = navy;
  ctx.font = `700 ${Math.round(height * 0.21)}px "Noto Sans Thai", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('พร้อมเพย์', rightCenterX, y + pad + Math.round(height * 0.11));

  ctx.font = `800 ${Math.round(blockH * 0.88)}px "Inter", system-ui, sans-serif`;
  ctx.fillText('Pay', rightCenterX, blockY + blockH / 2 + 2);

  ctx.restore();
}

/**
 * Draws the Thai QR Payment center emblem inside the QR code
 * Kept compact (~14% of QR width) with QR errorCorrectionLevel='H' (30% redundancy)
 * so every Thai banking app scans instantaneously.
 */
function drawThaiQrCenterMark(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  size: number,
) {
  const half = size / 2;
  const navy = '#113A6D';
  const teal = '#16A394';

  ctx.save();

  // Pure white backing with subtle rounded corners so QR modules around it stay sharp
  drawRoundedRect(ctx, centerX - half, centerY - half, size, size, Math.round(size * 0.18));
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  const innerPad = Math.round(size * 0.12);
  const iconSize = size - innerPad * 2;
  const ix = centerX - iconSize / 2;
  const iy = centerY - iconSize / 2;
  const strokeW = Math.max(4, Math.round(iconSize * 0.13));

  // Navy rounded outer frame
  drawRoundedRect(ctx, ix + strokeW / 2, iy + strokeW / 2, iconSize - strokeW, iconSize - strokeW, Math.round(iconSize * 0.2));
  ctx.strokeStyle = navy;
  ctx.lineWidth = strokeW;
  ctx.stroke();

  // White notches on left, top, right, bottom (giving the signature Thai QR cross/finder look)
  const notch = Math.round(iconSize * 0.22);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(centerX - notch / 2, iy - 1, notch, strokeW + 2);
  ctx.fillRect(ix - 1, centerY - notch / 2, strokeW + 2, notch);

  // Inner small accent bars
  ctx.fillStyle = navy;
  const dot = Math.round(iconSize * 0.16);
  ctx.fillRect(ix + strokeW + 3, iy + strokeW + 3, dot, dot);
  ctx.fillRect(ix + iconSize - strokeW - dot - 3, iy + strokeW + 3, dot, dot);
  ctx.fillRect(ix + strokeW + 3, iy + iconSize - strokeW - dot - 3, dot, dot);

  // Iconic teal bottom-right corner triangle
  ctx.fillStyle = teal;
  ctx.beginPath();
  ctx.moveTo(centerX + iconSize * 0.04, iy + iconSize - strokeW * 0.3);
  ctx.lineTo(ix + iconSize + 1, iy + iconSize - strokeW * 0.3);
  ctx.lineTo(centerX + iconSize * 0.18, centerY + iconSize * 0.05);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

async function renderOfficialPromptPayCard(params: {
  payload: string;
  amount: number;
  accountName: string;
  promptPayDisplay: string;
}): Promise<{ dataUrl: string; blob: Blob | null }> {
  const { payload, amount, accountName, promptPayDisplay } = params;
  const W = 760;
  const H = 1220;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', blob: null };
  }

  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  // 1. Clean pure white background (high-trust bank-style look matching reference)
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // 2. Top PromptPay Logo Badge (replaces bank logo for customer trust)
  drawPromptPayBadge(ctx, W / 2, 76, 290, 96);

  // 3. Clear Thai heading & subtitle (matching reference layout)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = '#1E242B';
  ctx.font = '700 40px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText('สแกน QR เพื่อโอนเข้าบัญชี', W / 2, 224);

  ctx.fillStyle = '#525B66';
  ctx.font = '400 24px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText('QR นี้ใช้สำหรับโอนเงินไปยังหมายเลขพร้อมเพย์ผู้รับเงิน', W / 2, 274);

  // 4. HUGE crisp QR Code (~74% of card width, matching reference image 2)
  const qrSize = 576;
  const qrX = Math.round((W - qrSize) / 2);
  const qrY = 320;

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload, {
    width: qrSize,
    margin: 1,
    errorCorrectionLevel: 'H',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // Crisp Thai QR center mark inside the huge QR
  drawThaiQrCenterMark(ctx, W / 2, qrY + qrSize / 2, 88);

  // 5. Locked Payment Amount (clear & prominent right under the QR)
  const hasLockedAmount = amount > 0;
  let infoTopY = qrY + qrSize + 44;

  if (hasLockedAmount) {
    const amountStr = `฿${amount.toLocaleString('th-TH', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
    const pillW = 360;
    const pillH = 74;
    drawRoundedRect(ctx, (W - pillW) / 2, infoTopY, pillW, pillH, 37);
    ctx.fillStyle = '#F0F5FB';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#D5E2F1';
    ctx.stroke();

    ctx.fillStyle = '#113A6D';
    ctx.font = '700 40px "Inter", "Noto Sans Thai", system-ui, sans-serif';
    ctx.fillText(amountStr, W / 2, infoTopY + pillH / 2 + 1);

    infoTopY += pillH + 38;
  } else {
    infoTopY += 16;
  }

  // 6. Recipient Details (matching reference image 2 hierarchy)
  ctx.fillStyle = '#7A838E';
  ctx.font = '500 24px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText('โอนไปยังพร้อมเพย์หมายเลข', W / 2, infoTopY);

  ctx.fillStyle = '#1E242B';
  ctx.font = '700 32px "Inter", "Noto Sans Thai", system-ui, sans-serif';
  ctx.fillText(promptPayDisplay, W / 2, infoTopY + 44);

  ctx.fillStyle = '#1E242B';
  ctx.font = '700 32px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText(accountName || 'นาย ฤทธิกุล จ๋อมแก้ว', W / 2, infoTopY + 94);

  // Subtle bottom promptpay footer line
  ctx.fillStyle = '#8F98A3';
  ctx.font = '500 20px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText('THAI QR PAYMENT • สแกนจ่ายได้ทุกแอปธนาคาร', W / 2, H - 46);

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png'),
  );

  return { dataUrl, blob };
}

export function PromptPayQrCard({
  promptPayId,
  accountName,
  amount,
  onChangePromptPayId,
}: PromptPayQrCardProps) {
  const parsed = useMemo(() => parsePromptPayId(promptPayId), [promptPayId]);
  const payload = useMemo(
    () => (parsed ? generatePromptPayPayload(parsed.digits, amount > 0 ? amount : undefined) : null),
    [parsed, amount],
  );

  const [editingId, setEditingId] = useState<boolean>(false);
  const [draftId, setDraftId] = useState<string>(promptPayId);
  const [cardDataUrl, setCardDataUrl] = useState<string>('');
  const blobRef = useRef<Blob | null>(null);

  const [copiedImg, setCopiedImg] = useState<boolean>(false);
  const [actionHint, setActionHint] = useState<string | null>(null);

  useEffect(() => {
    setDraftId(promptPayId);
  }, [promptPayId]);

  useEffect(() => {
    let cancelled = false;
    if (!payload || !parsed) {
      setCardDataUrl('');
      blobRef.current = null;
      return;
    }

    void renderOfficialPromptPayCard({
      payload,
      amount,
      accountName,
      promptPayDisplay: parsed.display,
    }).then(({ dataUrl, blob }) => {
      if (!cancelled) {
        setCardDataUrl(dataUrl);
        blobRef.current = blob;
      }
    });

    return () => {
      cancelled = true;
    };
  }, [payload, parsed, amount, accountName]);

  const draftDigits = sanitizePromptPayDigits(draftId);
  const draftParsed = parsePromptPayId(draftDigits);

  const canShareFiles = useMemo(() => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
    if (typeof navigator.canShare !== 'function') return false;
    try {
      const dummy = new File([new Uint8Array([0])], 'qr.png', { type: 'image/png' });
      return navigator.canShare({ files: [dummy] });
    } catch {
      return false;
    }
  }, []);

  const handleSaveDraftId = () => {
    if (!draftParsed) return;
    onChangePromptPayId(draftParsed.digits);
    setEditingId(false);
    setActionHint(null);
  };

  const handleCopyQrImage = async () => {
    const blob = blobRef.current;
    if (!blob) return;
    setActionHint(null);
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedImg(true);
        setTimeout(() => setCopiedImg(false), 2400);
        return;
      }
      throw new Error('Clipboard image not supported');
    } catch {
      setActionHint('เบราว์เซอร์นี้ไม่รองรับคัดลอกรูปตรง ๆ กด "บันทึกรูป" หรือ "แชร์รูป" แทนได้เลยครับ');
    }
  };

  const handleDownloadPng = () => {
    if (!cardDataUrl) return;
    const link = document.createElement('a');
    link.href = cardDataUrl;
    link.download = `PromptPay-QR-${Math.max(0, Math.round(amount))}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleShareQr = async () => {
    const blob = blobRef.current;
    if (!blob) return;
    setActionHint(null);
    try {
      const file = new File([blob], `PromptPay-QR-${Math.max(0, Math.round(amount))}.png`, {
        type: 'image/png',
      });
      await navigator.share({
        files: [file],
        title: `QR พร้อมเพย์ ฿${amount.toLocaleString('th-TH')}`,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      handleDownloadPng();
    }
  };

  const showSetupForm = !parsed || editingId;

  return (
    <div className="rounded-2xl border border-yimory-border bg-yimory-bg/65 p-4 space-y-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="h-4 w-4 text-yimory-coral" />
          <h4 className="text-sm font-semibold text-yimory-ink">
            QR พร้อมเพย์ล็อกยอด
          </h4>
        </div>
        {parsed && !editingId && (
          <button
            type="button"
            onClick={() => setEditingId(true)}
            className="inline-flex items-center gap-1 text-xs font-medium text-yimory-muted hover:text-yimory-coral"
          >
            <PencilLine className="h-3.5 w-3.5" />
            แก้พร้อมเพย์
          </button>
        )}
      </div>

      {showSetupForm ? (
        <div className="space-y-2.5 rounded-xl border border-yimory-border bg-white p-3.5">
          <p className="text-xs leading-relaxed text-yimory-muted">
            กรอก <strong className="text-yimory-ink">เบอร์มือถือ 10 หลัก</strong> หรือ{' '}
            <strong className="text-yimory-ink">เลขบัตรประชาชน 13 หลัก</strong> ที่ผูกพร้อมเพย์ไว้
            เพื่อสร้าง QR ล็อกยอดอัตโนมัติ (ใช้เลขบัญชีตรง ๆ ไม่ได้ตามมาตรฐานธนาคาร)
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              inputMode="numeric"
              value={draftId}
              onChange={(e) => setDraftId(sanitizePromptPayDigits(e.target.value).slice(0, 15))}
              placeholder="เช่น 0963646949 หรือเลขบัตร 13 หลัก"
              className="input-minimal flex-1 py-2 font-mono text-sm"
            />
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!draftParsed}
                onClick={handleSaveDraftId}
                className="btn-primary px-4 py-2 text-xs sm:text-sm"
              >
                สร้าง QR
              </button>
              {parsed && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftId(promptPayId);
                    setEditingId(false);
                  }}
                  className="btn-secondary px-3 py-2 text-xs"
                >
                  ยกเลิก
                </button>
              )}
            </div>
          </div>
          {draftDigits.length > 0 && !draftParsed && (
            <p className="text-[11px] font-medium text-amber-700">
              กรุณากรอกเบอร์มือถือ 10 หลัก (ขึ้นต้นด้วย 0) หรือเลขบัตรฯ 13 หลัก (ตอนนี้ {draftDigits.length} หลัก)
            </p>
          )}
        </div>
      ) : (
        <>
          {/* Rendered Official-Style PromptPay QR Card */}
          <div className="mx-auto max-w-[300px] overflow-hidden rounded-2xl border border-yimory-border bg-white shadow-soft">
            {cardDataUrl ? (
              <img
                src={cardDataUrl}
                alt={`QR พร้อมเพย์ยอด ${amount} บาท`}
                className="block h-auto w-full select-none"
              />
            ) : (
              <div className="flex aspect-[3/5] items-center justify-center text-xs text-yimory-muted">
                กำลังสร้าง QR Code...
              </div>
            )}
          </div>

          {actionHint && (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              {actionHint}
            </p>
          )}

          {/* 1-Tap Copy / Share / Download Buttons */}
          <div className={`grid gap-2 ${canShareFiles ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <button
              type="button"
              disabled={!cardDataUrl}
              onClick={() => void handleCopyQrImage()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#113A6D] px-3 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-[#194C8C] active:scale-[0.97] disabled:opacity-50"
            >
              {copiedImg ? (
                <>
                  <Check className="h-4 w-4 text-emerald-300" />
                  คัดลอกแล้ว!
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" />
                  คัดลอกรูป QR
                </>
              )}
            </button>

            {canShareFiles && (
              <button
                type="button"
                disabled={!cardDataUrl}
                onClick={() => void handleShareQr()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-yimory-coral px-3 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-yimory-coral-hover active:scale-[0.97] disabled:opacity-50"
              >
                <Share2 className="h-4 w-4" />
                แชร์รูป
              </button>
            )}

            <button
              type="button"
              disabled={!cardDataUrl}
              onClick={handleDownloadPng}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-yimory-border bg-white px-3 py-2.5 text-xs sm:text-sm font-semibold text-yimory-ink transition hover:bg-yimory-sand/70 active:scale-[0.97] disabled:opacity-50"
            >
              <Download className="h-4 w-4" />
              บันทึกรูป
            </button>
          </div>
        </>
      )}
    </div>
  );
}

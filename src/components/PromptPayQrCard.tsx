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

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function renderBrandedQrCard(params: {
  payload: string;
  amount: number;
  accountName: string;
  promptPayDisplay: string;
}): Promise<{ dataUrl: string; blob: Blob | null }> {
  const { payload, amount, accountName, promptPayDisplay } = params;
  const W = 720;
  const H = 960;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', blob: null };
  }

  // Wait for Noto Sans Thai / Inter webfont if ready
  if (document.fonts?.ready) {
    await document.fonts.ready.catch(() => {});
  }

  // 1. Warm Ivory card background
  ctx.fillStyle = '#FAF7F1';
  ctx.fillRect(0, 0, W, H);

  // Outer card frame
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E9DFD3';
  ctx.stroke();

  // Clip inner card
  ctx.save();
  drawRoundedRect(ctx, 24, 24, W - 48, H - 48, 36);
  ctx.clip();

  // 2. Official Thai QR Payment deep navy top header
  ctx.fillStyle = '#113566';
  ctx.fillRect(24, 24, W - 48, 92);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px "Inter", "Noto Sans Thai", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('THAI QR PAYMENT  •  PromptPay', W / 2, 70);

  // 3. YIMORY Brand Logo
  const logoImg = await loadImage('/logo-full.png');
  if (logoImg && logoImg.naturalWidth > 0) {
    const targetH = 54;
    const targetW = (logoImg.naturalWidth / logoImg.naturalHeight) * targetH;
    ctx.drawImage(logoImg, (W - targetW) / 2, 138, targetW, targetH);
  } else {
    ctx.fillStyle = '#5A4032';
    ctx.font = '700 34px "Inter", "Noto Sans Thai", system-ui, sans-serif';
    ctx.fillText('yimory.', W / 2, 166);
  }

  // 4. Crisp QR Code container
  const qrBoxSize = 420;
  const qrBoxX = (W - qrBoxSize) / 2;
  const qrBoxY = 212;

  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#EFE6DA';
  ctx.stroke();

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, payload, {
    width: 376,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#111827',
      light: '#FFFFFF',
    },
  });
  ctx.drawImage(qrCanvas, qrBoxX + 22, qrBoxY + 22, 376, 376);

  // 5. Amount section (locked exact amount)
  const hasLockedAmount = amount > 0;
  const amountText = hasLockedAmount
    ? `฿${amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : 'ระบุยอดโอนเอง';

  // Badge pill
  const badgeText = hasLockedAmount ? 'ยอดชำระ (ล็อกยอดอัตโนมัติ)' : 'สแกนพร้อมเพย์เพื่อชำระเงิน';
  ctx.font = '600 20px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  const badgeW = ctx.measureText(badgeText).width + 44;
  drawRoundedRect(ctx, (W - badgeW) / 2, 654, badgeW, 38, 19);
  ctx.fillStyle = '#FDF1ED';
  ctx.fill();
  ctx.fillStyle = '#A65D45';
  ctx.fillText(badgeText, W / 2, 673);

  // Big bold total
  ctx.fillStyle = '#382B24';
  ctx.font = '700 54px "Inter", "Noto Sans Thai", system-ui, sans-serif';
  ctx.fillText(amountText, W / 2, 738);

  // Divider
  ctx.strokeStyle = '#EFE6DA';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(84, 786);
  ctx.lineTo(W - 84, 786);
  ctx.stroke();

  // 6. Account name & PromptPay ID
  ctx.fillStyle = '#382B24';
  ctx.font = '600 26px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText(accountName || 'YIMORY STUDIO', W / 2, 828);

  ctx.fillStyle = '#785F50';
  ctx.font = '500 22px "Inter", "Noto Sans Thai", system-ui, sans-serif';
  ctx.fillText(`พร้อมเพย์ : ${promptPayDisplay}`, W / 2, 864);

  // Footer
  ctx.fillStyle = '#9C877A';
  ctx.font = '500 18px "Noto Sans Thai", "Inter", system-ui, sans-serif';
  ctx.fillText('สแกนจ่ายได้ทุกแอปธนาคาร  •  โอนแล้วส่งสลิปในแชทได้เลยครับ', W / 2, 906);

  ctx.restore();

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

    void renderBrandedQrCard({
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
    link.download = `YIMORY-QR-${Math.max(0, Math.round(amount))}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleShareQr = async () => {
    const blob = blobRef.current;
    if (!blob) return;
    setActionHint(null);
    try {
      const file = new File([blob], `YIMORY-QR-${Math.max(0, Math.round(amount))}.png`, {
        type: 'image/png',
      });
      await navigator.share({
        files: [file],
        title: `QR ชำระเงิน YIMORY ฿${amount.toLocaleString('th-TH')}`,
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
              placeholder="เช่น 0812345678 หรือเลขบัตร 13 หลัก"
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
          {/* Rendered Branded QR Card */}
          <div className="mx-auto max-w-[260px] overflow-hidden rounded-2xl border border-yimory-border bg-white shadow-soft">
            {cardDataUrl ? (
              <img
                src={cardDataUrl}
                alt={`QR พร้อมเพย์ยอด ${amount} บาท`}
                className="block h-auto w-full select-none"
              />
            ) : (
              <div className="flex aspect-[3/4] items-center justify-center text-xs text-yimory-muted">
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
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#113566] px-3 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm transition hover:bg-[#194685] active:scale-[0.97] disabled:opacity-50"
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

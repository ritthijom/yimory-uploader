import { Check, Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { detectInAppBrowser } from '../lib/inAppBrowser';

export function InAppBrowserBanner() {
  const { isInApp, appName } = detectInAppBrowser();
  const [copied, setCopied] = useState(false);

  if (!isInApp) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // fallback
      window.prompt('คัดลอกลิงก์นี้ไปเปิดใน Safari หรือ Chrome:', window.location.href);
    }
  };

  return (
    <div className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-amber-950 shadow-soft">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="text-xs leading-relaxed sm:text-sm">
            <p className="font-medium">
              คุณกำลังเปิดลิงก์ผ่านแอป {appName ?? 'In-App Browser'}
            </p>
            <p className="text-amber-800/90">
              เพื่อให้อัปโหลดรูปจากคลังภาพ (โดยเฉพาะไฟล์จาก iPhone/HEIC) ได้ราบรื่นที่สุด
              แนะนำให้กดปุ่มเมนูมุมขวาบนแล้วเลือก <strong>“เปิดใน Safari / Chrome”</strong>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-amber-300 bg-white px-3.5 py-1.5 text-xs font-medium text-amber-900 transition hover:bg-amber-100"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              คัดลอกลิงก์แล้ว
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              คัดลอกลิงก์
            </>
          )}
        </button>
      </div>
    </div>
  );
}

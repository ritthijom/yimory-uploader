import { Check, Copy, ExternalLink, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import { detectInAppBrowser } from '../lib/inAppBrowser';

function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

function buildAndroidChromeIntentUrl(currentUrl: string): string {
  try {
    const u = new URL(currentUrl);
    const noScheme = `${u.host}${u.pathname}${u.search}${u.hash}`;
    return `intent://${noScheme}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(currentUrl)};end`;
  } catch {
    return currentUrl;
  }
}

export function InAppBrowserBanner() {
  const { isInApp, appName } = detectInAppBrowser();
  const [copied, setCopied] = useState(false);

  // สำหรับ LINE: เติมพารามิเตอร์ openExternalBrowser=1 เพื่อสั่งให้ LINE ดีดออกไปยัง Safari/Chrome อัตโนมัติ
  useEffect(() => {
    if (!isInApp || appName !== 'LINE') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('openExternalBrowser') !== '1') {
        url.searchParams.set('openExternalBrowser', '1');
        window.location.replace(url.toString());
      }
    } catch {
      // ignore invalid URL
    }
  }, [isInApp, appName]);

  if (!isInApp) return null;

  const android = isAndroidDevice();
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  const handleOpenExternal = () => {
    if (android) {
      window.location.href = buildAndroidChromeIntentUrl(currentUrl);
      return;
    }
    if (appName === 'LINE') {
      const url = new URL(currentUrl);
      url.searchParams.set('openExternalBrowser', '1');
      window.location.href = url.toString();
      return;
    }
    void handleCopy();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      window.prompt('คัดลอกลิงก์นี้ไปเปิดใน Safari หรือ Chrome:', currentUrl);
    }
  };

  return (
    <div className="mb-5 rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-4 text-amber-950 shadow-soft">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-200/80 text-amber-900">
            <Smartphone className="h-5 w-5" />
          </span>
          <div className="text-sm leading-relaxed">
            <p className="font-semibold">
              กำลังเปิดผ่านแอป {appName ?? 'In-App Browser'} (อาจเผลอปัดปิดหน้าจอได้ง่าย)
            </p>
            <p className="mt-0.5 text-xs sm:text-sm text-amber-900/90">
              {android ? (
                <>
                  กดปุ่ม <strong>“เปิดใน Chrome ทันที”</strong> เพื่อให้อัปโหลดรูปง่ายและไม่เผลอปิดหายค่ะ
                </>
              ) : (
                <>
                  แนะนำกดปุ่ม <strong>⋯ มุมขวาบน</strong> แล้วเลือก{' '}
                  <strong>“เปิดใน Safari / เบราว์เซอร์ภายนอก”</strong>{' '}
                  (รูปที่อัปโหลดไปแล้วระบบบันทึกไว้ให้ตลอด ไม่หายค่ะ)
                </>
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(android || appName === 'LINE') && (
            <button
              type="button"
              onClick={handleOpenExternal}
              className="btn-primary flex-1 px-4 py-2.5 text-sm sm:flex-initial"
            >
              <ExternalLink className="h-4 w-4" />
              {android ? 'เปิดใน Chrome ทันที' : 'เปิดในเบราว์เซอร์'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex flex-1 shrink-0 items-center justify-center gap-1.5 rounded-full border border-amber-300 bg-white px-4 py-2.5 text-sm font-medium text-amber-950 transition hover:bg-amber-100 active:scale-95 sm:flex-initial"
          >
            {copied ? (
              <>
                <Check className="h-4 w-4 text-emerald-600" />
                คัดลอกลิงก์แล้ว
              </>
            ) : (
              <>
                <Copy className="h-4 w-4" />
                คัดลอกลิงก์
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

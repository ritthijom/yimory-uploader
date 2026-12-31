import { Share, Smartphone, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/i.test(navigator.userAgent);
}

export function AdminInstallButton({
  menuItem = false,
  onAfterClick,
}: {
  menuItem?: boolean;
  onAfterClick?: () => void;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(() => isStandaloneMode());
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    // 1) ฉีด manifest + Apple PWA meta เฉพาะหน้า /admin เท่านั้น (ไม่กระทบหน้าลูกค้า /u)
    const createdNodes: HTMLElement[] = [];

    const ensureTag = (selector: string, createFn: () => HTMLElement) => {
      if (!document.head.querySelector(selector)) {
        const el = createFn();
        document.head.appendChild(el);
        createdNodes.push(el);
      }
    };

    ensureTag('link[rel="manifest"]', () => {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/manifest-admin.json';
      return link;
    });

    ensureTag('link[rel="apple-touch-icon"]', () => {
      const link = document.createElement('link');
      link.rel = 'apple-touch-icon';
      link.href = '/icon-192.png';
      return link;
    });

    ensureTag('meta[name="apple-mobile-web-app-capable"]', () => {
      const meta = document.createElement('meta');
      meta.name = 'apple-mobile-web-app-capable';
      meta.content = 'yes';
      return meta;
    });

    ensureTag('meta[name="apple-mobile-web-app-title"]', () => {
      const meta = document.createElement('meta');
      meta.name = 'apple-mobile-web-app-title';
      meta.content = 'YIMORY Admin';
      return meta;
    });

    // 2) ลงทะเบียน Service Worker เฉพาะ scope /admin
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw-admin.js', { scope: '/admin' })
        .catch(() => {
          // ignore SW registration failure on unsupported browsers
        });
    }

    // 3) ดักจับ event สำหรับปุ่มติดตั้งแอปบน Chrome / Edge / Brave / Android
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
      setShowGuide(false);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
      for (const node of createdNodes) {
        node.remove();
      }
    };
  }, []);

  if (installed) return null;

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstalled(true);
      }
      setDeferredPrompt(null);
      return;
    }
    setShowGuide(true);
  };

  const ios = isIosDevice();

  return (
    <>
      <button
        type="button"
        onClick={() => {
          onAfterClick?.();
          void handleInstallClick();
        }}
        className={
          menuItem
            ? 'flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-[#302D2B] transition hover:bg-[#F7F6F4]'
            : 'btn-secondary px-3.5 py-2 text-xs sm:text-sm'
        }
      >
        <Smartphone className="h-4 w-4 text-[#C65137]" />
        <span>ติดตั้งแอป</span>
      </button>

      {showGuide &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-yimory-ink/45 p-4 backdrop-blur-[2px]"
            onClick={() => setShowGuide(false)}
          >
          <div
            className="relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl animate-yimory-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="absolute right-4 top-4 rounded-full p-1.5 text-yimory-muted hover:bg-yimory-sand"
              aria-label="ปิด"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="mb-3 flex items-center gap-3">
              <img
                src="/icon-192.png"
                alt="YIMORY Admin"
                className="h-12 w-12 rounded-2xl border border-yimory-border shadow-sm"
              />
              <div>
                <h3 className="text-base font-semibold text-yimory-ink">
                  ติดตั้งแอป YIMORY Admin
                </h3>
                <p className="text-xs text-yimory-muted">เปิดใช้งานเต็มจอเหมือนแอปจริง</p>
              </div>
            </div>

            {ios ? (
              <ol className="mt-4 space-y-2.5 rounded-2xl bg-yimory-bg p-4 text-sm text-yimory-ink">
                <li className="flex items-start gap-2">
                  <span className="font-semibold text-yimory-coral">1.</span>
                  <span>
                    เปิดหน้านี้ใน <strong>Safari</strong> แล้วกดปุ่ม{' '}
                    <strong className="inline-flex items-center gap-1">
                      แชร์ <Share className="inline h-3.5 w-3.5" />
                    </strong>{' '}
                    ด้านล่าง
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-semibold text-yimory-coral">2.</span>
                  <span>
                    เลื่อนลงแล้วเลือก <strong>“เพิ่มไปยังหน้าจอโฮม” (Add to Home Screen)</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-semibold text-yimory-coral">3.</span>
                  <span>กด <strong>เพิ่ม (Add)</strong> มุมขวาบน</span>
                </li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 rounded-2xl bg-yimory-bg p-4 text-sm text-yimory-ink">
                <li className="flex items-start gap-2">
                  <span className="font-semibold text-yimory-coral">1.</span>
                  <span>
                    <strong>บนคอม (Chrome / Edge / Brave):</strong> กดไอคอนติดตั้ง (รูปจอคอมมีลูกศร)
                    ที่มุมขวาของแถบ URL หรือเมนู ⋮ → <strong>ติดตั้ง YIMORY Admin</strong>
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-semibold text-yimory-coral">2.</span>
                  <span>
                    <strong>บนมือถือ Android:</strong> กดเมนู ⋮ มุมขวาบน → เลือก{' '}
                    <strong>“เพิ่มลงในหน้าจอหลัก” / “ติดตั้งแอป”</strong>
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="btn-primary mt-5 w-full py-2.5 text-sm"
            >
              เข้าใจแล้ว
            </button>
          </div>
        </div>,
          document.body,
        )}
    </>
  );
}

export interface InAppBrowserInfo {
  isInApp: boolean;
  appName: string | null;
}

export function detectInAppBrowser(userAgent?: string): InAppBrowserInfo {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  if (!ua) return { isInApp: false, appName: null };

  if (/Line\//i.test(ua)) {
    return { isInApp: true, appName: 'LINE' };
  }
  if (/FBAN|FBAV|FB_IAB|Messenger/i.test(ua)) {
    return { isInApp: true, appName: 'Facebook Messenger' };
  }
  if (/Instagram/i.test(ua)) {
    return { isInApp: true, appName: 'Instagram' };
  }
  if (/Shopee/i.test(ua)) {
    return { isInApp: true, appName: 'Shopee' };
  }
  if (/MicroMessenger/i.test(ua)) {
    return { isInApp: true, appName: 'WeChat' };
  }
  if (/BytedanceWebview|musical_ly|TikTok/i.test(ua)) {
    return { isInApp: true, appName: 'TikTok' };
  }

  return { isInApp: false, appName: null };
}

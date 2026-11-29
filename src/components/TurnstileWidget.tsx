import React, { useEffect, useImperativeHandle, useRef } from 'react';

/**
 * Cloudflare Turnstile widget (optional bot protection).
 * Renders only when a site key is configured; loads the script lazily.
 * Token is passed up via onToken — server verifies it with siteverify.
 */
declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
  }
}

let scriptPromise: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('turnstile-load-failed'));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export const TurnstileWidget: React.FC<{
  siteKey: string;
  onToken: (token: string) => void;
}> = ({ siteKey, onToken }) => {
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string>('');

  useEffect(() => {
    let cancelled = false;
    loadTurnstile()
      .then(() => {
        if (cancelled || !ref.current || !window.turnstile) return;
        widgetId.current = window.turnstile.render(ref.current, {
          sitekey: siteKey,
          theme: 'dark',
          callback: (t: string) => onToken(t),
          'expired-callback': () => onToken(''),
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      try {
        if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      } catch {}
    };
  }, [siteKey, onToken]);

  useImperativeHandle(ref, () => ref.current as HTMLDivElement, []);

  return <div ref={ref} className="min-h-[65px]" />;
};

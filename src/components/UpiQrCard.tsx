import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Smartphone, ShieldCheck } from 'lucide-react';
import { buildUpiUri, formatInr } from '../lib/format';

interface UpiQrCardProps {
  upiId: string;
  payeeName: string;
  amountInr: number;
  note: string;
  utrValue?: string;
  onUtrChange?: (val: string) => void;
  compact?: boolean;
}

export const UpiQrCard: React.FC<UpiQrCardProps> = ({
  upiId,
  payeeName,
  amountInr,
  note,
  utrValue,
  onUtrChange,
  compact = false,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const upiUri = upiId ? buildUpiUri({ upiId, payeeName, amountInr, note }) : '';

  useEffect(() => {
    if (!upiUri) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(upiUri, {
      width: compact ? 160 : 210,
      margin: 1,
      color: { dark: '#141413', light: '#FFFFFF' },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''));
  }, [upiUri, compact]);

  const copyUpi = () => {
    navigator.clipboard.writeText(upiId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  if (!upiId) {
    return (
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900">
        Seller has not added a Direct UPI ID yet. Please choose Cash on Delivery or ask the seller to configure their VPA in Store Settings.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-stone-300 bg-white p-4">
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
        <div className="flex shrink-0 flex-col items-center rounded-xl border border-stone-200 bg-paper p-2.5">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`UPI QR for ${payeeName}`}
              className={compact ? 'h-36 w-36 rounded' : 'h-44 w-44 rounded'}
            />
          ) : (
            <div className="flex h-44 w-44 items-center justify-center text-xs text-stone-400">
              Generating QR…
            </div>
          )}
          <span className="mt-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-stone-500">
            Scan with any UPI App
          </span>
        </div>

        <div className="w-full flex-1 space-y-3">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                Direct Seller Settlement · ₹0 Fee
              </span>
              <span className="inline-flex items-center gap-1 rounded bg-forest-50 px-2 py-0.5 text-[11px] font-semibold text-forest-700">
                <ShieldCheck className="h-3 w-3" /> NPCI Dynamic QR
              </span>
            </div>
            <p className="mt-1 text-lg font-bold tabular-nums text-ink">
              Pay {formatInr(amountInr)} to <span className="text-forest-700">{payeeName}</span>
            </p>
          </div>

          <div className="flex items-center justify-between rounded-lg border border-stone-200 bg-stone-50 px-3 py-2">
            <div>
              <span className="block text-[10px] uppercase tracking-wider text-stone-500">Seller UPI ID</span>
              <span className="font-mono text-xs font-semibold text-ink">{upiId}</span>
            </div>
            <button
              type="button"
              onClick={copyUpi}
              className="inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2.5 py-1 text-xs font-medium text-stone-700 hover:border-ink"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-forest-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>

          <a
            href={upiUri}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-ink bg-paper px-3 py-2 text-xs font-semibold text-ink transition hover:bg-stone-200/70 sm:hidden"
          >
            <Smartphone className="h-4 w-4" />
            Open GPay / PhonePe / Paytm
          </a>

          {onUtrChange && (
            <div className="pt-1">
              <label className="block text-xs font-semibold text-ink">
                12-Digit UPI Reference / UTR No. <span className="font-normal text-stone-500">(seller matches this in their UPI app to confirm)</span>
              </label>
              <input
                type="text"
                value={utrValue || ''}
                onChange={(e) => onUtrChange(e.target.value)}
                placeholder="e.g. 433219847512"
                maxLength={22}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs tracking-wider focus:border-forest-600 focus:outline-none"
              />
              <p className="mt-1 text-[11px] text-stone-500">
                You can also place the order now and submit the UTR from the order tracking page right after paying.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

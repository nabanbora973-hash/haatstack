import React, { useEffect, useState } from 'react';
import { X, Lock, Unlock, RefreshCw, Activity, AlertCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { formatInr } from '../lib/format';

interface StockLockDrawerProps {
  open: boolean;
  onClose: () => void;
  storeSlug: string;
  storeId: string;
  onLocksChanged: () => void;
}

export const StockLockDrawer: React.FC<StockLockDrawerProps> = ({
  open,
  onClose,
  storeSlug,
  storeId,
  onLocksChanged,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [busyVar, setBusyVar] = useState<string | null>(null);
  const [error, setError] = useState('');

  const loadInspector = async () => {
    if (!storeSlug) return;
    setLoading(true);
    try {
      const res = await apiFetch(`/api/locks/inspect/${storeSlug}`);
      setData(res);
      setError('');
    } catch (err: any) {
      setError(err.message || 'Failed to inspect stock');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    loadInspector();
    const timer = setInterval(loadInspector, 5000);
    return () => clearInterval(timer);
  }, [open, storeSlug]);

  const simulateConcurrentBuyer = async (variantId: string) => {
    setBusyVar(variantId);
    setError('');
    try {
      const simToken = `sim_buyer_${Math.floor(1000 + Math.random() * 9000)}`;
      await apiFetch('/api/locks/reserve', {
        method: 'POST',
        body: JSON.stringify({
          storeId,
          sessionToken: simToken,
          items: [{ variantId, quantity: 1 }],
        }),
      });
      await loadInspector();
      onLocksChanged();
    } catch (err: any) {
      setError(err.message || 'Could not lock stock');
    } finally {
      setBusyVar(null);
    }
  };

  const releaseSimulatedHold = async (sessionToken: string) => {
    setError('');
    try {
      await apiFetch('/api/locks/release', {
        method: 'POST',
        body: JSON.stringify({ storeId, sessionToken }),
      });
      await loadInspector();
      onLocksChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
      <div className="hs-dark flex h-full w-full max-w-lg flex-col border-l border-white/10 bg-[#0b0e0c] shadow-2xl">
        <div className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink">Live Inventory Lock Inspector</h3>
              <p className="text-[11px] text-stone-500">
                Real SQLite atomic checkout holds · Prevents overselling last units
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadInspector}
              className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:border-ink hover:text-ink"
              title="Refresh"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:border-ink hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="rounded-xl border border-stone-300 bg-white p-3.5 text-xs leading-relaxed text-stone-700">
            <p className="font-semibold text-ink">How race-condition protection works here:</p>
            <p className="mt-1">
              When a buyer opens checkout, HaatStack runs an <code className="rounded bg-stone-100 px-1 font-mono">IMMEDIATE</code> SQLite transaction to hold that SKU for <strong>10 minutes</strong>. Try clicking <strong>Simulate Other Buyer Hold</strong> on a low-stock SKU below—then watch the live storefront prevent overselling!
            </p>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {data?.variants?.map((v: any) => (
            <div key={v.id} className="rounded-xl border border-stone-300 bg-white p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="font-mono text-[10px] uppercase tracking-wider text-stone-500">
                    {v.sku || v.id}
                  </span>
                  <h4 className="text-sm font-bold text-ink">{v.product_title}</h4>
                  <p className="text-xs text-stone-600">
                    Variant: <strong>{v.label}</strong> · {formatInr(v.price_inr)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyVar === v.id || v.available_stock <= 0}
                  onClick={() => simulateConcurrentBuyer(v.id)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 bg-paper px-2.5 py-1.5 text-xs font-semibold text-ink transition hover:border-ink disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Lock className="h-3.5 w-3.5 text-clay-600" />
                  <span>Simulate Other Buyer Hold</span>
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-stone-50 p-2.5 text-center font-mono text-xs">
                <div>
                  <span className="block text-[10px] uppercase text-stone-500">DB Physical</span>
                  <span className="text-sm font-bold text-ink">{v.stock}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-stone-500">Active Locks</span>
                  <span className="text-sm font-bold text-clay-600">{v.locked_qty}</span>
                </div>
                <div>
                  <span className="block text-[10px] uppercase text-stone-500">Buyable Now</span>
                  <span className="text-sm font-bold text-forest-700">{v.available_stock}</span>
                </div>
              </div>

              {v.active_holds?.length > 0 && (
                <div className="mt-3 space-y-1.5 border-t border-stone-200 pt-2.5">
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Active 10-Min Checkout Reservations
                  </span>
                  {v.active_holds.map((h: any) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-mono text-[11px] text-amber-950">
                        {h.buyerSessionMask} · <strong>{h.quantity} unit</strong> · expires in {h.remainingSeconds}s
                      </span>
                      {h.isSimulatedBuyer && h.sessionToken && (
                        <button
                          type="button"
                          onClick={() => releaseSimulatedHold(h.sessionToken)}
                          className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 text-[11px] font-semibold text-ink shadow-2xs hover:bg-stone-100"
                        >
                          <Unlock className="h-3 w-3" /> Release
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

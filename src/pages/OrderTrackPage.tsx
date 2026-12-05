import React, { useCallback, useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  CheckCircle2,
  Printer,
  MessageCircle,
  ExternalLink,
  Truck,
  Clock,
  ArrowLeft,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { buildWhatsAppUrl, formatInr } from '../lib/format';
import { Order, OrderItem, StorePublic } from '../lib/types';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { UpiQrCard } from '../components/UpiQrCard';

const STEPS = ['placed', 'confirmed', 'packed', 'shipped', 'delivered'] as const;

export const OrderTrackPage: React.FC = () => {
  const { orderNumber } = useParams<{ orderNumber: string }>();
  const [order, setOrder] = useState<Order | null>(null);
  const [items, setItems] = useState<OrderItem[]>([]);
  const [store, setStore] = useState<StorePublic | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [utrInput, setUtrInput] = useState('');
  const [platformTsKey, setPlatformTsKey] = useState('');
  const [tsToken, setTsToken] = useState('');
  const [tsAttempt, setTsAttempt] = useState(0);
  useEffect(() => {
    apiFetch<{ turnstileSiteKey: string | null }>('/api/config')
      .then(config => setPlatformTsKey(config.turnstileSiteKey || '')).catch(() => {});
  }, []);

  const [submittingUtr, setSubmittingUtr] = useState(false);
  const [logistics, setLogistics] = useState<{ trackingUrl: string | null; dispatchBy: string; courierDetected: boolean } | null>(null);
  const [utrSuccess, setUtrSuccess] = useState(false);

  const loadOrder = useCallback(async () => {
    if (!orderNumber) return;
    try {
      const res = await apiFetch<{ order: Order; items: OrderItem[]; store: StorePublic; logistics?: any }>(
        `/api/orders/${encodeURIComponent(orderNumber)}`
      );
      setOrder(res.order);
      setLogistics(res.logistics || null);
      setItems(res.items || []);
      setStore(res.store);
      setUtrInput(res.order.upi_utr || '');
      setError('');
    } catch (err: any) {
      setError(err.message || 'Order not found');
    } finally {
      setLoading(false);
    }
  }, [orderNumber]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  const submitPostOrderUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderNumber) return;
    setSubmittingUtr(true);
    try {
      await apiFetch(`/api/orders/${encodeURIComponent(orderNumber)}/submit-utr`, {
        method: 'POST',
        body: JSON.stringify({ upiUtr: utrInput, turnstileToken: tsToken }),
      });
      setUtrSuccess(true);
      await loadOrder();
    } catch (err: any) {
      alert(err.message || 'Invalid UTR');
    } finally {
      setTsToken('');
      setTsAttempt(n => n + 1);
      setSubmittingUtr(false);
    }
  };

  if (loading) {
    return (
      <div className="hs-page-in hs-dark hs-stage min-h-[70vh] mx-auto max-w-3xl px-4 py-12">
        <div className="h-64 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      </div>
    );
  }

  if (error || !order || !store) {
    return (
      <div className="hs-page-in hs-dark hs-stage mx-auto min-h-[70vh] max-w-lg px-4 py-20 text-center">
        <AlertCircle className="mx-auto h-10 w-10 text-clay-600" />
        <h1 className="mt-3 text-xl font-bold text-ink">Order Not Found</h1>
        <p className="mt-1 text-xs text-stone-600">{error}</p>
        <Link
          to="/"
          className="mt-6 inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2.5 text-xs font-semibold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back to HaatStack
        </Link>
      </div>
    );
  }

  const stepIdx = STEPS.indexOf(order.fulfillment_status as any);
  const waSummary = `Hi ${store.name}! Here is my order #${order.order_number}:\n• Total: ₹${order.total_inr}\n• Payment: ${order.payment_method.toUpperCase()}${order.upi_utr ? ` (UTR: ${order.upi_utr})` : ''}\n• Pincode: ${order.shipping_pincode}`;

  return (
    <div className="hs-page-in hs-dark hs-stage mx-auto max-w-4xl px-4 py-8 sm:px-6 sm:py-12">
      {/* ACTION BAR (Hidden when printing invoice) */}
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <Link
          to={`/s/${store.slug}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-stone-600 hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" /> Back to {store.name}
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {store.whatsapp && (
            <a
              href={buildWhatsAppUrl(store.whatsapp, waSummary)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-forest-600 bg-forest-50 px-3.5 py-2 text-xs font-semibold text-forest-800 hover:bg-forest-100"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span>Send Order on WhatsApp</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-ink px-3.5 py-2 text-xs font-semibold text-white hover:bg-forest-700"
          >
            <Printer className="h-3.5 w-3.5" />
            <span>Print GST / Retail Invoice</span>
          </button>
        </div>
      </div>

      {/* LIVE TRACKING CARD (Hidden when printing) */}
      <div className="no-print mb-6 rounded-2xl border border-stone-300 bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700">
              <CheckCircle2 className="h-4 w-4" /> Order Recorded
            </span>
            <h1 className="mt-1 font-mono text-2xl font-bold text-ink">{order.order_number}</h1>
            <p className="text-xs text-stone-500">
              Placed on {new Date(order.created_at).toLocaleString('en-IN')} with <strong>{store.name}</strong>
            </p>
          </div>

          <div className="text-right">
            <span
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-mono text-xs font-bold uppercase ${
                order.payment_status === 'verified'
                  ? 'bg-forest-50 text-forest-700'
                  : order.payment_status === 'utr_submitted'
                  ? 'bg-amber-50 text-amber-900'
                  : 'bg-stone-100 text-stone-700'
              }`}
            >
              {order.payment_status === 'verified' && <ShieldCheck className="h-3.5 w-3.5" />}
              {order.payment_status.replace('_', ' ')}
            </span>
            {order.upi_utr && (
              <span className="mt-1 block font-mono text-[11px] text-stone-500">UTR: {order.upi_utr}</span>
            )}
          </div>
        </div>

        {/* Fulfillment Timeline */}
        {order.fulfillment_status === 'cancelled' ? (
          <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
            This order was cancelled and reserved stock has been returned to inventory.
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-5 gap-2">
            {STEPS.map((step, i) => {
              const done = i <= stepIdx;
              return (
                <div key={step} className="text-center">
                  <div
                    className={`mx-auto h-2 w-full rounded-full ${
                      done ? 'bg-forest-600' : 'bg-stone-200'
                    }`}
                  />
                  <span
                    className={`mt-2 block text-[11px] font-semibold capitalize ${
                      done ? 'text-ink' : 'text-stone-400'
                    }`}
                  >
                    {step}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* Courier Tracking Box */}
        {(order.courier_name || order.tracking_number) && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-paper p-3.5 text-xs">
            <div className="flex items-center gap-2.5">
              <Truck className="h-4 w-4 text-forest-700" />
              <div>
                <span className="font-bold text-ink">{order.courier_name || 'Courier Partner'}</span>
                {order.tracking_number && (
                  <span className="ml-2 font-mono text-stone-600">AWB: {order.tracking_number}</span>
                )}
              </div>
            </div>
            {logistics?.dispatchBy && order.fulfillment_status !== 'delivered' && order.fulfillment_status !== 'cancelled' && (
              <span className="text-stone-600">
                Dispatch by <strong className="font-mono text-ink">{logistics.dispatchBy}</strong>
              </span>
            )}
            {(logistics?.trackingUrl || order.tracking_url) && (
              <a
                href={logistics?.trackingUrl || order.tracking_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-forest-700 hover:underline"
              >
                Track Shipment <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        )}

        {/* If Direct UPI order still needs UTR submission */}
        {order.payment_method === 'upi_direct' && order.payment_status === 'pending' && store.upi_id && (
          <form onSubmit={submitPostOrderUtr} className="mt-5 space-y-3 border-t border-stone-200 pt-5">
            {(store.turnstile_site_key || platformTsKey) && <TurnstileWidget key={tsAttempt} siteKey={store.turnstile_site_key || platformTsKey} onToken={setTsToken} />}
            <div className="flex items-center gap-2 text-xs font-bold text-clay-700">
              <Clock className="h-4 w-4" /> Complete UPI Payment & Submit 12-Digit UTR
            </div>
            <UpiQrCard
              upiId={store.upi_id}
              payeeName={store.upi_payee_name || store.name}
              amountInr={order.total_inr}
              note={`Order ${order.order_number}`}
              utrValue={utrInput}
              onUtrChange={setUtrInput}
              compact
            />
            <button
              type="submit"
              disabled={submittingUtr || !utrInput.trim()}
              className="rounded-xl bg-forest-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-forest-700 disabled:opacity-50"
            >
              {submittingUtr ? 'Submitting UTR…' : 'Submit UPI UTR for Seller Verification'}
            </button>
            {utrSuccess && (
              <p className="text-xs font-semibold text-forest-700">✓ UTR submitted! Seller will verify shortly.</p>
            )}
          </form>
        )}
      </div>

      {/* PRINT-READY TAX / RETAIL INVOICE */}
      <div className="rounded-2xl border border-stone-300 bg-white p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-stone-500">
              {store.gstin ? 'Tax Invoice' : 'Retail Bill of Supply'}
            </span>
            <h2 className="mt-1 text-xl font-bold text-ink">{store.name}</h2>
            <p className="text-xs text-stone-600">
              {store.city}, {store.state}
            </p>
            {store.gstin && (
              <p className="mt-0.5 font-mono text-xs font-semibold text-stone-700">GSTIN: {store.gstin}</p>
            )}
          </div>

          <div className="text-right font-mono text-xs">
            <p className="font-bold text-ink">Invoice #{order.order_number}</p>
            <p className="text-stone-500">Date: {new Date(order.created_at).toLocaleDateString('en-IN')}</p>
            <p className="text-stone-500">Mode: {order.payment_method.toUpperCase()}</p>
          </div>
        </div>

        <div className="mt-5 grid gap-4 border-b border-stone-200 pb-5 text-xs sm:grid-cols-2">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              Billed & Shipped To
            </span>
            <p className="mt-1 font-bold text-ink">{order.customer_name}</p>
            <p className="text-stone-600">{order.shipping_address}</p>
            <p className="text-stone-600">
              {order.shipping_city}, {order.shipping_state} —{' '}
              <span className="font-mono font-semibold">{order.shipping_pincode}</span>
            </p>
            <p className="font-mono text-stone-600">Phone: {order.customer_phone}</p>
          </div>

          {order.buyer_note && (
            <div>
              <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                Customer Note
              </span>
              <p className="mt-1 text-stone-700">{order.buyer_note}</p>
            </div>
          )}
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-stone-200 font-mono text-[10px] uppercase text-stone-500">
                <th className="py-2 pr-3">Item & Variant</th>
                <th className="py-2 px-2">SKU</th>
                <th className="py-2 px-2 text-right">GST</th>
                <th className="py-2 px-2 text-right">Qty</th>
                <th className="py-2 px-2 text-right">Rate</th>
                <th className="py-2 pl-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-3 pr-3">
                    <span className="font-semibold text-ink">{item.product_title}</span>
                    <span className="block text-[11px] text-stone-500">{item.variant_label}</span>
                  </td>
                  <td className="py-3 px-2 font-mono text-[11px] text-stone-500">{item.sku || '—'}</td>
                  <td className="py-3 px-2 text-right font-mono">{item.gst_percent}%</td>
                  <td className="py-3 px-2 text-right font-mono">{item.quantity}</td>
                  <td className="py-3 px-2 text-right font-mono">{formatInr(item.unit_price_inr)}</td>
                  <td className="py-3 pl-2 text-right font-mono font-semibold text-ink">
                    {formatInr(item.line_total_inr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex justify-end border-t border-stone-200 pt-4">
          <div className="w-full max-w-xs space-y-1.5 text-xs">
            <div className="flex justify-between text-stone-600">
              <span>Items Subtotal</span>
              <span className="font-mono">{formatInr(order.subtotal_inr)}</span>
            </div>
            {order.discount_inr > 0 && (
              <div className="flex justify-between text-forest-700">
                <span>Discount ({order.coupon_code})</span>
                <span className="font-mono">−{formatInr(order.discount_inr)}</span>
              </div>
            )}
            <div className="flex justify-between text-stone-600">
              <span>Shipping ({order.shipping_zone === 'local' ? 'Regional' : 'National'})</span>
              <span className="font-mono">{order.shipping_inr === 0 ? 'FREE' : formatInr(order.shipping_inr)}</span>
            </div>
            <div className="flex justify-between text-[11px] text-stone-400">
              <span>Included GST Component</span>
              <span className="font-mono">{formatInr(order.tax_included_inr)}</span>
            </div>
            <div className="flex justify-between border-t border-stone-300 pt-2 text-sm font-bold text-ink">
              <span>Grand Total</span>
              <span className="font-mono text-base">{formatInr(order.total_inr)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

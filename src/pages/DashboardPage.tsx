import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  ExternalLink,
  Copy,
  Check,
  Plus,
  LogOut,
  Package,
  ShoppingBag,
  Tag,
  Settings,
  ShieldCheck,
  Truck,
  MessageCircle,
  Trash2,
  Edit3,
  Upload,
  Lock,
  Download,
  FileText,
  X,
} from 'lucide-react';
import { apiFetch, apiUpload, getSellerToken, setSellerToken } from '../lib/api';
import { csvCell, buildWhatsAppUrl, compressImageFileToDataUrl, formatInr } from '../lib/format';
import { Coupon, Order, Product, SellerProfile, StorePublic } from '../lib/types';
import { UpiQrCard } from '../components/UpiQrCard';
import { NotificationsBell } from '../components/NotificationsBell';

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [stores, setStores] = useState<StorePublic[]>([]);
  const [activeStoreId, setActiveStoreId] = useState<string>('');

  const [storeDetail, setStoreDetail] = useState<StorePublic | null>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<'orders' | 'products' | 'coupons' | 'settings'>('orders');
  const [orderFilter, setOrderFilter] = useState<string>('all');
  const [copiedLink, setCopiedLink] = useState(false);
  const [storeQrUrl, setStoreQrUrl] = useState('');

  // Product Modal State
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [pTitle, setPTitle] = useState('');
  const [pCategory, setPCategory] = useState('Featured');
  const [pBadge, setPBadge] = useState('');
  const [pDesc, setPDesc] = useState('');
  const [pImage, setPImage] = useState('');
  const [photoUploading, setPhotoUploading] = useState(false);
  const [pGst, setPGst] = useState(5);
  const [pVariants, setPVariants] = useState<
    { id?: string; label: string; sku: string; price_inr: number; mrp_inr: number; stock: number }[]
  >([{ label: 'Standard', sku: '', price_inr: 450, mrp_inr: 550, stock: 12 }]);
  const [savingProduct, setSavingProduct] = useState(false);

  // Shipping modal for order
  const [shipOrderModal, setShipOrderModal] = useState<Order | null>(null);
  const [courierName, setCourierName] = useState('India Post Speed Post');
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');

  // New Coupon Form
  const [cpnCode, setCpnCode] = useState('');
  const [cpnType, setCpnType] = useState<'percent' | 'flat'>('percent');
  const [cpnVal, setCpnVal] = useState(10);
  const [cpnMin, setCpnMin] = useState(499);

  // Settings Form State
  const [settingsForm, setSettingsForm] = useState<any>({});
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState('');
  const [notifTick, setNotifTick] = useState(0);
  const [testingWebhook, setTestingWebhook] = useState(false);

  const sendTestWebhook = async () => {
    if (!activeStoreId) return;
    setTestingWebhook(true);
    try {
      const r = await apiFetch<{ ok: boolean; webhookConfigured: boolean }>(
        `/api/seller/stores/${activeStoreId}/notifications/test`,
        { method: 'POST', body: '{}' }
      );
      alert(
        r.webhookConfigured
          ? 'Test event bheja gaya! Apne webhook receiver/Make.com scenario me check karo. Console bell me bhi dikhega.'
          : 'Test notification bell me add ho gaya. Webhook URL save karke Test dabao — wahan bhi jayega.'
      );
    } catch (err: any) {
      alert(err.message);
    } finally {
      setTestingWebhook(false);
    }
  };

  // New Store Modal State
  const [newStoreOpen, setNewStoreOpen] = useState(false);
  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreCategory, setNewStoreCategory] = useState('General');
  const [newStoreUpi, setNewStoreUpi] = useState('');

  const loadAccount = useCallback(async () => {
    if (!getSellerToken()) {
      navigate('/auth?mode=login');
      return;
    }
    try {
      const res = await apiFetch<{ seller: SellerProfile; stores: StorePublic[] }>('/api/auth/me');
      setSeller(res.seller);
      setStores(res.stores || []);
      if (res.stores?.length > 0) {
        setActiveStoreId((prev) => prev || res.stores[0].id);
      }
    } catch {
      setSellerToken(null);
      navigate('/auth?mode=login');
    }
  }, [navigate]);

  const loadDashboard = useCallback(async (storeId: string) => {
    if (!storeId) return;
    setLoading(true);
    try {
      const res = await apiFetch<{
        store: StorePublic;
        metrics: any;
        products: Product[];
        orders: Order[];
        coupons: Coupon[];
      }>(`/api/seller/stores/${storeId}/dashboard`);

      setStoreDetail(res.store);
      setMetrics(res.metrics);
      setProducts(res.products || []);
      setOrders(res.orders || []);
      setCoupons(res.coupons || []);
      setSettingsForm(res.store);

      const fullStoreLink = `${window.location.origin}/s/${res.store.slug}`;
      QRCode.toDataURL(fullStoreLink, { width: 200, margin: 1 })
        .then(setStoreQrUrl)
        .catch(() => {});
    } catch (err: any) {
      alert(err.message || 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAccount();
  }, [loadAccount]);

  useEffect(() => {
    if (activeStoreId) {
      loadDashboard(activeStoreId);
    }
  }, [activeStoreId, loadDashboard]);

  const handleSignOut = () => {
    setSellerToken(null);
    navigate('/');
  };

  const copyStoreUrl = () => {
    if (!storeDetail) return;
    navigator.clipboard.writeText(`${window.location.origin}/s/${storeDetail.slug}`);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const openAddProduct = () => {
    setEditingProduct(null);
    setPTitle('');
    setPCategory('Featured');
    setPBadge('');
    setPDesc('');
    setPImage('');
    setPGst(5);
    setPVariants([{ label: 'Standard', sku: '', price_inr: 499, mrp_inr: 599, stock: 10 }]);
    setProductModalOpen(true);
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setPTitle(p.title);
    setPCategory(p.category);
    setPBadge(p.badge);
    setPDesc(p.description);
    setPImage(p.image_url);
    setPGst(p.gst_percent);
    setPVariants(
      p.variants.map((v) => ({
        id: v.id,
        label: v.label,
        sku: v.sku,
        price_inr: v.price_inr,
        mrp_inr: v.mrp_inr,
        stock: v.stock,
      }))
    );
    setProductModalOpen(true);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setPhotoUploading(true);
    try {
      if (editingProduct && activeStoreId) {
        // Existing product: seedha R2 CDN pe upload (proper URL, DB light rehta hai)
        const data = await apiUpload<{ ok: boolean; imageUrl: string }>(
          `/api/seller/stores/${activeStoreId}/products/${editingProduct.id}/image`,
          file
        );
        setPImage(data.imageUrl);
      } else {
        // Naya product abhi create nahi hua — compressed data-URL fallback
        const dataUrl = await compressImageFileToDataUrl(file);
        setPImage(dataUrl);
      }
    } catch (err: any) {
      alert(err.message || 'Could not upload image');
    } finally {
      setPhotoUploading(false);
    }
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStoreId) return;
    setSavingProduct(true);
    try {
      const payload = {
        title: pTitle,
        category: pCategory,
        badge: pBadge,
        description: pDesc,
        image_url: pImage,
        gst_percent: pGst,
        variants: pVariants,
      };
      if (editingProduct) {
        await apiFetch(`/api/seller/stores/${activeStoreId}/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await apiFetch(`/api/seller/stores/${activeStoreId}/products`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setProductModalOpen(false);
      await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
    } catch (err: any) {
      alert(err.message || 'Could not save product');
    } finally {
      setSavingProduct(false);
    }
  };

  const deleteProduct = async (productId: string) => {
    if (!activeStoreId || !confirm('Delete this product and all its variants?')) return;
    await apiFetch(`/api/seller/stores/${activeStoreId}/products/${productId}`, {
      method: 'DELETE',
    });
    await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
  };

  const quickAdjustStock = async (variantId: string, nextStock: number) => {
    if (!activeStoreId) return;
    await apiFetch(`/api/seller/stores/${activeStoreId}/variants/${variantId}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ stock: Math.max(0, nextStock) }),
    });
    await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
  };

  const updateOrderState = async (orderId: string, patch: Record<string, any>) => {
    if (!activeStoreId) return;
    await apiFetch(`/api/seller/stores/${activeStoreId}/orders/${orderId}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
  };

  const handleShipSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shipOrderModal) return;
    await updateOrderState(shipOrderModal.id, {
      fulfillment_status: 'shipped',
      courier_name: courierName,
      tracking_number: trackingNumber,
      tracking_url: trackingUrl,
    });
    setShipOrderModal(null);
  };

  const createCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStoreId || !cpnCode.trim()) return;
    try {
      await apiFetch(`/api/seller/stores/${activeStoreId}/coupons`, {
        method: 'POST',
        body: JSON.stringify({
          code: cpnCode,
          discount_type: cpnType,
          discount_value: cpnVal,
          min_order_inr: cpnMin,
        }),
      });
      setCpnCode('');
      await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const deleteCoupon = async (couponId?: string) => {
    if (!activeStoreId || !couponId) return;
    await apiFetch(`/api/seller/stores/${activeStoreId}/coupons/${couponId}`, { method: 'DELETE' });
    await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
  };

  const exportOrdersCsv = (rows: Order[]) => {
    if (!rows.length) {
      alert('Is filter me koi order nahi hai.');
      return;
    }
    const esc = csvCell;
    const lines = [
      'Order Number,Date,Customer,Phone,Address,City,State,Pincode,Items,Payment Method,Payment Status,UTR,Total INR,Net Seller,Shipment Status,Courier,Tracking',
      ...rows.map((o) =>
        [
          o.order_number,
          String(o.created_at || '').slice(0, 10),
          o.customer_name,
          o.customer_phone,
          `${o.shipping_address}`,
          o.shipping_city,
          o.shipping_state,
          o.shipping_pincode,
          (o.items || []).map((it) => `${it.quantity}x ${it.product_title} (${it.variant_label})`).join(' | '),
          o.payment_method,
          o.payment_status,
          o.upi_utr || '',
          o.total_inr,
          o.net_seller_inr,
          o.fulfillment_status,
          o.courier_name || '',
          o.tracking_number || '',
        ]
          .map(esc)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `haatstack-orders-${activeStoreId?.slice(0, 12) || 'export'}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const pushShiprocket = async (orderId: string) => {
    if (!activeStoreId) return;
    if (!confirm('Order Shiprocket pe push karein? Courier pickup + label automation start ho jayegi.')) return;
    try {
      const r = await apiFetch<{ ok: boolean; shiprocket: { order_id?: number; awb_code?: string } }>(
        `/api/seller/stores/${activeStoreId}/orders/${orderId}/shiprocket-push`,
        { method: 'POST' }
      );
      alert(
        `Shiprocket order created!${r.shiprocket?.awb_code ? ` AWB: ${r.shiprocket.awb_code}` : ''} — Shiprocket dashboard me courier assign + label download karo.`
      );
      await loadDashboard(activeStoreId);
    } catch (err: any) {
      alert(err.message);
    }
  };

  const saveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStoreId) return;
    setSavingSettings(true);
    setSettingsSavedMsg('');
    try {
      await apiFetch(`/api/seller/stores/${activeStoreId}`, {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      setSettingsSavedMsg('Settings saved & live on storefront!');
      await loadDashboard(activeStoreId); setNotifTick((t) => t + 1);
      setTimeout(() => setSettingsSavedMsg(''), 3000);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateExtraStore = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ store: StorePublic }>('/api/seller/stores', {
        method: 'POST',
        body: JSON.stringify({
          name: newStoreName,
          category: newStoreCategory,
          upiId: newStoreUpi,
          whatsapp: seller?.phone || '',
        }),
      });
      setNewStoreOpen(false);
      setNewStoreName('');
      await loadAccount();
      setActiveStoreId(res.store.id);
      setTab('products');
    } catch (err: any) {
      alert(err.message);
    }
  };

  const filteredOrders = orders.filter((o) => {
    if (orderFilter === 'all') return true;
    if (orderFilter === 'verify_utr') {
      return o.payment_status === 'utr_submitted' || (o.payment_method === 'upi_direct' && o.payment_status === 'pending');
    }
    if (orderFilter === 'to_ship') {
      return ['placed', 'confirmed', 'packed'].includes(o.fulfillment_status);
    }
    return o.fulfillment_status === orderFilter;
  });

  if (loading && !storeDetail) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="h-36 animate-pulse rounded-2xl border border-stone-200 bg-white" />
      </div>
    );
  }

  return (
    <div className="hs-page-in hs-dark hs-stage mx-auto max-w-6xl px-4 py-7 pb-20 sm:px-6">
      {storeDetail?.is_reference && (
        <div role="status" className="mb-4 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Demo dashboard · Sample data · No real payments.</strong> Read-only preview: changes are blocked by the server.
        </div>
      )}
      {/* SELLER CONSOLE HEADER */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-stone-300 bg-white p-5 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-stone-400">
              Seller Console · {seller?.name}
            </span>
            <div className="mt-1 flex items-center gap-2">
              <select
                value={activeStoreId}
                onChange={(e) => setActiveStoreId(e.target.value)}
                className="rounded-lg border border-stone-300 bg-paper px-3 py-1.5 text-sm font-bold text-ink focus:border-ink focus:outline-none"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} (/s/{s.slug})
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setNewStoreOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-semibold text-stone-700 hover:border-ink"
                title="Launch another storefront"
              >
                <Plus className="h-3.5 w-3.5" /> New Store
              </button>
              <NotificationsBell storeId={activeStoreId} refreshToken={notifTick} />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {storeDetail && (
            <>
              <button
                type="button"
                onClick={copyStoreUrl}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-paper px-3 py-2 text-xs font-semibold text-ink hover:border-ink"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5 text-forest-600" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? 'Link Copied!' : `/s/${storeDetail.slug}`}</span>
              </button>

              <Link
                to={`/s/${storeDetail.slug}`}
                className="inline-flex items-center gap-1.5 rounded-xl bg-forest-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-forest-700"
              >
                <span>Open Storefront</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </>
          )}

          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1 rounded-xl border border-stone-200 px-3 py-2 text-xs font-medium text-stone-500 hover:border-red-300 hover:text-red-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      {/* KPI STRIP */}
      {metrics && (
        <div className="mt-5 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
          <div className="rounded-2xl border border-stone-300 bg-white p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Gross Order Value
            </span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">
              {formatInr(metrics.grossSalesInr)}
            </p>
            <span className="font-mono text-[11px] text-stone-500">{metrics.totalOrders} active orders</span>
          </div>

          <div className="rounded-2xl border border-stone-300 bg-white p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Net Product Take-Home
            </span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-forest-700">
              {formatInr(metrics.netProductTakeHomeInr)}
            </p>
            <span className="font-mono text-[11px] text-stone-500">Excl. shipping & est. gateway</span>
          </div>

          <div className="rounded-2xl border border-stone-300 bg-white p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Orders To Ship
            </span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">{metrics.toShipCount}</p>
            <span className="font-mono text-[11px] text-clay-600">
              {metrics.pendingUtrCount} awaiting UTR check
            </span>
          </div>

          <div className="rounded-2xl border border-stone-300 bg-white p-4">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
              Catalog SKUs
            </span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-ink">{products.length} items</p>
            <span className="font-mono text-[11px] text-stone-500">
              {metrics.lowStockCount} variants ≤ 3 stock
            </span>
          </div>
        </div>
      )}

      {/* NAVIGATION TABS */}
      <div className="mt-6 flex flex-wrap gap-2 border-b border-stone-200 pb-3">
        <button
          type="button"
          onClick={() => setTab('orders')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === 'orders' ? 'bg-ink text-white' : 'bg-white text-stone-600 hover:text-ink'
          }`}
        >
          <ShoppingBag className="h-3.5 w-3.5" />
          <span>Orders ({orders.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('products')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === 'products' ? 'bg-ink text-white' : 'bg-white text-stone-600 hover:text-ink'
          }`}
        >
          <Package className="h-3.5 w-3.5" />
          <span>Products & Stock ({products.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('coupons')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === 'coupons' ? 'bg-ink text-white' : 'bg-white text-stone-600 hover:text-ink'
          }`}
        >
          <Tag className="h-3.5 w-3.5" />
          <span>Coupons ({coupons.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition ${
            tab === 'settings' ? 'bg-ink text-white' : 'bg-white text-stone-600 hover:text-ink'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          <span>Payments, Shipping & QR</span>
        </button>
      </div>

      {/* TAB 1: ORDERS MANAGER */}
      {tab === 'orders' && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All Orders' },
              { id: 'verify_utr', label: 'Verify UPI UTR' },
              { id: 'to_ship', label: 'To Pack / Ship' },
              { id: 'shipped', label: 'Shipped' },
              { id: 'delivered', label: 'Delivered' },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setOrderFilter(f.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                  orderFilter === f.id
                    ? 'bg-forest-600 text-white'
                    : 'border border-stone-300 bg-white text-stone-600 hover:border-ink'
                }`}
              >
                {f.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => exportOrdersCsv(filteredOrders)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-stone-700 hover:border-ink"
              title="Export filtered orders as CSV"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-12 text-center">
              <ShoppingBag className="mx-auto h-9 w-9 text-stone-300" />
              <h3 className="mt-3 text-sm font-bold text-ink">No orders in this view yet</h3>
              <p className="mt-1 text-xs text-stone-500">
                Open your storefront{' '}
                {storeDetail && (
                  <Link to={`/s/${storeDetail.slug}`} className="font-semibold text-forest-700 underline">
                    /s/{storeDetail.slug}
                  </Link>
                )}{' '}
                and place a live test order to see seller-verified UTR payments, WhatsApp updates, and invoicing in action! Demo/reference console — sample data, no real payments; UPI settings locked.
              </p>
            </div>
          ) : (
            <div className="space-y-3.5">
              {filteredOrders.map((order) => {
                const buyerWaMsg =
                  order.fulfillment_status === 'shipped'
                    ? `Hi ${order.customer_name}, your order #${order.order_number} from ${storeDetail?.name} has been shipped via ${order.courier_name || 'Courier'}${order.tracking_number ? ` (AWB: ${order.tracking_number})` : ''}! Track & view bill: ${window.location.origin}/order/${order.order_number}`
                    : `Hi ${order.customer_name}, thank you for your order #${order.order_number} (${formatInr(order.total_inr)}) at ${storeDetail?.name}! Track live status: ${window.location.origin}/order/${order.order_number}`;

                return (
                  <div
                    key={order.id}
                    className="rounded-2xl border border-stone-300 bg-white p-4 sm:p-5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-stone-100 pb-3.5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-ink">{order.order_number}</span>
                          <span className="rounded bg-paper px-2 py-0.5 font-mono text-[11px] font-semibold uppercase text-stone-700">
                            {order.fulfillment_status}
                          </span>
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase ${
                              order.payment_status === 'verified'
                                ? 'bg-forest-50 text-forest-700'
                                : order.payment_status === 'utr_submitted'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-stone-100 text-stone-600'
                            }`}
                          >
                            {order.payment_method.toUpperCase()} · {order.payment_status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-stone-600">
                          <strong>{order.customer_name}</strong> ({order.customer_phone}) · {order.shipping_address},{' '}
                          {order.shipping_city} — <span className="font-mono">{order.shipping_pincode}</span>
                        </p>
                        {order.upi_utr && (
                          <p className="mt-1 font-mono text-xs font-semibold text-forest-800">
                            Submitted UPI UTR: <span className="rounded bg-forest-50 px-1.5 py-0.5">{order.upi_utr}</span>
                          </p>
                        )}
                      </div>

                      <div className="text-right">
                        <span className="block font-mono text-base font-bold text-ink">
                          {formatInr(order.total_inr)}
                        </span>
                        <span className="font-mono text-[11px] text-forest-700">
                          Net product: {formatInr(order.net_seller_inr)}
                        </span>
                      </div>
                    </div>

                    {/* Items summary */}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {order.items?.map((it) => (
                        <span
                          key={it.id}
                          className="rounded-lg border border-stone-200 bg-paper px-2.5 py-1 text-xs text-ink"
                        >
                          <strong>{it.quantity}×</strong> {it.product_title} ({it.variant_label})
                        </span>
                      ))}
                    </div>

                    {/* Action Bar */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-stone-100 pt-3.5">
                      <div className="flex flex-wrap gap-2">
                        {order.payment_method === 'upi_direct' && order.payment_status !== 'verified' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateOrderState(order.id, {
                                payment_status: 'verified',
                                fulfillment_status:
                                  order.fulfillment_status === 'placed' ? 'confirmed' : order.fulfillment_status,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-forest-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-700"
                          >
                            <ShieldCheck className="h-3.5 w-3.5" />
                            <span>Verify UPI Payment</span>
                          </button>
                        )}

                        {['placed', 'confirmed'].includes(order.fulfillment_status) && (
                          <button
                            type="button"
                            onClick={() => updateOrderState(order.id, { fulfillment_status: 'packed' })}
                            className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink"
                          >
                            Mark Packed
                          </button>
                        )}

                        {['placed', 'confirmed', 'packed'].includes(order.fulfillment_status) && (
                          <button
                            type="button"
                            onClick={() => {
                              setShipOrderModal(order);
                              setCourierName(order.courier_name || 'India Post Speed Post');
                              setTrackingNumber(order.tracking_number || '');
                              setTrackingUrl(order.tracking_url || '');
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-700"
                          >
                            <Truck className="h-3.5 w-3.5" />
                            <span>Dispatch & Add Tracking</span>
                          </button>
                        )}

                        {order.fulfillment_status === 'shipped' && (
                          <button
                            type="button"
                            onClick={() =>
                              updateOrderState(order.id, {
                                fulfillment_status: 'delivered',
                                payment_status:
                                  order.payment_method === 'cod' ? 'verified' : order.payment_status,
                              })
                            }
                            className="rounded-lg bg-forest-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-700"
                          >
                            Mark Delivered
                          </button>
                        )}

                        {order.fulfillment_status !== 'cancelled' && order.fulfillment_status !== 'delivered' && (
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm('Cancel order and automatically return items to inventory?')) {
                                updateOrderState(order.id, { fulfillment_status: 'cancelled' });
                              }
                            }}
                            className="rounded-lg border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            Cancel & Restore Stock
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <a
                          href={buildWhatsAppUrl(order.customer_phone, buyerWaMsg)}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-lg border border-forest-600 bg-forest-50 px-3 py-1.5 text-xs font-semibold text-forest-800 hover:bg-forest-100"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span>WhatsApp Buyer</span>
                        </a>

                        {(order.fulfillment_status === 'confirmed' || order.fulfillment_status === 'packed') && (
                          <button
                            type="button"
                            onClick={() => pushShiprocket(order.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-ink bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-forest-700"
                            title="Shiprocket courier automation pe push karo"
                          >
                            <Truck className="h-3.5 w-3.5" /> Shiprocket
                          </button>
                        )}

                        <Link
                          to={`/order/${order.order_number}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-stone-300 px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:border-ink"
                        >
                          <FileText className="h-3.5 w-3.5" /> Invoice
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: CATALOG & VARIANTS */}
      {tab === 'products' && (
        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-stone-600">
              Add products with size/weight variants. Adjust stock inline with 1 click.
            </p>
            <button
              type="button"
              onClick={openAddProduct}
              className="inline-flex items-center gap-1.5 rounded-xl bg-forest-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-forest-700"
            >
              <Plus className="h-4 w-4" />
              <span>Add Product</span>
            </button>
          </div>

          {products.length === 0 ? (
            <div className="rounded-2xl border border-stone-200 bg-white p-12 text-center">
              <Package className="mx-auto h-9 w-9 text-stone-300" />
              <h3 className="mt-3 text-sm font-bold text-ink">Your catalog is empty</h3>
              <p className="mt-1 text-xs text-stone-500">
                Upload your first item with photos, variants, and stock in under 30 seconds.
              </p>
              <button
                type="button"
                onClick={openAddProduct}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white"
              >
                <Plus className="h-3.5 w-3.5" /> Add First Product
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {products.map((p) => (
                <div key={p.id} className="rounded-2xl border border-stone-300 bg-white p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt={p.title}
                          className="h-16 w-16 shrink-0 rounded-xl border border-stone-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-stone-200 font-bold text-stone-600">
                          {p.title.slice(0, 2).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                          {p.category} · {p.gst_percent}% GST
                        </span>
                        <h3 className="text-sm font-bold text-ink">{p.title}</h3>
                        {p.badge && (
                          <span className="mt-0.5 inline-block rounded bg-paper px-2 py-0.5 font-mono text-[10px] text-stone-600">
                            {p.badge}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditProduct(p)}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:border-ink hover:text-ink"
                        title="Edit product"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteProduct(p.id)}
                        className="rounded-lg border border-stone-200 p-1.5 text-stone-500 hover:border-red-300 hover:text-red-600"
                        title="Delete product"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3.5 space-y-2 border-t border-stone-100 pt-3">
                    {p.variants.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-xl bg-paper px-3 py-2 text-xs"
                      >
                        <div>
                          <span className="font-semibold text-ink">{v.label}</span>
                          <span className="ml-2 font-mono text-stone-600">{formatInr(v.price_inr)}</span>
                          {(v.locked_qty || 0) > 0 && (
                            <span className="ml-2 inline-flex items-center gap-0.5 font-mono text-[10px] text-clay-600">
                              <Lock className="h-2.5 w-2.5" /> {v.locked_qty} locked
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="text-[11px] text-stone-500">Stock:</span>
                          <button
                            type="button"
                            onClick={() => quickAdjustStock(v.id, v.stock - 1)}
                            className="h-6 w-6 rounded border border-stone-300 bg-white font-mono font-bold hover:border-ink"
                          >
                            −
                          </button>
                          <span className="w-7 text-center font-mono font-bold text-ink">{v.stock}</span>
                          <button
                            type="button"
                            onClick={() => quickAdjustStock(v.id, v.stock + 1)}
                            className="h-6 w-6 rounded border border-stone-300 bg-white font-mono font-bold hover:border-ink"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: COUPONS */}
      {tab === 'coupons' && (
        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={createCoupon}
            className="space-y-3.5 rounded-2xl border border-stone-300 bg-white p-5 lg:col-span-5"
          >
            <h3 className="text-sm font-bold text-ink">Create Discount Coupon</h3>
            <div>
              <label className="block text-xs font-semibold text-stone-700">Coupon Code *</label>
              <input
                type="text"
                required
                value={cpnCode}
                onChange={(e) => setCpnCode(e.target.value.toUpperCase())}
                placeholder="FESTIVE15"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs uppercase"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-700">Type</label>
                <select
                  value={cpnType}
                  onChange={(e) => setCpnType(e.target.value as 'percent' | 'flat')}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                >
                  <option value="percent">Percentage (%)</option>
                  <option value="flat">Flat ₹ Off</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700">
                  {cpnType === 'percent' ? 'Percent Off' : 'Flat ₹ Off'}
                </label>
                <input
                  type="number"
                  min={1}
                  value={cpnVal}
                  onChange={(e) => setCpnVal(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">Minimum Cart Value (₹)</label>
              <input
                type="number"
                min={0}
                value={cpnMin}
                onChange={(e) => setCpnMin(Number(e.target.value))}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full rounded-xl bg-forest-600 py-2.5 text-xs font-semibold text-white hover:bg-forest-700"
            >
              Save & Activate Coupon
            </button>
          </form>

          <div className="space-y-3 lg:col-span-7">
            {coupons.length === 0 ? (
              <div className="rounded-2xl border border-stone-200 bg-white p-8 text-center text-xs text-stone-500">
                No coupons created yet. Active coupons appear automatically on your storefront header!
              </div>
            ) : (
              coupons.map((c) => (
                <div
                  key={c.id || c.code}
                  className="flex items-center justify-between rounded-2xl border border-stone-300 bg-white p-4"
                >
                  <div>
                    <span className="rounded bg-forest-50 px-2.5 py-1 font-mono text-xs font-bold text-forest-800">
                      {c.code}
                    </span>
                    <p className="mt-1.5 text-xs text-stone-600">
                      {c.discount_type === 'percent'
                        ? `${c.discount_value}% OFF`
                        : `${formatInr(c.discount_value)} Flat OFF`}{' '}
                      · Min order {formatInr(c.min_order_inr)} · Used {c.used_count || 0} times
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => deleteCoupon(c.id)}
                    className="rounded-lg border border-stone-200 p-2 text-stone-500 hover:border-red-300 hover:text-red-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 4: STORE SETTINGS, PAYMENTS & COUNTER QR */}
      {tab === 'settings' && storeDetail && (
        <div className="mt-5 grid gap-6 lg:grid-cols-12">
          <form
            onSubmit={saveStoreSettings}
            className="space-y-5 rounded-2xl border border-stone-300 bg-white p-5 sm:p-6 lg:col-span-8"
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="text-base font-bold text-ink">Storefront, Direct UPI & Shipping Rules</h3>
              {settingsSavedMsg && (
                <span className="text-xs font-semibold text-forest-700">{settingsSavedMsg}</span>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-stone-700">Store Name</label>
                <input
                  type="text"
                  value={settingsForm.name || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-700">Brand Accent Color</label>
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="color"
                    value={settingsForm.accent_color || '#1D5B43'}
                    onChange={(e) => setSettingsForm({ ...settingsForm, accent_color: e.target.value })}
                    className="h-9 w-12 cursor-pointer rounded border border-stone-300"
                  />
                  <span className="font-mono text-xs text-stone-600">{settingsForm.accent_color}</span>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">One-Line Tagline</label>
              <input
                type="text"
                value={settingsForm.tagline || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-stone-700">About / Sourcing Story</label>
              <textarea
                rows={2}
                value={settingsForm.description || ''}
                onChange={(e) => setSettingsForm({ ...settingsForm, description: e.target.value })}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>

            {/* Direct UPI & Gateway */}
            <div className="rounded-xl border border-stone-200 bg-paper p-4">
              <h4 className="text-xs font-bold text-ink">Payment Settlement (0% Platform Cut)</h4>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600">
                    Direct Seller UPI ID (VPA)
                  </label>
                  <input
                    type="text"
                    value={settingsForm.upi_id || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, upi_id: e.target.value })}
                    placeholder="merchant@okaxis"
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600">UPI Payee Name</label>
                  <input
                    type="text"
                    value={settingsForm.upi_payee_name || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, upi_payee_name: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600">
                    Razorpay Key ID <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={settingsForm.razorpay_key_id || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, razorpay_key_id: e.target.value })}
                    placeholder="rzp_live_..."
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600">
                    Razorpay Webhook Secret <span className="font-normal text-stone-400">(auto-verification)</span>
                  </label>
                  <input
                    type="text"
                    value={settingsForm.razorpay_webhook_secret || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, razorpay_webhook_secret: e.target.value })}
                    placeholder="whsec_... from Razorpay dashboard"
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-stone-600">
                    Notification Webhook URL <span className="font-normal text-stone-400">(WhatsApp/Email automation)</span>
                  </label>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="url"
                      value={settingsForm.notification_webhook_url || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, notification_webhook_url: e.target.value })}
                      placeholder="https://hooks.make.com/... (order events POST honge)"
                      className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                    <button
                      type="button"
                      onClick={sendTestWebhook}
                      disabled={testingWebhook}
                      className="shrink-0 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-ink hover:border-ink disabled:opacity-50"
                    >
                      {testingWebhook ? 'Sending…' : 'Test'}
                    </button>
                  </div>
                  <p className="mt-1 text-[10px] leading-relaxed text-stone-500">
                    Order placed / UTR / payment verified / shipped events yahan POST hote hain. Make.com, n8n ya apne WhatsApp Cloud API proxy ka URL do — automation ₹0 me.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600">
                      Turnstile Site Key <span className="font-normal text-stone-400">(checkout bot protection)</span>
                    </label>
                    <input
                      type="text"
                      value={settingsForm.turnstile_site_key || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, turnstile_site_key: e.target.value })}
                      placeholder="0x4AAAAAA... (dashboard.cloudflare.com → Turnstile)"
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600">Turnstile Secret Key</label>
                    <input
                      type="text"
                      value={settingsForm.turnstile_secret_key || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, turnstile_secret_key: e.target.value })}
                      placeholder="0x4AAAAAB..."
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600">
                      Shiprocket Email <span className="font-normal text-stone-400">(courier automation)</span>
                    </label>
                    <input
                      type="email"
                      value={settingsForm.shiprocket_email || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, shiprocket_email: e.target.value })}
                      placeholder="api-user@yourcompany.com"
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-600">
                      Shiprocket API Password <span className="font-normal text-stone-400">(Account → API)</span>
                    </label>
                    <input
                      type="password"
                      value={settingsForm.shiprocket_key || ''}
                      onChange={(e) => setSettingsForm({ ...settingsForm, shiprocket_key: e.target.value })}
                      placeholder="Shiprocket account API password"
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 font-mono text-xs"
                    />
                  </div>
                </div>
                <div className="flex items-end pb-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                    <input
                      type="checkbox"
                      checked={Boolean(settingsForm.cod_enabled)}
                      onChange={(e) => setSettingsForm({ ...settingsForm, cod_enabled: e.target.checked })}
                      className="h-4 w-4 accent-forest-600"
                    />
                    <span>Allow Cash on Delivery (COD)</span>
                  </label>
                </div>
              </div>
            </div>

            {/* Shipping & GST */}
            <div className="grid gap-3 sm:grid-cols-4">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600">Regional Pin Prefix</label>
                <input
                  type="text"
                  maxLength={2}
                  value={settingsForm.pincode_prefix || '78'}
                  onChange={(e) => setSettingsForm({ ...settingsForm, pincode_prefix: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600">Regional Shipping ₹</label>
                <input
                  type="number"
                  min={0}
                  value={settingsForm.local_shipping_fee ?? 50}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, local_shipping_fee: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600">National Shipping ₹</label>
                <input
                  type="number"
                  min={0}
                  value={settingsForm.national_shipping_fee ?? 99}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, national_shipping_fee: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600">Free Ship Above ₹</label>
                <input
                  type="number"
                  min={0}
                  value={settingsForm.free_shipping_min ?? 999}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, free_shipping_min: Number(e.target.value) })
                  }
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-[11px] font-semibold text-stone-600">WhatsApp Order Number</label>
                <input
                  type="text"
                  value={settingsForm.whatsapp || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-stone-600">
                  GSTIN <span className="font-normal text-stone-400">(prints Tax Invoice if filled)</span>
                </label>
                <input
                  type="text"
                  value={settingsForm.gstin || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, gstin: e.target.value.toUpperCase() })}
                  placeholder="18XXXXX..."
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs uppercase"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="rounded-xl bg-ink px-6 py-2.5 text-xs font-semibold text-white hover:bg-forest-700"
            >
              {savingSettings ? 'Saving…' : 'Save Storefront Settings'}
            </button>
          </form>

          {/* LIVE QR PREVIEW & SHOP COUNTER POSTER */}
          <div className="space-y-4 lg:col-span-4">
            <div className="rounded-2xl border border-stone-300 bg-white p-5 text-center">
              <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-forest-700">
                Counter & Instagram QR Card
              </span>
              <h4 className="mt-1 text-base font-bold text-ink">{storeDetail.name}</h4>
              {storeQrUrl && (
                <img src={storeQrUrl} alt="Store QR" className="mx-auto my-3 h-44 w-44 rounded-xl border p-2" />
              )}
              <p className="font-mono text-xs text-stone-600">/s/{storeDetail.slug}</p>
              <p className="mt-1 text-[11px] text-stone-500">
                Print for your shop desk or share on Instagram Stories so customers order directly without DM chaos.
              </p>
            </div>

            {settingsForm.upi_id && (
              <div>
                <span className="mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                  Live Dynamic UPI Checkout Preview (₹100 Test)
                </span>
                <UpiQrCard
                  upiId={settingsForm.upi_id}
                  payeeName={settingsForm.upi_payee_name || settingsForm.name}
                  amountInr={100}
                  note="Sample Test"
                  compact
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* ADD / EDIT PRODUCT MODAL */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={saveProduct}
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-stone-300 bg-white p-5 sm:p-6"
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="text-base font-bold text-ink">
                {editingProduct ? 'Edit Product & Variants' : 'Add Product to Storefront'}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded-lg border border-stone-200 p-1 text-stone-500 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700">Product Title *</label>
                  <input
                    type="text"
                    required
                    value={pTitle}
                    onChange={(e) => setPTitle(e.target.value)}
                    placeholder="Assam First Flush White Tip"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700">Category</label>
                  <input
                    type="text"
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value)}
                    placeholder="Black Tea / Apparel"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-stone-700">
                    Highlight Badge <span className="font-normal text-stone-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={pBadge}
                    onChange={(e) => setPBadge(e.target.value)}
                    placeholder="Fresh Harvest · Limited"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-700">Included GST %</label>
                  <select
                    value={pGst}
                    onChange={(e) => setPGst(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                  >
                    <option value={0}>0% (Exempt / Unbranded)</option>
                    <option value={5}>5% GST (Tea, Food, Handloom)</option>
                    <option value={12}>12% GST (Craft / Apparel &gt; ₹1000)</option>
                    <option value={18}>18% GST (Standard Retail)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-700">Product Description</label>
                <textarea
                  rows={2}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Material, origin, harvest notes, sizing…"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
                />
              </div>

              {/* Photo Upload or URL */}
              <div className="rounded-xl border border-stone-200 bg-paper p-3.5">
                <label className="block text-xs font-semibold text-stone-700">Product Photo</label>
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  {pImage && (
                    <img
                      src={pImage}
                      alt="Preview"
                      className="h-16 w-16 rounded-lg border border-stone-300 object-cover"
                    />
                  )}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-ink hover:border-ink">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{photoUploading ? 'Uploading…' : editingProduct ? 'Upload to CDN' : 'Upload from Phone / Laptop'}</span>
                    <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" disabled={photoUploading} />
                  </label>
                  <input
                    type="text"
                    value={pImage.startsWith('data:') ? '' : pImage}
                    onChange={(e) => setPImage(e.target.value)}
                    placeholder="Or paste image URL…"
                    className="flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {/* Multi-Variant Editor */}
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink">Sizes / Weights & Stock</span>
                  <button
                    type="button"
                    onClick={() =>
                      setPVariants([
                        ...pVariants,
                        { label: '500g Pack', sku: '', price_inr: 899, mrp_inr: 999, stock: 5 },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-forest-700 hover:underline"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Option
                  </button>
                </div>

                <div className="mt-2 space-y-2">
                  {pVariants.map((v, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-12 items-center gap-2 rounded-xl border border-stone-200 bg-paper p-2.5 text-xs"
                    >
                      <div className="col-span-4">
                        <label className="block text-[10px] text-stone-500">Option Label</label>
                        <input
                          type="text"
                          required
                          value={v.label}
                          onChange={(e) => {
                            const next = [...pVariants];
                            next[idx].label = e.target.value;
                            setPVariants(next);
                          }}
                          placeholder="250g / Size M"
                          className="w-full rounded border border-stone-300 bg-white px-2 py-1"
                        />
                      </div>
                      <div className="col-span-3">
                        <label className="block text-[10px] text-stone-500">Sell Price ₹</label>
                        <input
                          type="number"
                          required
                          min={1}
                          value={v.price_inr}
                          onChange={(e) => {
                            const next = [...pVariants];
                            next[idx].price_inr = Number(e.target.value);
                            setPVariants(next);
                          }}
                          className="w-full rounded border border-stone-300 bg-white px-2 py-1 font-mono"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] text-stone-500">MRP ₹</label>
                        <input
                          type="number"
                          min={1}
                          value={v.mrp_inr}
                          onChange={(e) => {
                            const next = [...pVariants];
                            next[idx].mrp_inr = Number(e.target.value);
                            setPVariants(next);
                          }}
                          className="w-full rounded border border-stone-300 bg-white px-2 py-1 font-mono"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[10px] text-stone-500">Stock</label>
                        <input
                          type="number"
                          min={0}
                          value={v.stock}
                          onChange={(e) => {
                            const next = [...pVariants];
                            next[idx].stock = Number(e.target.value);
                            setPVariants(next);
                          }}
                          className="w-full rounded border border-stone-300 bg-white px-2 py-1 font-mono"
                        />
                      </div>
                      <div className="col-span-1 pt-4 text-right">
                        {pVariants.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setPVariants(pVariants.filter((_, i) => i !== idx))}
                            className="text-stone-400 hover:text-red-600"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-stone-200 pt-4">
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold text-stone-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingProduct}
                className="rounded-xl bg-forest-600 px-5 py-2 text-xs font-semibold text-white hover:bg-forest-700"
              >
                {savingProduct ? 'Saving…' : 'Publish to Storefront'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DISPATCH / TRACKING MODAL */}
      {shipOrderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleShipSubmit}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-stone-300 bg-white p-5"
          >
            <h3 className="text-base font-bold text-ink">
              Dispatch Order {shipOrderModal.order_number}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-stone-700">Courier Partner</label>
              <input
                type="text"
                value={courierName}
                onChange={(e) => setCourierName(e.target.value)}
                placeholder="India Post / Delhivery / BlueDart"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700">AWB / Tracking Number</label>
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="EE123456789IN"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700">
                Tracking Link <span className="font-normal text-stone-400">(optional)</span>
              </label>
              <input
                type="url"
                value={trackingUrl}
                onChange={(e) => setTrackingUrl(e.target.value)}
                placeholder="https://www.indiapost.gov.in/..."
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShipOrderModal(null)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-forest-700"
              >
                Mark Shipped
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CREATE EXTRA STORE MODAL */}
      {newStoreOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={handleCreateExtraStore}
            className="w-full max-w-md space-y-3.5 rounded-2xl border border-stone-300 bg-white p-5"
          >
            <h3 className="text-base font-bold text-ink">Launch Another Storefront</h3>
            <div>
              <label className="block text-xs font-semibold text-stone-700">Brand / Shop Name *</label>
              <input
                type="text"
                required
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                placeholder="My Second Store"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700">Category</label>
              <input
                type="text"
                value={newStoreCategory}
                onChange={(e) => setNewStoreCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-700">Direct UPI ID</label>
              <input
                type="text"
                value={newStoreUpi}
                onChange={(e) => setNewStoreUpi(e.target.value)}
                placeholder="shop@okaxis"
                className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewStoreOpen(false)}
                className="rounded-xl border border-stone-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-forest-600 px-4 py-2 text-xs font-semibold text-white"
              >
                Create Store
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

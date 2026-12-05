import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  ShoppingBag,
  Plus,
  Minus,
  MapPin,
  MessageCircle,
  ShieldCheck,
  Tag,
  Check,
  Lock,
  Activity,
  X,
  Truck,
  ArrowRight,
  AlertCircle,
  Package,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { buildWhatsAppUrl, formatInr, getBuyerSessionToken } from '../lib/format';
import { Coupon, Product, ProductVariant, StorePublic } from '../lib/types';
import { UpiQrCard } from '../components/UpiQrCard';
import { StockLockDrawer } from '../components/StockLockDrawer';

/* ---------------- Razorpay secure checkout (order-first flow) ---------------- */

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadRazorpayScript(): Promise<NonNullable<Window['Razorpay']>> {
  return new Promise((resolve, reject) => {
    if (window.Razorpay) return resolve(window.Razorpay);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error('Razorpay failed to load')));
    script.onerror = () => reject(new Error('Razorpay script blocked or offline'));
    document.body.appendChild(script);
  });
}

async function openRazorpayCheckout(opts: {
  keyId: string;
  razorpayOrderId: string;
  amountPaise: number;
  storeName: string;
  orderNumber: string;
  buyerName: string;
  buyerPhone: string;
  buyerEmail: string;
  onDone: () => void;
  onDismiss: () => void;
}): Promise<void> {
  const Razorpay = await loadRazorpayScript();
  const rzp = new Razorpay({
    key: opts.keyId,
    order_id: opts.razorpayOrderId,
    amount: opts.amountPaise,
    currency: 'INR',
    name: opts.storeName,
    description: `Order ${opts.orderNumber}`,
    prefill: { name: opts.buyerName, contact: opts.buyerPhone, email: opts.buyerEmail },
    notes: { order_number: opts.orderNumber },
    theme: { color: '#1D5B43' },
    handler: async (response: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) => {
      try {
        await apiFetch(`/api/orders/${opts.orderNumber}/razorpay-verify`, {
          method: 'POST',
          body: JSON.stringify({
            razorpayOrderId: response.razorpay_order_id,
            razorpayPaymentId: response.razorpay_payment_id,
            razorpaySignature: response.razorpay_signature,
          }),
        });
      } catch (err) {
        console.error('Verify failed (webhook will retry):', err);
      }
      opts.onDone();
    },
    modal: { ondismiss: opts.onDismiss },
  });
  rzp.open();
}

interface CartEntry {
  productId: string;
  variantId: string;
  productTitle: string;
  variantLabel: string;
  priceInr: number;
  imageUrl: string;
  maxAvailable: number;
  quantity: number;
}

export const StorefrontPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const sessionToken = useMemo(() => getBuyerSessionToken(), []);

  const [store, setStore] = useState<StorePublic | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [activeCategory, setActiveCategory] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState<'featured' | 'price_asc' | 'price_desc' | 'newest'>('featured');
  const [copiedCoupon, setCopiedCoupon] = useState<string | null>(null);

  // Cart state persisted per store slug
  const [cart, setCart] = useState<CartEntry[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'bag' | 'payment'>('bag');
  const [inspectorOpen, setInspectorOpen] = useState(false);

  // Checkout quote & customer details
  const [couponInput, setCouponInput] = useState('');
  const [quote, setQuote] = useState<any>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [customerCity, setCustomerCity] = useState('');
  const [customerPincode, setCustomerPincode] = useState('785640');
  const [buyerNote, setBuyerNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'upi_direct' | 'cod' | 'razorpay'>('upi_direct');
  const [tsToken, setTsToken] = useState('');
  const [tsAttempt, setTsAttempt] = useState(0);
  const [platformTsKey, setPlatformTsKey] = useState('');
  useEffect(() => {
    apiFetch<{ turnstileSiteKey: string | null }>('/api/config')
      .then(config => setPlatformTsKey(config.turnstileSiteKey || '')).catch(() => {});
  }, []);

  const [upiUtr, setUpiUtr] = useState('');

  // Stock reservation state
  const [lockExpiresAt, setLockExpiresAt] = useState<number | null>(null);
  const [lockRemainingSec, setLockRemainingSec] = useState<number>(0);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');

  const fetchStorefront = useCallback(async () => {
    if (!slug) return;
    try {
      const res = await apiFetch<{
        store: StorePublic;
        products: Product[];
        coupons: Coupon[];
      }>(`/api/stores/${encodeURIComponent(slug)}?session=${encodeURIComponent(sessionToken)}`);

      setStore(res.store);
      setProducts(res.products || []);
      setCoupons(res.coupons || []);
      setNotFound(false);

      // Default selected variant for each product
      setSelectedVariants((prev) => {
        const next = { ...prev };
        for (const p of res.products || []) {
          if (!next[p.id] && p.variants.length > 0) {
            const firstInStock = p.variants.find((v) => (v.available_stock ?? v.stock) > 0) || p.variants[0];
            next[p.id] = firstInStock.id;
          }
        }
        return next;
      });

      if (!res.store.upi_id && res.store.cod_enabled) {
        setPaymentMethod('cod');
      }
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [slug, sessionToken]);

  useEffect(() => {
    setLoading(true);
    fetchStorefront();
  }, [fetchStorefront]);

  // Load persisted cart for this store
  useEffect(() => {
    if (!slug) return;
    try {
      const saved = localStorage.getItem(`haatstack_cart_${slug}`);
      if (saved) setCart(JSON.parse(saved));
      else setCart([]);
    } catch {
      setCart([]);
    }
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    localStorage.setItem(`haatstack_cart_${slug}`, JSON.stringify(cart));
  }, [cart, slug]);

  // Countdown timer for 10-minute checkout lock
  useEffect(() => {
    if (!lockExpiresAt) {
      setLockRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((lockExpiresAt - Date.now()) / 1000));
      setLockRemainingSec(rem);
      if (rem <= 0) {
        setLockExpiresAt(null);
        setCheckoutStep('bag');
        setCheckoutError('Your 10-minute stock reservation expired. Please reserve again.');
        fetchStorefront();
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lockExpiresAt, fetchStorefront]);

  // Live pricing quote whenever cart, pincode, coupon, or payment method changes
  useEffect(() => {
    if (!store || cart.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      apiFetch('/api/checkout/quote', {
        method: 'POST',
        body: JSON.stringify({
          storeId: store.id,
          items: cart.map((c) => ({ variantId: c.variantId, quantity: c.quantity })),
          pincode: customerPincode,
          couponCode: couponInput,
          paymentMethod,
        }),
      })
        .then(value => { if (!cancelled) setQuote(value); })
        .catch(() => {});
    }, 180);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [store, cart, customerPincode, couponInput, paymentMethod]);

  const categories = useMemo(() => {
    const set = new Set<string>(['All']);
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set);
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const words = q.split(/\s+/).filter(Boolean);
    const out = products.filter((p) => {
      const catOk = activeCategory === 'All' || p.category === activeCategory;
      const hay = [p.title, p.description, p.category, p.badge].map((x) => String(x || '').toLowerCase());
      const searchOk = !words.length || words.every((w) => hay.some((h) => h.includes(w)));
      return catOk && searchOk;
    });
    if (sortMode === 'price_asc' || sortMode === 'price_desc') {
      const price = (p: any) =>
        Math.min(...(p.variants?.length ? p.variants.map((v: any) => v.price_inr) : [Infinity]));
      out.sort((a: any, b: any) => (sortMode === 'price_asc' ? price(a) - price(b) : price(b) - price(a)));
    } else if (sortMode === 'newest') {
      out.sort((a: any, b: any) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }
    return out;
  }, [products, activeCategory, searchQuery, sortMode]);

  const addToCart = (product: Product, variant: ProductVariant) => {
    const avail = variant.available_stock ?? variant.stock;
    if (avail <= 0) return;

    setCart((prev) => {
      const existing = prev.find((i) => i.variantId === variant.id);
      if (existing) {
        if (existing.quantity >= avail) return prev;
        return prev.map((i) =>
          i.variantId === variant.id ? { ...i, quantity: i.quantity + 1, maxAvailable: avail } : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: variant.id,
          productTitle: product.title,
          variantLabel: variant.label,
          priceInr: variant.price_inr,
          imageUrl: product.image_url,
          maxAvailable: avail,
          quantity: 1,
        },
      ];
    });
  };

  const updateCartQty = (variantId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.variantId !== variantId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > item.maxAvailable) return item;
          return { ...item, quantity: nextQty };
        })
        .filter(Boolean) as CartEntry[]
    );
  };

  const totalItems = cart.reduce((s, i) => s + i.quantity, 0);
  const rawCartSubtotal = cart.reduce((s, i) => s + i.priceInr * i.quantity, 0);

  const handleProceedToPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) return;
    const cleanPin = customerPincode.replace(/\D/g, '');
    if (cleanPin.length !== 6) {
      setCheckoutError('Please enter a valid 6-digit Indian pincode.');
      return;
    }
    if (!customerName.trim() || customerPhone.replace(/\D/g, '').length < 10 || !customerAddress.trim()) {
      setCheckoutError('Please fill in your name, 10-digit phone number, and delivery address.');
      return;
    }

    setCheckoutBusy(true);
    setCheckoutError('');
    try {
      // The QR must show the server total including shipping, never a subtotal fallback.
      const freshQuote = await apiFetch('/api/checkout/quote', {
        method: 'POST', body: JSON.stringify({ storeId: store.id,
          items: cart.map(c => ({ variantId: c.variantId, quantity: c.quantity })),
          pincode: cleanPin, couponCode: couponInput, paymentMethod }),
      });
      const lockRes = await apiFetch<{ lockExpiresAt: number }>('/api/locks/reserve', {
        method: 'POST',
        body: JSON.stringify({
          storeId: store.id,
          sessionToken,
          items: cart.map((c) => ({ variantId: c.variantId, quantity: c.quantity })),
        }),
      });
      setQuote(freshQuote);
      setLockExpiresAt(lockRes.lockExpiresAt);
      setCheckoutStep('payment');
      fetchStorefront();
    } catch (err: any) {
      setCheckoutError(err.message || 'Could not lock inventory.');
      fetchStorefront();
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleCancelReservation = async () => {
    if (store && lockExpiresAt) {
      await apiFetch('/api/locks/release', {
        method: 'POST',
        body: JSON.stringify({ storeId: store.id, sessionToken }),
      }).catch(() => {});
    }
    setLockExpiresAt(null);
    setCheckoutStep('bag');
    fetchStorefront();
  };

  const handlePlaceOrder = async () => {
    if (!store) return;
    setCheckoutBusy(true);
    setCheckoutError('');
    try {
      const res = await apiFetch<{ orderNumber: string }>('/api/checkout/place-order', {
        method: 'POST',
        body: JSON.stringify({
          storeId: store.id,
          sessionToken,
          customer: {
            name: customerName,
            phone: customerPhone,
            address: customerAddress,
            city: customerCity || store.city,
            state: store.state,
            pincode: customerPincode,
          },
          items: cart.map((c) => ({ variantId: c.variantId, quantity: c.quantity })),
          couponCode: quote?.appliedCoupon || couponInput,
          paymentMethod,
          upiUtr,
          buyerNote,
          turnstileToken: tsToken || undefined,
        }),
      });

      setCart([]);
      localStorage.removeItem(`haatstack_cart_${slug}`);
      setLockExpiresAt(null);
      setDrawerOpen(false);

      // Razorpay: order already placed (stock locked) — ab secure gateway checkout kholo
      if (paymentMethod === 'razorpay') {
        try {
          const rzp = await apiFetch<{ razorpayOrderId: string; keyId: string; amountPaise: number }>(
            '/api/checkout/razorpay-order',
            { method: 'POST', body: JSON.stringify({ orderNumber: res.orderNumber }) }
          );
          await openRazorpayCheckout({
            keyId: rzp.keyId,
            razorpayOrderId: rzp.razorpayOrderId,
            amountPaise: rzp.amountPaise,
            storeName: store.name,
            orderNumber: res.orderNumber,
            buyerName: customerName,
            buyerPhone: customerPhone,
            buyerEmail: '',
            onDone: () => navigate(`/order/${res.orderNumber}`),
            onDismiss: () => navigate(`/order/${res.orderNumber}?payment=pending`),
          });
          return;
        } catch (rzpErr: any) {
          // Gateway down / not configured — order phir bhi live hai (pending payment)
          console.error('Razorpay checkout failed:', rzpErr);
          navigate(`/order/${res.orderNumber}?payment=failed`);
          return;
        }
      }

      navigate(`/order/${res.orderNumber}`);
    } catch (err: any) {
      setCheckoutError(err.message || 'Failed to place order.');
    } finally {
      setTsToken('');
      setTsAttempt(n => n + 1);
      setCheckoutBusy(false);
    }
  };

  if (loading) {
    return (
        <div className="hs-page-in hs-dark hs-stage min-h-[70vh] mx-auto max-w-6xl px-4 py-12 sm:px-6">
        <div className="h-44 animate-pulse rounded-2xl border border-stone-200 bg-white" />
        <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-80 animate-pulse rounded-2xl border border-stone-200 bg-white" />
          ))}
        </div>
      </div>
    );
  }

  if (notFound || !store) {
    return (
      <div className="hs-page-in hs-dark hs-stage mx-auto min-h-[70vh] max-w-xl px-4 py-20 text-center">
        <h1 className="text-2xl font-bold text-ink">Storefront not found</h1>
        <p className="mt-2 text-sm text-stone-600">
          The link <code className="font-mono">/s/{slug}</code> does not exist or has been paused by the seller.
        </p>
        <Link
          to="/auth?mode=register"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-forest-600 px-5 py-2.5 text-sm font-semibold text-white"
        >
          Claim /s/{slug} & Launch Store <ArrowRight className="h-4 w-4" />
        </Link>
      </div>
    );
  }

  const accent = store.accent_color || '#1D5B43';
  const freeMin = Number(store.free_shipping_min || 0);
  const amountForFreeShip = freeMin > 0 ? Math.max(0, freeMin - (quote?.subtotalInr ?? rawCartSubtotal)) : 0;

  return (
    <div className="hs-page-in hs-dark hs-stage pb-28">
      {/* STORE BANNER */}
      <section className="border-b border-stone-200 bg-white">
        <div className="h-1.5 w-full" style={{ backgroundColor: accent }} />
        <div className="mx-auto max-w-6xl px-4 py-7 sm:px-6 sm:py-9">
          <div className="flex flex-col justify-between gap-5 md:flex-row md:items-start">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-paper px-2.5 py-1 text-xs font-medium text-stone-700">
                  <MapPin className="h-3.5 w-3.5 text-stone-500" />
                  {store.city}, {store.state}
                </span>
                {store.upi_id && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-forest-50 px-2.5 py-1 text-xs font-semibold text-forest-700">
                    <ShieldCheck className="h-3.5 w-3.5" /> Direct UPI Verified
                  </span>
                )}
                {store.free_shipping_min > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-stone-200 px-2.5 py-1 font-mono text-[11px] text-stone-600">
                    Free delivery above {formatInr(store.free_shipping_min)}
                  </span>
                )}
              </div>

              <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink sm:text-4xl">{store.name}</h1>
              {store.verified && (
                <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-forest-600/10 px-2.5 py-1 text-[11px] font-bold text-forest-700">
                  <ShieldCheck className="h-3 w-3" /> Verified Seller
                </span>
              )}
              <p className="mt-1.5 text-sm font-medium text-stone-700">{store.tagline}</p>
              {store.description && (
                <p className="mt-2 text-xs leading-relaxed text-stone-500">{store.description}</p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setInspectorOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-paper px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-ink"
              >
                <Activity className="h-3.5 w-3.5 text-forest-700" />
                <span>Live Stock Engine</span>
              </button>

              {store.whatsapp && (
                <a
                  href={buildWhatsAppUrl(store.whatsapp, `Hi ${store.name}, I have a question about ordering from your HaatStack store!`)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-forest-600 hover:text-forest-700"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-forest-600" />
                  <span>WhatsApp Seller</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="relative inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white transition hover:opacity-95"
                style={{ backgroundColor: accent }}
              >
                <ShoppingBag className="h-4 w-4" />
                <span>Bag ({totalItems})</span>
                {rawCartSubtotal > 0 && (
                  <span className="font-mono">· {formatInr(rawCartSubtotal)}</span>
                )}
              </button>
            </div>
          </div>

          {/* ACTIVE COUPON BAR */}
          {coupons.length > 0 && (
            <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-stone-100 pt-4">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-stone-500">
                <Tag className="h-3.5 w-3.5 text-clay-600" /> Store Offers:
              </span>
              {coupons.map((c) => (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(c.code);
                    setCouponInput(c.code);
                    setCopiedCoupon(c.code);
                    setTimeout(() => setCopiedCoupon(null), 1800);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-stone-300 bg-paper px-2.5 py-1 text-xs font-medium text-ink transition hover:border-ink"
                >
                  <span className="font-mono font-bold text-forest-700">{c.code}</span>
                  <span className="text-stone-600">
                    {c.discount_type === 'percent' ? `${c.discount_value}% OFF` : `${formatInr(c.discount_value)} OFF`}
                    {c.min_order_inr > 0 ? ` above ${formatInr(c.min_order_inr)}` : ''}
                  </span>
                  {copiedCoupon === c.code && <Check className="h-3 w-3 text-forest-600" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* FILTER & SEARCH BAR */}
      <section className="mx-auto mt-6 max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex flex-wrap gap-1.5">
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setActiveCategory(cat)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeCategory === cat
                    ? 'bg-ink text-white'
                    : 'border border-stone-300 bg-white text-stone-600 hover:border-ink hover:text-ink'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as any)}
              className="rounded-xl border border-stone-300 bg-white px-2.5 py-2 text-xs font-semibold text-stone-700 focus:border-ink focus:outline-none"
            >
              <option value="featured">Featured</option>
              <option value="price_asc">Price ↑</option>
              <option value="price_desc">Price ↓</option>
              <option value="newest">Newest</option>
            </select>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search in ${store.name}…`}
              className="w-full rounded-xl border border-stone-300 bg-white px-3.5 py-2 text-xs focus:border-ink focus:outline-none sm:w-64"
            />
          </div>
        </div>

        {/* PRODUCT CATALOG GRID */}
        {filteredProducts.length === 0 ? (
          <div className="mt-8 rounded-2xl border border-stone-200 bg-white p-12 text-center">
            <Package className="mx-auto h-8 w-8 text-stone-400" />
            <h3 className="mt-3 text-sm font-bold text-ink">No products in this view yet</h3>
            <p className="mt-1 text-xs text-stone-500">
              If you are the store owner, open the Seller Console to add your first product & variants.
            </p>
          </div>
        ) : (
          <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredProducts.map((product) => {
              const chosenVarId = selectedVariants[product.id] || product.variants[0]?.id;
              const currentVariant =
                product.variants.find((v) => v.id === chosenVarId) || product.variants[0];
              if (!currentVariant) return null;

              const available = currentVariant.available_stock ?? currentVariant.stock;
              const lockedOthers = currentVariant.locked_by_others ?? 0;
              const inBagEntry = cart.find((c) => c.variantId === currentVariant.id);
              const savePct =
                currentVariant.mrp_inr > currentVariant.price_inr
                  ? Math.round(
                      ((currentVariant.mrp_inr - currentVariant.price_inr) / currentVariant.mrp_inr) * 100
                    )
                  : 0;

              return (
                <div
                  key={product.id}
                  className="flex flex-col justify-between overflow-hidden rounded-2xl border border-stone-300 bg-white transition hover:border-stone-400"
                >
                  <div>
                    {/* Product Image */}
                    <div className="relative aspect-[4/3] w-full overflow-hidden bg-stone-100">
                      {product.image_url ? (
                        <img
                          src={product.image_url}
                          alt={product.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div
                          className="flex h-full w-full flex-col items-center justify-center text-white/90"
                          style={{ backgroundColor: accent }}
                        >
                          <span className="text-3xl font-bold tracking-tight">
                            {product.title.slice(0, 2).toUpperCase()}
                          </span>
                          <span className="mt-1 font-mono text-[10px] uppercase tracking-widest opacity-80">
                            {store.name}
                          </span>
                        </div>
                      )}

                      {product.badge && (
                        <span className="absolute top-3 left-3 rounded-md bg-ink/90 px-2.5 py-1 font-mono text-[10px] font-semibold text-white backdrop-blur-xs">
                          {product.badge}
                        </span>
                      )}

                      {savePct > 0 && (
                        <span className="absolute top-3 right-3 rounded-md bg-forest-600 px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                          {savePct}% OFF
                        </span>
                      )}
                    </div>

                    <div className="p-4 sm:p-5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                          {product.category}
                        </span>
                        <span className="font-mono text-[10px] text-stone-400">
                          Incl. {product.gst_percent}% GST
                        </span>
                      </div>

                      <h3 className="mt-1 text-base font-bold leading-snug text-ink">{product.title}</h3>
                      {product.description && (
                        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-stone-600">
                          {product.description}
                        </p>
                      )}

                      {/* Variant Selector Pills */}
                      {product.variants.length > 0 && (
                        <div className="mt-3.5">
                          <span className="block text-[10px] font-semibold uppercase tracking-wider text-stone-400">
                            Select Option
                          </span>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {product.variants.map((v) => {
                              const vAvail = v.available_stock ?? v.stock;
                              const isSelected = v.id === currentVariant.id;
                              return (
                                <button
                                  key={v.id}
                                  type="button"
                                  onClick={() =>
                                    setSelectedVariants((prev) => ({ ...prev, [product.id]: v.id }))
                                  }
                                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                                    isSelected
                                      ? 'border-ink bg-ink text-white'
                                      : vAvail <= 0
                                      ? 'border-stone-200 bg-stone-50 text-stone-400 line-through'
                                      : 'border-stone-300 bg-paper text-stone-700 hover:border-ink'
                                  }`}
                                >
                                  {v.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Price, Stock Lock Status & Add Button */}
                  <div className="border-t border-stone-200 bg-paper/60 px-4 py-3.5 sm:px-5">
                    {lockedOthers > 0 && (
                      <div className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900">
                        <Lock className="h-3 w-3 shrink-0 text-clay-600" />
                        <span>
                          {lockedOthers} unit reserved in another buyer&apos;s active checkout
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="flex items-baseline gap-2">
                          <span className="font-mono text-lg font-bold tabular-nums text-ink">
                            {formatInr(currentVariant.price_inr)}
                          </span>
                          {currentVariant.mrp_inr > currentVariant.price_inr && (
                            <span className="font-mono text-xs text-stone-400 line-through">
                              {formatInr(currentVariant.mrp_inr)}
                            </span>
                          )}
                        </div>
                        <span
                          className={`block font-mono text-[11px] font-medium ${
                            available === 0
                              ? 'text-red-600'
                              : available <= 3
                              ? 'text-clay-600'
                              : 'text-forest-700'
                          }`}
                        >
                          {available === 0
                            ? lockedOthers > 0
                              ? 'Temporarily held in checkout'
                              : 'Sold Out'
                            : available <= 3
                            ? `Only ${available} left in stock`
                            : `In stock (${available} ready)`}
                        </span>
                      </div>

                      {inBagEntry ? (
                        <div className="inline-flex items-center rounded-xl border border-ink bg-white">
                          <button
                            type="button"
                            onClick={() => updateCartQty(currentVariant.id, -1)}
                            className="px-3 py-2 text-ink hover:bg-stone-100"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <span className="min-w-7 text-center font-mono text-xs font-bold text-ink">
                            {inBagEntry.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={inBagEntry.quantity >= available}
                            onClick={() => updateCartQty(currentVariant.id, 1)}
                            className="px-3 py-2 text-ink hover:bg-stone-100 disabled:opacity-30"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={available <= 0}
                          onClick={() => addToCart(product, currentVariant)}
                          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:bg-stone-300"
                          style={available > 0 ? { backgroundColor: accent } : undefined}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>{available <= 0 ? 'Unavailable' : 'Add to Bag'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* STICKY MOBILE / BOTTOM CHECKOUT BAR */}
      {totalItems > 0 && !drawerOpen && (
        <div className="fixed right-0 bottom-0 left-0 z-30 border-t border-stone-300 bg-white/95 p-3 shadow-2xl backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between px-2 sm:px-4">
            <div>
              <span className="block text-xs font-bold text-ink">
                {totalItems} {totalItems === 1 ? 'item' : 'items'} ·{' '}
                <span className="font-mono">{formatInr(quote?.totalInr ?? rawCartSubtotal)}</span>
              </span>
              <span className="block text-[11px] text-stone-500">
                {amountForFreeShip > 0
                  ? `Add ${formatInr(amountForFreeShip)} more for FREE shipping`
                  : 'Direct UPI (0% fee) & COD available'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setCheckoutStep('bag');
                setDrawerOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white shadow-sm"
              style={{ backgroundColor: accent }}
            >
              <span>Instant Checkout</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* SLIDE-OVER BAG & ATOMIC CHECKOUT DRAWER */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-lg flex-col bg-paper shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-200 bg-white px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-ink">
                  {checkoutStep === 'bag' ? 'Your Bag & Delivery' : 'Complete Payment'}
                </h2>
                {lockExpiresAt && lockRemainingSec > 0 ? (
                  <p className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-forest-700">
                    <Clock className="h-3 w-3" /> Stock reserved for you ·{' '}
                    {Math.floor(lockRemainingSec / 60)}:{String(lockRemainingSec % 60).padStart(2, '0')}
                  </p>
                ) : (
                  <p className="text-[11px] text-stone-500">{store.name} Direct Checkout</p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg border border-stone-200 p-1.5 text-stone-600 hover:border-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {cart.length === 0 ? (
                <div className="py-16 text-center">
                  <ShoppingBag className="mx-auto h-10 w-10 text-stone-300" />
                  <p className="mt-3 text-sm font-semibold text-stone-700">Your bag is empty</p>
                  <button
                    type="button"
                    onClick={() => setDrawerOpen(false)}
                    className="mt-4 rounded-xl bg-ink px-4 py-2 text-xs font-semibold text-white"
                  >
                    Browse Products
                  </button>
                </div>
              ) : checkoutStep === 'bag' ? (
                <form id="bag-form" onSubmit={handleProceedToPayment} className="space-y-5">
                  {/* Free shipping progress */}
                  {freeMin > 0 && (
                    <div className="rounded-xl border border-stone-200 bg-white p-3 text-xs">
                      {amountForFreeShip > 0 ? (
                        <p className="text-stone-700">
                          Add <strong className="font-mono text-ink">{formatInr(amountForFreeShip)}</strong> more to unlock{' '}
                          <strong className="text-forest-700">FREE delivery</strong>!
                        </p>
                      ) : (
                        <p className="font-semibold text-forest-700">
                          ✓ You unlocked FREE delivery on this order!
                        </p>
                      )}
                    </div>
                  )}

                  {/* Line Items */}
                  <div className="space-y-2.5">
                    {cart.map((item) => (
                      <div
                        key={item.variantId}
                        className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <h4 className="truncate text-xs font-bold text-ink">{item.productTitle}</h4>
                          <p className="text-[11px] text-stone-500">
                            {item.variantLabel} · <span className="font-mono">{formatInr(item.priceInr)}</span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center rounded-lg border border-stone-300">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.variantId, -1)}
                              className="px-2 py-1 text-stone-700 hover:bg-stone-100"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span className="px-2 font-mono text-xs font-bold">{item.quantity}</span>
                            <button
                              type="button"
                              disabled={item.quantity >= item.maxAvailable}
                              onClick={() => updateCartQty(item.variantId, 1)}
                              className="px-2 py-1 text-stone-700 hover:bg-stone-100 disabled:opacity-30"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                          <span className="w-16 text-right font-mono text-xs font-bold text-ink">
                            {formatInr(item.priceInr * item.quantity)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Coupon Box */}
                  <div className="rounded-xl border border-stone-200 bg-white p-3.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                      Promo / Discount Code
                    </label>
                    <input
                      type="text"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter code (e.g. FRESH10)"
                      className="mt-1.5 w-full rounded-lg border border-stone-300 px-3 py-1.5 font-mono text-xs uppercase focus:border-ink focus:outline-none"
                    />
                    {quote?.appliedCoupon && (
                      <p className="mt-1 text-[11px] font-semibold text-forest-700">
                        ✓ Code {quote.appliedCoupon} applied (−{formatInr(quote.discountInr)})
                      </p>
                    )}
                    {quote?.couponError && (
                      <p className="mt-1 text-[11px] text-clay-600">{quote.couponError}</p>
                    )}
                  </div>

                  {/* Delivery Details */}
                  <div className="space-y-3 rounded-xl border border-stone-300 bg-white p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-ink">Shipping Address</span>
                      {quote?.estimatedDays && (
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-forest-700">
                          <Truck className="h-3 w-3" /> {quote.estimatedDays}
                        </span>
                      )}
                      {quote?.estimatedDelivery?.label && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-ink">
                          · Delivery by <strong className="font-mono">{quote.estimatedDelivery.label}</strong>
                        </span>
                      )}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-stone-600">Full Name *</label>
                        <input
                          type="text"
                          required
                          value={customerName}
                          onChange={(e) => setCustomerName(e.target.value)}
                          placeholder="Rahul Baruah"
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs focus:border-ink focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-stone-600">WhatsApp / Phone *</label>
                        <input
                          type="tel"
                          required
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="9864012345"
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs focus:border-ink focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-stone-600">
                        House / Street / Landmark *
                      </label>
                      <input
                        type="text"
                        required
                        value={customerAddress}
                        onChange={(e) => setCustomerAddress(e.target.value)}
                        placeholder="AT Road, Near Dolmukh Chariali"
                        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs focus:border-ink focus:outline-none"
                      />
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-stone-600">
                          6-Digit Pincode * <span className="font-normal text-stone-400">(calculates zone)</span>
                        </label>
                        <input
                          type="text"
                          required
                          maxLength={6}
                          value={customerPincode}
                          onChange={(e) => setCustomerPincode(e.target.value.replace(/\D/g, ''))}
                          placeholder="785640"
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs focus:border-ink focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-stone-600">City / Town *</label>
                        <input
                          type="text"
                          required
                          value={customerCity}
                          onChange={(e) => setCustomerCity(e.target.value)}
                          placeholder={store.city || 'Sibsagar'}
                          className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-xs focus:border-ink focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-stone-600">
                        Order Note <span className="font-normal text-stone-400">(optional)</span>
                      </label>
                      <input
                        type="text"
                        value={buyerNote}
                        onChange={(e) => setBuyerNote(e.target.value)}
                        placeholder="Gift note or delivery timing preference…"
                        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-1.5 text-xs focus:border-ink focus:outline-none"
                      />
                    </div>
                  </div>

                  {checkoutError && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{checkoutError}</span>
                    </div>
                  )}
                </form>
              ) : (
                /* STEP 2: ATOMIC RESERVATION ACTIVE + PAYMENT */
                <div className="space-y-4">
                  <div className="rounded-xl border border-forest-600/30 bg-forest-50 p-3.5 text-xs text-forest-900">
                    <div className="flex items-center justify-between font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        <Lock className="h-3.5 w-3.5 text-forest-700" />
                        Items locked exclusively for your checkout
                      </span>
                      <button
                        type="button"
                        onClick={handleCancelReservation}
                        className="underline hover:text-ink"
                      >
                        Edit Address / Bag
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-forest-800">
                      Delivering to <strong>{customerName}</strong> ({customerPincode}) · {customerAddress}
                    </p>
                  </div>

                  <div>
                    <span className="block text-xs font-bold text-ink">Choose Payment Method</span>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {store.upi_id && (
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('upi_direct')}
                          className={`rounded-xl border p-3 text-left transition ${
                            paymentMethod === 'upi_direct'
                              ? 'border-ink bg-white ring-1 ring-ink'
                              : 'border-stone-200 bg-white/60 text-stone-600'
                          }`}
                        >
                          <span className="block text-xs font-bold text-ink">Instant UPI QR</span>
                          <span className="font-mono text-[10px] text-forest-700">Direct · ₹0 Fee</span>
                        </button>
                      )}

                      {store.cod_enabled && (
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('cod')}
                          className={`rounded-xl border p-3 text-left transition ${
                            paymentMethod === 'cod'
                              ? 'border-ink bg-white ring-1 ring-ink'
                              : 'border-stone-200 bg-white/60 text-stone-600'
                          }`}
                        >
                          <span className="block text-xs font-bold text-ink">Cash on Delivery</span>
                          <span className="font-mono text-[10px] text-stone-500">Pay at doorstep</span>
                        </button>
                      )}

                      {store.razorpay_enabled && (
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('razorpay')}
                          className={`rounded-xl border p-3 text-left transition ${
                            paymentMethod === 'razorpay'
                              ? 'border-ink bg-white ring-1 ring-ink'
                              : 'border-stone-200 bg-white/60 text-stone-600'
                          }`}
                        >
                          <span className="block text-xs font-bold text-ink">Cards / NetBanking</span>
                          <span className="font-mono text-[10px] text-stone-500">Razorpay Gateway</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {paymentMethod === 'upi_direct' && (
                    <UpiQrCard
                      upiId={store.upi_id}
                      payeeName={store.upi_payee_name || store.name}
                      amountInr={quote?.totalInr ?? rawCartSubtotal}
                      note={`Order at ${store.name}`}
                      utrValue={upiUtr}
                      onUtrChange={setUpiUtr}
                    />
                  )}

                  {paymentMethod === 'cod' && (
                    <div className="rounded-xl border border-stone-300 bg-white p-4 text-xs text-stone-700">
                      <p className="font-bold text-ink">Pay {formatInr(quote?.totalInr ?? rawCartSubtotal)} on delivery</p>
                      <p className="mt-1 leading-relaxed">
                        Your order will be confirmed immediately and dispatched to <strong>{customerPincode}</strong>. You can pay via cash or UPI to the courier partner upon arrival.
                      </p>
                    </div>
                  )}

                  {paymentMethod === 'razorpay' && (
                    <div className="rounded-xl border border-stone-300 bg-white p-4 text-xs text-stone-700">
                      <p className="font-bold text-ink">Seller Razorpay Key Connected ({store.razorpay_key_id})</p>
                      <p className="mt-1">
                        Clicking Complete Order creates your verified order record ready for gateway capture.
                      </p>
                    </div>
                  )}

                  {checkoutError && (
                    <div className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{checkoutError}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* FOOTER SUMMARY + CTA */}
            {cart.length > 0 && (
              <div className="border-t border-stone-200 bg-white p-5">
                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Items Subtotal</span>
                    <span className="font-mono">{formatInr(quote?.subtotalInr ?? rawCartSubtotal)}</span>
                  </div>
                  {(quote?.discountInr || 0) > 0 && (
                    <div className="flex justify-between font-medium text-forest-700">
                      <span>Discount ({quote.appliedCoupon})</span>
                      <span className="font-mono">−{formatInr(quote.discountInr)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-stone-600">
                    <span>
                      Shipping ({quote?.shippingZone === 'local' ? 'Regional Zone' : 'National Courier'})
                    </span>
                    <span className="font-mono">
                      {quote?.shippingInr === 0 ? 'FREE' : formatInr(quote?.shippingInr ?? store.local_shipping_fee)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-stone-200 pt-2 text-sm font-bold text-ink">
                    <span>Total Payable (Incl. GST)</span>
                    <span className="font-mono text-base">{formatInr(quote?.totalInr ?? rawCartSubtotal)}</span>
                  </div>
                </div>

                {checkoutStep === 'bag' ? (
                  <button
                    type="submit"
                    form="bag-form"
                    disabled={checkoutBusy}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
                    style={{ backgroundColor: accent }}
                  >
                    <Lock className="h-4 w-4" />
                    <span>{checkoutBusy ? 'Locking Inventory…' : 'Reserve Stock & Proceed to Pay'}</span>
                  </button>
                ) : (
                  <>
                    {(store.turnstile_site_key || platformTsKey) ? (
                      <div className="mt-3 rounded-xl border border-stone-200 bg-paper p-2.5">
                        <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-stone-500">Security check</p>
                        <TurnstileWidget key={tsAttempt} siteKey={store.turnstile_site_key || platformTsKey} onToken={setTsToken} />
                      </div>
                    ) : null}
                    <button
                      type="button"
                      onClick={handlePlaceOrder}
                      disabled={checkoutBusy}
                      className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-3 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:opacity-50"
                    >
                      <span>
                        {checkoutBusy
                          ? 'Placing Order…'
                          : paymentMethod === 'cod'
                          ? `Place COD Order · ${formatInr(quote?.totalInr ?? rawCartSubtotal)}`
                          : `Confirm Order · ${formatInr(quote?.totalInr ?? rawCartSubtotal)}`}
                      </span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <StockLockDrawer
        open={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        storeSlug={store.slug}
        storeId={store.id}
        onLocksChanged={fetchStorefront}
      />
    </div>
  );
};

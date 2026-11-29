import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Lock,
  QrCode,
  Truck,
  Sparkles,
  MapPin,
  Globe,
  CreditCard,
  Share2,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import {
  motion,
  useScroll,
  useSpring,
  useTransform,
  useMotionValue,
  MotionConfig,
  type Variants,
} from 'motion/react';
import { apiFetch } from '../lib/api';
import { formatInr } from '../lib/format';
import { StorePublic } from '../lib/types';

const EASE: [number, number, number, number] = [0.22, 1, 0.36, 1];

const fadeUp: Variants = {
  hidden: { opacity: 0, y: 30 },
  show: { opacity: 1, y: 0, transition: { duration: 0.8, ease: EASE } },
};

const staggerParent: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.09, delayChildren: 0.05 } },
};

/* ---------- Word-by-word masked reveal (Anime.js style) ---------- */
const MaskedWords: React.FC<{
  text: string;
  className?: string;
  delay?: number;
  stagger?: number;
  gradient?: boolean;
}> = ({ text, className, delay = 0, stagger = 0.055, gradient = false }) => (
  <motion.span
    className={className}
    initial="hidden"
    animate="show"
    variants={{
      hidden: {},
      show: { transition: { staggerChildren: stagger, delayChildren: delay } },
    }}
  >
    {text.split(' ').map((w, i) => (
      <span
        key={i}
        className="inline-block overflow-hidden pb-[0.14em] -mb-[0.14em] align-bottom"
      >
        <motion.span
          className={`inline-block will-change-transform ${gradient ? 'hs-gradient-text' : ''}`}
          variants={{
            hidden: { y: '115%', rotate: 4 },
            show: {
              y: '0%',
              rotate: 0,
              transition: { type: 'spring', stiffness: 110, damping: 16 },
            },
          }}
        >
          {w}&nbsp;
        </motion.span>
      </span>
    ))}
  </motion.span>
);

/* ---------- Spring-animated number (count-up on change) ---------- */
const AnimatedNumber: React.FC<{
  value: number;
  format?: (n: number) => string;
  className?: string;
}> = ({ value, format = (n) => formatInr(Math.round(n)), className }) => {
  const mv = useMotionValue(value);
  const spring = useSpring(mv, { stiffness: 140, damping: 24 });
  const text = useTransform(spring, (v) => format(v));
  useEffect(() => {
    mv.set(value);
  }, [value, mv]);
  return <motion.span className={className}>{text}</motion.span>;
};

/* ---------- Scroll progress bar ---------- */
const ScrollProgress: React.FC = () => {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 120,
    damping: 30,
    restDelta: 0.001,
  });
  return (
    <motion.div
      className="fixed left-0 right-0 top-0 z-[60] h-[3px] origin-left"
      style={{
        scaleX,
        background: 'linear-gradient(90deg, #1d5b43, #3ddc97, #b8f5d8)',
      }}
    />
  );
};

/* ---------- Ticker items ---------- */
const TICKER_ITEMS = [
  '₹0 platform commission',
  'Atomic stock locks',
  'Direct NPCI UPI + Razorpay',
  'GST-ready & retail invoices',
  'Pincode shipping zones',
  '1-tap WhatsApp dispatch',
  'SEO share previews',
  'PWA storefronts',
];

const FEATURES = [
  {
    icon: Globe,
    title: 'Your own /s/your-brand storefront',
    desc: 'A real URL, real SEO share previews on WhatsApp & Instagram, installable PWA. Not a shop-inside-someone-else\u2019s-app.',
    tint: '#3ddc97',
  },
  {
    icon: QrCode,
    title: 'Direct UPI — money never touches us',
    desc: 'Direct UPI payments with seller-confirmed verification — buyer submits UTR proof, seller confirms. Bank-to-bank settlement, Day 1, platform holds ₹0.',
    tint: '#3ddc97',
  },
  {
    icon: CreditCard,
    title: 'Automated Razorpay checkout',
    desc: 'Plug your own keys when ready: order-first flow, signature verification, and a logged webhook safety-net with retries.',
    tint: '#7dd3fc',
  },
  {
    icon: Lock,
    title: 'Atomic stock locks',
    desc: 'One handwoven piece left? A 10-minute reservation holds the last unit during checkout — time-limited locks that prevent double-selling in almost every case.',
    tint: '#fbbf24',
  },
  {
    icon: Truck,
    title: 'Pincode zones + GST billing',
    desc: 'Splits the seller\'s regional pincode zone vs national, free-shipping thresholds, printable GST-ready/retail invoices, tracking links on WhatsApp.',
    tint: '#f97362',
  },
  {
    icon: Share2,
    title: 'Built-in growth loop',
    desc: 'Coupons, rich share cards, live order tracking pages — every buyer becomes a channel for the next order.',
    tint: '#c084fc',
  },
];

/* ================================================================ */

export const HomePage: React.FC = () => {
  const [stores, setStores] = useState<StorePublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [quickStoreName, setQuickStoreName] = useState('');
  const navigate = useNavigate();

  const [itemPrice, setItemPrice] = useState(850);
  const [monthlyOrders, setMonthlyOrders] = useState(60);
  const [channel, setChannel] = useState<'haat_upi' | 'haat_rzp' | 'marketplace'>('haat_upi');

  useEffect(() => {
    apiFetch<{ stores: StorePublic[] }>('/api/stores')
      .then((d) => setStores(d.stores || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const grossMonthly = itemPrice * monthlyOrders;
  const feeRate = channel === 'haat_upi' ? 0 : channel === 'haat_rzp' ? 0.0236 : 0.18;
  const feesDeducted = Math.round(grossMonthly * feeRate);
  const netSellerKeep = grossMonthly - feesDeducted;
  const savedVsAggregator = Math.round(grossMonthly * 0.18) - feesDeducted;

  const liveSellerStores = stores.filter((s) => !s.is_reference);
  const referenceStores = stores.filter((s) => s.is_reference);

  const handleQuickStart = (e: React.FormEvent) => {
    e.preventDefault();
    const q = quickStoreName.trim();
    navigate(q ? `/auth?mode=register&store=${encodeURIComponent(q)}` : '/auth?mode=register');
  };

  /* ---- Hero mouse parallax (spring-smoothed) ---- */
  const mx = useMotionValue(0);
  const my = useMotionValue(0);
  const smx = useSpring(mx, { stiffness: 55, damping: 16 });
  const smy = useSpring(my, { stiffness: 55, damping: 16 });

  const mockRotateY = useTransform(smx, [-0.5, 0.5], [-9, 9]);
  const mockRotateX = useTransform(smy, [-0.5, 0.5], [7, -7]);
  const chipAX = useTransform(smx, [-0.5, 0.5], [-28, 28]);
  const chipAY = useTransform(smy, [-0.5, 0.5], [-18, 18]);
  const chipBX = useTransform(smx, [-0.5, 0.5], [36, -36]);
  const chipBY = useTransform(smy, [-0.5, 0.5], [26, -26]);
  const chipCX = useTransform(smx, [-0.5, 0.5], [-16, 16]);
  const chipCY = useTransform(smy, [-0.5, 0.5], [16, -16]);

  const handleHeroMouse = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    mx.set((e.clientX - r.left) / r.width - 0.5);
    my.set((e.clientY - r.top) / r.height - 0.5);
  };

  const priceFill = ((itemPrice - 200) / (4000 - 200)) * 100;
  const ordersFill = ((monthlyOrders - 10) / (300 - 10)) * 100;

  return (
    <MotionConfig reducedMotion="user">
      <ScrollProgress />

      <div className="pb-0">
        {/* ================= HERO (dark 3D stage) ================= */}
        <section
          className="hs-stage pt-14 pb-20 sm:pt-20 sm:pb-24"
          onMouseMove={handleHeroMouse}
        >
          {/* drifting aurora orbs */}
          <div className="hs-orb hs-orb-mint hs-float-slow" style={{ width: 420, height: 420, top: '-8%', right: '-4%' }} />
          <div className="hs-orb hs-orb-forest" style={{ width: 520, height: 520, bottom: '-22%', left: '-10%', animationDelay: '-6s' }} />
          <div className="hs-orb hs-orb-clay" style={{ width: 300, height: 300, top: '40%', left: '38%', animationDelay: '-11s' }} />

          <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div
              className="grid items-center gap-12 lg:grid-cols-12"
              variants={staggerParent}
              initial="hidden"
              animate="show"
            >
              {/* LEFT — copy */}
              <div className="lg:col-span-7">
                <motion.div variants={fadeUp}>
                  <span className="inline-flex items-center gap-2.5 rounded-full border border-white/12 bg-white/5 px-4 py-1.5 text-xs font-medium text-white/75 backdrop-blur-md">
                    <span className="hs-pulse-dot h-2 w-2 rounded-full bg-[#3ddc97]" />
                    Live Multi-Seller Storefront Engine · ₹0 Commission
                  </span>
                </motion.div>

                <h1 className="mt-6 text-4xl font-bold leading-[1.08] tracking-tight text-white sm:text-6xl">
                  <MaskedWords text="Your own direct" delay={0.15} />
                  <br />
                  <MaskedWords text="storefront." delay={0.4} gradient />
                  <br />
                  <MaskedWords text="Money goes straight" delay={0.6} />
                  <br />
                  <MaskedWords text="to your UPI." delay={0.85} gradient />
                </h1>

                <motion.p
                  variants={fadeUp}
                  className="mt-6 max-w-2xl text-base leading-relaxed text-white/60 sm:text-lg"
                >
                  Built for independent brands, tea growers, handloom studios, bakeries, and
                  Instagram shops. Launch a fast catalog with multi-variant pricing, atomic stock
                  locking, regional pincode shipping, and GST-ready invoices in 2 minutes. Invite-only beta — an invite code is required to register.
                </motion.p>

                {/* Quick start */}
                <motion.form
                  variants={fadeUp}
                  onSubmit={handleQuickStart}
                  className="mt-8 flex flex-col gap-3 sm:max-w-lg sm:flex-row"
                >
                  <input
                    type="text"
                    value={quickStoreName}
                    onChange={(e) => setQuickStoreName(e.target.value)}
                    placeholder="Enter your brand or shop name…"
                    className="w-full rounded-xl border border-white/12 bg-white/5 px-4 py-3.5 text-sm text-white placeholder:text-white/35 backdrop-blur-md transition focus:border-[#3ddc97]/60 focus:outline-none focus:ring-4 focus:ring-[#3ddc97]/10"
                  />
                  <motion.button
                    type="submit"
                    whileHover={{ scale: 1.03, y: -1 }}
                    whileTap={{ scale: 0.97 }}
                    transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                    className="hs-btn-glow inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-xl px-6 py-3.5 text-sm font-semibold text-white"
                  >
                    <span>Launch Live Store</span>
                    <ArrowRight className="h-4 w-4" />
                  </motion.button>
                </motion.form>

                <motion.div variants={fadeUp} className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/55">
                  {[
                    'Direct UPI QR + UTR & Razorpay ready',
                    '10-min checkout stock lock (no overselling)',
                    '1-tap WhatsApp dispatch updates',
                  ].map((t) => (
                    <span key={t} className="inline-flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-[#3ddc97]" /> {t}
                    </span>
                  ))}
                </motion.div>
              </div>

              {/* RIGHT — 3D floating product mock */}
              <motion.div variants={fadeUp} className="hs-scene lg:col-span-5">
                <div className="relative mx-auto max-w-md py-8">
                  {/* main storefront mock */}
                  <motion.div
                    style={{
                      rotateX: mockRotateX,
                      rotateY: mockRotateY,
                      transformPerspective: 1100,
                      transformStyle: 'preserve-3d',
                    }}
                    className="relative"
                  >
                    <div className="hs-float">
                      <div className="hs-mock overflow-hidden">
                        <div className="flex items-center justify-between border-b border-stone-200/70 px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-bold text-white"
                              style={{ backgroundColor: '#1D5B43' }}
                            >
                              BL
                            </span>
                            <div>
                              <p className="text-[11px] font-bold leading-tight text-ink">Brahmaputra Leaf Co.</p>
                              <p className="font-mono text-[9px] leading-tight text-stone-500">/s/brahmaputra-leaf</p>
                            </div>
                          </div>
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-forest-50 px-2 py-1 text-[9px] font-bold uppercase tracking-wide text-forest-700">
                            <span className="hs-pulse-dot h-1.5 w-1.5 rounded-full bg-forest-600" />
                            Live
                          </span>
                        </div>
                        <img
                          src="/images/orthodox-tea.jpg"
                          alt="Assam orthodox tea"
                          className="h-44 w-full object-cover"
                        />
                        <div className="flex items-center justify-between px-4 py-3.5">
                          <div>
                            <p className="text-xs font-bold text-ink">Assam Orthodox · Second Flush</p>
                            <p className="mt-0.5 font-mono text-[11px] text-stone-500">
                              250g · ₹420 <span className="text-stone-400">· 12 in stock</span>
                            </p>
                          </div>
                          <span className="rounded-lg bg-ink px-3 py-2 text-[10px] font-bold text-white">
                            Pay via UPI
                          </span>
                        </div>
                        <div className="border-t border-stone-200/70 bg-white/60 px-4 py-2 text-center font-mono text-[9px] text-stone-500">
                          Powered by HaatStack · 0% commission · Invoice auto-generated (sample storefront)
                        </div>
                      </div>
                    </div>
                  </motion.div>

                  {/* floating chip A — UPI settled toast */}
                  <motion.div
                    style={{ x: chipAX, y: chipAY, transformPerspective: 800 }}
                    className="absolute -right-3 -top-2 z-10 sm:-right-8"
                  >
                    <div className="hs-float" style={{ animationDelay: '-2.5s' }}>
                      <div className="hs-glass flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 shadow-2xl">
                        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3ddc97]/15">
                          <ShieldCheck className="h-4 w-4 text-[#3ddc97]" />
                        </span>
                        <div>
                          <p className="text-[11px] font-bold text-white">UPI paid · sample</p>
                          <p className="font-mono text-[10px] text-[#3ddc97]">₹1,250 → seller bank</p>
                        </div>
                      </div>
                    </div>
                  </motion.div>

                  {/* floating chip B — 0% fee */}
                  <motion.div
                    style={{ x: chipBX, y: chipBY, transformPerspective: 800 }}
                    className="absolute -left-3 top-[44%] z-10 sm:-left-9"
                  >
                    <div className="hs-float" style={{ animationDelay: '-5s' }}>
                      <div className="hs-glow-border rounded-2xl px-4 py-3 shadow-2xl">
                        <p className="font-mono text-xl font-bold text-white">
                          <AnimatedNumber value={0} format={() => '0%'} />
                        </p>
                        <p className="text-[10px] font-medium text-white/55">platform fee — currently ₹0</p>
                      </div>
                    </div>
                  </motion.div>

                  {/* floating chip C — verified order */}
                  <motion.div
                    style={{ x: chipCX, y: chipCY, transformPerspective: 800 }}
                    className="absolute -bottom-5 right-2 z-10 sm:-right-4"
                  >
                    <div className="hs-float" style={{ animationDelay: '-8s' }}>
                      <div className="hs-glass flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 shadow-2xl">
                        <Zap className="h-4 w-4 text-[#fbbf24]" />
                        <div>
                          <p className="font-mono text-[11px] font-bold text-white">HS-XXXXXX-XXXX</p>
                          <p className="text-[10px] text-white/55">payment verified by seller · sample</p>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                </div>
              </motion.div>
            </motion.div>
          </div>
        </section>

        {/* ================= TICKER ================= */}
        <div className="overflow-hidden border-y border-white/8 bg-[#080a09] py-3.5">
          <div className="hs-marquee">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((t, i) => (
              <span
                key={i}
                className="flex items-center gap-3.5 whitespace-nowrap font-mono text-[11px] font-semibold uppercase tracking-wider text-white/40"
              >
                <span className="text-[#3ddc97]/70">✦</span> {t}
              </span>
            ))}
          </div>
        </div>

        {/* ================= FEATURES (dark) ================= */}
        <section className="bg-[#080a09] py-20 sm:py-24">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <motion.div
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: '-80px' }}
              variants={staggerParent}
              className="max-w-2xl"
            >
              <motion.p variants={fadeUp} className="font-mono text-xs font-semibold uppercase tracking-wider text-[#3ddc97]">
                The Engine
              </motion.p>
              <motion.h2 variants={fadeUp} className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-4xl">
                Everything a modern D2C stack gives you —{' '}
                <span className="hs-gradient-text">at ₹0</span>
              </motion.h2>
            </motion.div>

            <motion.div
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: '-60px' }}
              variants={staggerParent}
              className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              {FEATURES.map((f) => (
                <motion.div
                  key={f.title}
                  variants={fadeUp}
                  whileHover={{ y: -6, transition: { type: 'spring', stiffness: 320, damping: 20 } }}
                  className="hs-glass hs-tilt-shine group rounded-2xl p-5"
                >
                  <span
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10"
                    style={{ backgroundColor: `${f.tint}1f` }}
                  >
                    <f.icon className="h-5 w-5" style={{ color: f.tint }} />
                  </span>
                  <h3 className="mt-4 text-sm font-bold text-white">{f.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-white/55">{f.desc}</p>
                </motion.div>
              ))}
            </motion.div>
          </div>
        </section>

        {/* ================= LIGHT SHEET (stores + pillars) ================= */}
        <div className="relative z-10 -mt-6 rounded-t-[2.5rem] bg-paper shadow-[0_-24px_60px_-30px_rgba(0,0,0,0.55)]">
          {/* SELLER MARGIN WORKBENCH */}
          <section className="mx-auto max-w-6xl px-4 pt-16 sm:px-6 sm:pt-20">
            <motion.div
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: '-80px' }}
              variants={staggerParent}
              className="grid items-center gap-8 lg:grid-cols-12"
            >
              <motion.div variants={fadeUp} className="lg:col-span-5">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-forest-700">
                  Seller Margin Workbench
                </p>
                <h2 className="mt-2 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                  See exactly what you keep.
                </h2>
                <p className="mt-3 text-sm leading-relaxed text-stone-600">
                  Drag the sliders. Every rupee is transparent — direct UPI settles to your bank
                  with zero platform cut, and even the optional gateway fee is just Razorpay's own
                  2.36%. Compare with what aggregator apps deduct.
                </p>
                <div className="mt-5 inline-flex items-center gap-2 rounded-xl border border-forest-200 bg-forest-50 px-3.5 py-2.5 text-xs font-semibold text-forest-800">
                  <Zap className="h-3.5 w-3.5" />
                  <span>
                    vs aggregator apps you save{' '}
                    <AnimatedNumber value={savedVsAggregator} className="font-mono" /> / month
                  </span>
                </div>
              </motion.div>

              <motion.div variants={fadeUp} className="lg:col-span-7">
                <div className="rounded-3xl border border-stone-200 bg-white p-6 shadow-sm sm:p-7">
                  <div className="grid gap-6 sm:grid-cols-2">
                    <div>
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-stone-600">Average Order Value</span>
                        <AnimatedNumber value={itemPrice} className="font-mono font-bold text-ink" />
                      </div>
                      <input
                        type="range"
                        min={200}
                        max={4000}
                        step={50}
                        value={itemPrice}
                        onChange={(e) => setItemPrice(Number(e.target.value))}
                        className="hs-range mt-3 w-full"
                        style={{ '--fill': `${priceFill}%` } as React.CSSProperties}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs font-medium">
                        <span className="text-stone-600">Orders per Month</span>
                        <span className="font-mono font-bold text-ink">{monthlyOrders} orders</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={300}
                        step={10}
                        value={monthlyOrders}
                        onChange={(e) => setMonthlyOrders(Number(e.target.value))}
                        className="hs-range mt-3 w-full"
                        style={{ '--fill': `${ordersFill}%` } as React.CSSProperties}
                      />
                    </div>
                  </div>

                  <div className="mt-6">
                    <span className="block text-xs font-medium text-stone-600">Settlement Mode</span>
                    <div className="mt-2 grid grid-cols-3 gap-1.5 text-xs">
                      {(
                        [
                          { id: 'haat_upi', label: 'Direct UPI', sub: '0% fee' },
                          { id: 'haat_rzp', label: 'Gateway', sub: '~2.36%' },
                          { id: 'marketplace', label: 'Aggregator', sub: '~18% cut' },
                        ] as const
                      ).map((c) => {
                        const active = channel === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setChannel(c.id)}
                            className={`relative rounded-xl border px-2 py-2.5 font-semibold transition ${
                              active
                                ? c.id === 'marketplace'
                                  ? 'border-clay-600 text-clay-700'
                                  : 'border-forest-600 text-forest-800'
                                : 'border-stone-200 bg-stone-50 text-stone-500 hover:border-stone-300'
                            }`}
                          >
                            {active && (
                              <motion.span
                                layoutId="channel-pill"
                                className="absolute inset-0 rounded-xl"
                                style={{
                                  backgroundColor:
                                    c.id === 'marketplace' ? 'rgba(194,89,41,0.10)' : 'rgba(29,91,67,0.10)',
                                }}
                                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                              />
                            )}
                            <span className="relative">
                              {c.label}
                              <span className="block font-mono text-[10px] font-normal opacity-70">{c.sub}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-6 rounded-2xl border border-stone-200 bg-paper p-5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-xs font-medium text-stone-600">Seller Net Payout / Month</span>
                      <AnimatedNumber
                        value={netSellerKeep}
                        className="font-mono text-3xl font-bold tabular-nums text-forest-700"
                      />
                    </div>
                    <div className="mt-3 flex items-center justify-between border-t border-stone-200 pt-3 font-mono text-[11px] text-stone-500">
                      <span>Gross: <AnimatedNumber value={grossMonthly} className="font-semibold" /></span>
                      <span>
                        Cut:{' '}
                        <strong className={feesDeducted > 0 ? 'text-clay-600' : 'text-forest-700'}>
                          −<AnimatedNumber value={feesDeducted} />
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>
              </motion.div>
            </motion.div>
          </section>

          {/* LIVE STOREFRONTS DIRECTORY */}
          <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6">
            <motion.div
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: '-80px' }}
              variants={staggerParent}
              className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end"
            >
              <motion.div variants={fadeUp}>
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-forest-700">
                  Active Storefronts
                </p>
                <h2 className="mt-1 text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                  Explore live stores running on HaatStack
                </h2>
              </motion.div>
              <motion.div variants={fadeUp}>
                <Link
                  to="/auth?mode=register"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-forest-700 hover:underline"
                >
                  <span>Create your own /s/your-brand storefront</span>
                  <ArrowUpRight className="h-4 w-4" />
                </Link>
              </motion.div>
            </motion.div>

            {loading ? (
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                {[1, 2].map((n) => (
                  <div key={n} className="h-52 animate-pulse rounded-2xl border border-stone-200 bg-white" />
                ))}
              </div>
            ) : (
              <motion.div
                initial="hidden"
                whileInView="show"
                viewport={{ once: true, margin: '-60px' }}
                variants={staggerParent}
                className="mt-6 space-y-8"
              >
                {liveSellerStores.length > 0 && (
                  <div>
                    <h3 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-stone-500">
                      Newly Launched Seller Stores ({liveSellerStores.length})
                    </h3>
                    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                      {liveSellerStores.map((store) => (
                        <StoreCard key={store.id} store={store} />
                      ))}
                    </div>
                  </div>
                )}

                <div>
                  {liveSellerStores.length > 0 && (
                    <h3 className="mb-3 font-mono text-xs font-semibold uppercase tracking-wider text-stone-500">
                      Reference Storefronts (Test Full Buyer Checkout & Seller Console)
                    </h3>
                  )}
                  <div className="grid gap-5 sm:grid-cols-2">
                    {referenceStores.map((store) => (
                      <StoreCard key={store.id} store={store} />
                    ))}
                  </div>
                </div>
              </motion.div>
            )}
          </section>

          {/* ENGINEERING PILLARS */}
          <section className="mx-auto mt-20 max-w-6xl px-4 sm:px-6">
            <motion.div
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: '-80px' }}
              variants={staggerParent}
            >
              <motion.div variants={fadeUp} className="max-w-2xl">
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-stone-500">
                  Built to Run Day-1 in Production
                </p>
                <h2 className="mt-1 text-xl font-bold text-ink sm:text-2xl">
                  Three real problems solved under the hood
                </h2>
              </motion.div>

              <div className="mt-6 grid gap-6 md:grid-cols-3">
                {[
                  {
                    n: '1',
                    icon: Lock,
                    bg: 'bg-ink',
                    title: 'Atomic Checkout Stock Locks',
                    desc: 'Small sellers often have 1 or 2 pieces left of a handwoven fabric or fresh batch. SQLite IMMEDIATE transactions place a 10-minute reservation on stock during checkout — time-limited locks that prevent double-selling of the same last unit.',
                  },
                  {
                    n: '2',
                    icon: QrCode,
                    bg: 'bg-forest-700',
                    title: 'Direct UPI QR + UTR & Gateway Hybrid',
                    desc: 'Start taking real payments on Day 1 using dynamic NPCI UPI QR codes with exact order value + seller-confirmed UTR verification—or plug in your own Razorpay keys when ready. Platform holds ₹0 of seller funds.',
                  },
                  {
                    n: '3',
                    icon: Truck,
                    bg: 'bg-clay-600',
                    title: 'Regional Pincode Zones & GST Billing',
                    desc: 'Automatically detects regional vs national pincodes (the seller\'s own pincode prefix — e.g. 78xxxx for an Assam studio — vs Rest of India), applies free-shipping thresholds, generates printable GST invoices, and sends 1-tap WhatsApp tracking links.',
                  },
                ].map((p) => (
                  <motion.div
                    key={p.n}
                    variants={fadeUp}
                    whileHover={{ y: -5, transition: { type: 'spring', stiffness: 320, damping: 20 } }}
                    className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm"
                  >
                    <div className={`flex h-9 w-9 items-center justify-center rounded-lg ${p.bg} text-white`}>
                      <p.icon className="h-4 w-4" />
                    </div>
                    <h3 className="mt-3.5 text-sm font-bold text-ink">
                      {p.n}. {p.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-stone-600">{p.desc}</p>
                  </motion.div>
                ))}
              </div>
            </motion.div>
          </section>

          {/* ================= FINAL CTA (dark stage) ================= */}
          <section className="px-4 pb-20 pt-20 sm:px-6">
            <motion.div
              initial="hidden"
              whileInView="show"
              viewport={{ once: true, margin: '-80px' }}
              variants={staggerParent}
              className="hs-stage relative mx-auto max-w-6xl overflow-hidden rounded-[2.5rem] px-6 py-16 text-center sm:px-12 sm:py-20"
            >
              <div className="hs-orb hs-orb-mint" style={{ width: 380, height: 380, top: '-30%', left: '55%' }} />
              <div className="hs-orb hs-orb-forest" style={{ width: 420, height: 420, bottom: '-40%', left: '5%', animationDelay: '-7s' }} />

              <motion.div variants={fadeUp} className="relative">
                <span className="inline-flex items-center gap-2 rounded-full border border-white/12 bg-white/5 px-4 py-1.5 text-xs font-medium text-white/70">
                  <Sparkles className="h-3.5 w-3.5 text-[#3ddc97]" /> Invite-only beta · No code. No fee.
                </span>
              </motion.div>
              <motion.h2 variants={fadeUp} className="relative mx-auto mt-5 max-w-2xl text-3xl font-bold tracking-tight text-white sm:text-5xl">
                <MaskedWords text="Turn followers into" delay={0.1} />
                <br />
                <MaskedWords text="your own customers." delay={0.35} gradient />
              </motion.h2>
              <motion.p variants={fadeUp} className="relative mx-auto mt-4 max-w-xl text-sm leading-relaxed text-white/55 sm:text-base">
                Join the sellers taking 100% of their margin home. Your storefront, your payments,
                your customers — on the internet's simplest commerce stack.
              </motion.p>
              <motion.div variants={fadeUp} className="relative mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <motion.button
                  onClick={() => navigate('/auth?mode=register')}
                  whileHover={{ scale: 1.04, y: -1 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                  className="hs-btn-glow inline-flex items-center gap-2 rounded-xl px-7 py-3.5 text-sm font-semibold text-white"
                >
                  Launch your store <ArrowRight className="h-4 w-4" />
                </motion.button>
                <motion.button
                  onClick={() => navigate('/s/brahmaputra-leaf')}
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 18 }}
                  className="hs-glass inline-flex items-center gap-2 rounded-xl px-7 py-3.5 text-sm font-semibold text-white/85"
                >
                  See a live storefront <ArrowUpRight className="h-4 w-4" />
                </motion.button>
              </motion.div>
              <motion.p variants={fadeUp} className="relative mt-10 font-mono text-[10px] uppercase tracking-widest text-white/30">
                HaatStack · Multi-seller commerce engine · Built on Cloudflare free-tier (usage limits apply)
              </motion.p>
            </motion.div>
          </section>
        </div>
      </div>
    </MotionConfig>
  );
};

/* ================================================================ */

const StoreCard: React.FC<{ store: StorePublic }> = ({ store }) => {
  return (
    <motion.div
      variants={fadeUp}
      whileHover={{ y: -7 }}
      transition={{ type: 'spring', stiffness: 300, damping: 22 }}
      className="h-full"
    >
      <Link
        to={`/s/${store.slug}`}
        className="group flex h-full flex-col justify-between rounded-2xl border border-stone-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-xl sm:p-6"
      >
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-3 w-3 rounded-full"
                style={{ backgroundColor: store.accent_color || '#1D5B43' }}
              />
              <span className="font-mono text-xs font-semibold text-stone-500">/s/{store.slug}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {store.is_reference ? (
                <span className="rounded border border-stone-300 bg-stone-100 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-stone-600">
                  Reference Store
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded bg-forest-50 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-forest-700">
                  <Sparkles className="h-2.5 w-2.5" /> Live Merchant
                </span>
              )}
              <span className="rounded bg-paper px-2 py-0.5 text-[11px] font-medium text-stone-700">
                {store.category}
              </span>
            </div>
          </div>

          <h3 className="mt-3 text-lg font-bold text-ink transition-colors group-hover:text-forest-700">
            {store.name}
            {store.verified && (
              <span className="ml-2 inline-flex items-center rounded-full bg-forest-600/10 px-2 py-0.5 align-middle text-[10px] font-bold text-forest-700">
                ✓ Verified
              </span>
            )}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-stone-600">{store.tagline}</p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-y-2 border-t border-stone-200 pt-3.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-stone-600">
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-stone-400" />
              {store.city}, {store.state}
            </span>
            <span>·</span>
            <span className="font-mono">
              {store.product_count || 0} {store.product_count === 1 ? 'item' : 'items'}
            </span>
            {store.min_price_inr ? (
              <>
                <span>·</span>
                <span className="font-mono font-semibold text-ink">From {formatInr(store.min_price_inr)}</span>
              </>
            ) : null}
          </div>

          <span className="inline-flex items-center gap-1 font-semibold text-ink transition-transform group-hover:translate-x-0.5 group-hover:text-forest-700">
            Visit <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </Link>
    </motion.div>
  );
};

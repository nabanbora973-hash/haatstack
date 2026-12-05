import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Check, AlertCircle, ArrowRight, Sparkles, Store } from 'lucide-react';
import { TurnstileWidget } from '../components/TurnstileWidget';
import { apiFetch, setSellerToken } from '../lib/api';

const STATE_PREFIXES: { state: string; prefix: string }[] = [
  { state: 'Assam & Northeast', prefix: '78' },
  { state: 'West Bengal', prefix: '70' },
  { state: 'Delhi NCR', prefix: '11' },
  { state: 'Maharashtra', prefix: '40' },
  { state: 'Karnataka', prefix: '56' },
  { state: 'Tamil Nadu', prefix: '60' },
  { state: 'Gujarat', prefix: '38' },
  { state: 'Uttar Pradesh', prefix: '20' },
];

export const AuthPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialMode = searchParams.get('mode') === 'login' ? 'login' : 'register';
  const prefillStore = searchParams.get('store') || '';

  const [mode, setMode] = useState<'register' | 'login'>(initialMode);
  const navigate = useNavigate();

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register + Launch Store fields
  const [sellerName, setSellerName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [storeName, setStoreName] = useState(prefillStore);
  const [storeSlug, setStoreSlug] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [slugManual, setSlugManual] = useState(false);
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null);
  const [category, setCategory] = useState('Tea & Pantry');
  const [city, setCity] = useState('Guwahati');
  const [stateLabel, setStateLabel] = useState('Assam');
  const [pincodePrefix, setPincodePrefix] = useState('78');
  const [upiId, setUpiId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [tsKey, setTsKey] = useState('');
  const [tsToken, setTsToken] = useState('');
  const [tsAttempt, setTsAttempt] = useState(0);
  useEffect(() => {
    apiFetch<{ turnstileSiteKey: string | null }>('/api/config')
      .then(config => setTsKey(config.turnstileSiteKey || '')).catch(() => {});
  }, []);


  useEffect(() => {
    setMode(searchParams.get('mode') === 'login' ? 'login' : 'register');
  }, [searchParams]);

  useEffect(() => {
    if (!slugManual) {
      const generated = storeName
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40);
      setStoreSlug(generated);
    }
  }, [storeName, slugManual]);

  useEffect(() => {
    if (mode !== 'register' || storeSlug.length < 3) {
      setSlugAvailable(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch<{ available: boolean }>(`/api/stores/check-slug?slug=${encodeURIComponent(storeSlug)}`)
        .then((res) => setSlugAvailable(res.available))
        .catch(() => setSlugAvailable(null));
    }, 250);
    return () => clearTimeout(timer);
  }, [storeSlug, mode]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword, turnstileToken: tsToken }),
      });
      setSellerToken(res.token);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setTsToken('');
      setTsAttempt(n => n + 1);
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          sellerName,
          email,
          password,
          phone: whatsapp,
          whatsapp,
          storeName,
          storeSlug,
          category,
          city,
          state: stateLabel,
          pincodePrefix,
          upiId,
          inviteCode,
          turnstileToken: tsToken,
        }),
      });
      setSellerToken(res.token);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Could not create store');
    } finally {
      setTsToken('');
      setTsAttempt(n => n + 1);
      setSubmitting(false);
    }
  };

  const openReferenceConsole = async (slug: string) => {
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string }>('/api/auth/reference-access', {
        method: 'POST',
        body: JSON.stringify({ slug }),
      });
      setSellerToken(res.token);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Failed to open reference console');
    } finally {
      setTsToken('');
      setTsAttempt(n => n + 1);
      setSubmitting(false);
    }
  };

  return (
    <div className="hs-page-in hs-dark hs-stage mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <div className="grid gap-8 lg:grid-cols-12">
        {/* MAIN FORM */}
        <div className="lg:col-span-7">
          <div className="rounded-2xl border border-stone-300 bg-white p-6 sm:p-8">
            <div className="flex gap-2 rounded-xl bg-paper p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'register' ? 'bg-ink text-white shadow-2xs' : 'text-stone-600 hover:text-ink'
                }`}
              >
                Create New Storefront (2 Min)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                }}
                className={`flex-1 rounded-lg py-2 text-xs font-semibold transition ${
                  mode === 'login' ? 'bg-ink text-white shadow-2xs' : 'text-stone-600 hover:text-ink'
                }`}
              >
                Existing Seller Sign In
              </button>
            </div>

            {error && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {mode === 'register' ? (
              <form onSubmit={handleRegister} className="mt-6 space-y-4">
                {tsKey && <TurnstileWidget key={`${mode}-${tsAttempt}`} siteKey={tsKey} onToken={setTsToken} />}
                <div>
                  <h1 className="text-xl font-bold text-ink">Launch your live storefront</h1>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Your store link goes live immediately. Add products & accept UPI or COD orders right away.
                  </p>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">Brand / Shop Name *</label>
                    <input
                      type="text"
                      required
                      value={storeName}
                      onChange={(e) => setStoreName(e.target.value)}
                      placeholder="e.g. Namdang Tea Estate"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-ink focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-stone-700">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-ink focus:outline-none"
                    >
                      <option>Tea & Pantry</option>
                      <option>Handloom & Apparel</option>
                      <option>Instagram Thrift / Streetwear</option>
                      <option>Home Bakery & Confectionery</option>
                      <option>Craft & Home Decor</option>
                      <option>Electronics & Accessories</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-semibold text-stone-700">Public Store Link *</label>
                    {slugAvailable === true && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest-700">
                        <Check className="h-3 w-3" /> Available
                      </span>
                    )}
                    {slugAvailable === false && (
                      <span className="text-[11px] font-semibold text-red-600">Already taken</span>
                    )}
                  </div>
                  <div className="mt-1 flex items-center rounded-lg border border-stone-300 bg-paper px-3 py-2">
                    <span className="font-mono text-xs text-stone-500">/s/</span>
                    <input
                      type="text"
                      required
                      value={storeSlug}
                      onChange={(e) => {
                        setSlugManual(true);
                        setStoreSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                      }}
                      placeholder="namdang-tea"
                      className="w-full bg-transparent font-mono text-xs font-semibold text-ink focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">City / Town</label>
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Sibsagar / Guwahati"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-ink focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">Home Shipping Region</label>
                    <select
                      value={pincodePrefix}
                      onChange={(e) => {
                        const chosen = STATE_PREFIXES.find((s) => s.prefix === e.target.value);
                        setPincodePrefix(e.target.value);
                        if (chosen) setStateLabel(chosen.state.split(' ')[0]);
                      }}
                      className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm focus:border-ink focus:outline-none"
                    >
                      {STATE_PREFIXES.map((s) => (
                        <option key={s.prefix} value={s.prefix}>
                          {s.state} ({s.prefix}xxxx)
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">
                      Direct UPI ID <span className="font-normal text-stone-400">(for 0% fee QR)</span>
                    </label>
                    <input
                      type="text"
                      value={upiId}
                      onChange={(e) => setUpiId(e.target.value)}
                      placeholder="yourshop@okaxis"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs focus:border-ink focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-stone-700">WhatsApp Number *</label>
                    <input
                      type="tel"
                      required
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="98640XXXXX"
                      className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs focus:border-ink focus:outline-none"
                    />
                  </div>
                </div>

                <div className="border-t border-stone-200 pt-4">
                  <label className="block text-xs font-semibold text-stone-700">
                    Seller Invite Code *
                    <span className="ml-1 font-normal text-stone-500">(HaatStack invite-only hai — platform admin se code lo)</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                    placeholder="HAAT-XXXX-XXXX"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-xs uppercase tracking-wider focus:border-ink focus:outline-none"
                  />
                </div>

                <div className="border-t border-stone-200 pt-4">
                  <span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-stone-500">
                    Owner Login Credentials
                  </span>
                  <div className="mt-2.5 grid gap-3.5 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-stone-700">Your Name *</label>
                      <input
                        type="text"
                        required
                        value={sellerName}
                        onChange={(e) => setSellerName(e.target.value)}
                        placeholder="Naban Borah"
                        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-ink focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700">Email *</label>
                      <input
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="you@example.com"
                        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-ink focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-stone-700">Password *</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Min 6 chars"
                        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 text-sm focus:border-ink focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || slugAvailable === false}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-forest-600 py-3 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:opacity-50"
                >
                  <span>{submitting ? 'Creating Storefront…' : 'Create Live Store & Open Console'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="mt-6 space-y-4">
                {tsKey && <TurnstileWidget key={`${mode}-${tsAttempt}`} siteKey={tsKey} onToken={setTsToken} />}
                <div>
                  <h1 className="text-xl font-bold text-ink">Sign in to Seller Console</h1>
                  <p className="mt-0.5 text-xs text-stone-500">
                    Manage catalog, verify UPI UTR payments, print GST bills, and send WhatsApp dispatch links.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700">Seller Email</label>
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="you@example.com"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-ink focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-700">Password</label>
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="••••••••"
                    className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2.5 text-sm focus:border-ink focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-ink py-3 text-sm font-semibold text-white transition hover:bg-forest-700 disabled:opacity-50"
                >
                  <span>{submitting ? 'Signing in…' : 'Open Seller Console'}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </form>
            )}
          </div>
        </div>

        {/* INSTANT SANDBOX SELLER EXPLORER */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-stone-300 bg-paper p-6">
            <div className="inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-forest-700">
              <Sparkles className="h-3 w-3" /> Instant Seller Console Preview
            </div>
            <div className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-700">
              Demo dashboard · Sample data · No real payments
            </div>
            <h2 className="mt-3 text-base font-bold text-ink">
              Want to inspect a populated Seller Dashboard first?
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-600">
              Explore the demo console of either sample store with 1 click — sample catalog, sample orders, no real money. UPI settings on demo stores are locked for safety; nothing here touches real sellers.
            </p>

            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => openReferenceConsole('brahmaputra-leaf')}
                className="flex w-full items-center justify-between rounded-xl border border-stone-300 bg-white p-3.5 text-left transition hover:border-ink"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-forest-50 text-forest-700">
                    <Store className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-ink">Brahmaputra Leaf Co.</span>
                    <span className="font-mono text-[11px] text-stone-500">Sibsagar · Tea & Variants + GST</span>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-stone-500" />
              </button>

              <button
                type="button"
                disabled={submitting}
                onClick={() => openReferenceConsole('sualkuchi-loom')}
                className="flex w-full items-center justify-between rounded-xl border border-stone-300 bg-white p-3.5 text-left transition hover:border-ink"
              >
                <div className="flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-clay-50 text-clay-700">
                    <Store className="h-4 w-4" />
                  </div>
                  <div>
                    <span className="block text-xs font-bold text-ink">Sualkuchi Loom Studio</span>
                    <span className="font-mono text-[11px] text-stone-500">Guwahati · Limited Stock (2 pcs)</span>
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-stone-500" />
              </button>
            </div>

            <div className="mt-5 rounded-xl border border-stone-200 bg-white p-3.5 text-[11px] leading-relaxed text-stone-600">
              <strong className="text-ink">Tip for Mobile PWA:</strong> Once inside the Seller Console on Android Chrome or iOS Safari, tap <strong>Add to Home Screen</strong> to install HaatStack as a standalone app icon.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

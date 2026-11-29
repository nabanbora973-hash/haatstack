import React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { Store, LayoutDashboard, Search, ArrowUpRight, PackageCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { getSellerToken } from '../lib/api';

export const Navbar: React.FC = () => {
  const isLoggedIn = Boolean(getSellerToken());
  const navigate = useNavigate();
  const location = useLocation();
  const [trackOpen, setTrackOpen] = React.useState(false);
  const [orderInput, setOrderInput] = React.useState('');

  const handleTrackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = orderInput.trim().toUpperCase();
    if (!cleaned) return;
    setTrackOpen(false);
    setOrderInput('');
    navigate(`/order/${encodeURIComponent(cleaned)}`);
  };

  const isStorePage = location.pathname.startsWith('/s/');

  return (
    <header className="no-print sticky top-0 z-30 border-b border-white/8 bg-[#080a09]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
        <div className="flex items-center gap-5">
          <Link to="/" className="group flex items-center gap-2.5">
            <motion.div
              whileHover={{ rotate: -8, scale: 1.06 }}
              transition={{ type: 'spring', stiffness: 300, damping: 15 }}
              className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#2eb57d] to-[#1d5b43] text-white shadow-[0_0_16px_rgba(61,220,151,0.35)]"
            >
              <Store className="h-4 w-4" />
            </motion.div>
            <div className="flex items-baseline gap-2">
              <span className="text-base font-bold tracking-tight text-white">HaatStack</span>
              <span className="hidden rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/50 sm:inline-block">
                Direct Commerce
              </span>
            </div>
          </Link>

          {isStorePage && (
            <Link
              to="/"
              className="hidden text-xs font-medium text-white/45 transition hover:text-white md:inline-block"
            >
              ← All Storefronts
            </Link>
          )}
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <div className="relative">
            <button
              type="button"
              onClick={() => setTrackOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-2.5 py-1.5 text-xs font-medium text-white/75 transition hover:border-[#3ddc97]/50 hover:text-white sm:px-3"
            >
              <PackageCheck className="h-3.5 w-3.5 text-[#3ddc97]" />
              <span>Track Order</span>
            </button>

            <AnimatePresence>
              {trackOpen && (
                <motion.form
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.97 }}
                  transition={{ type: 'spring', stiffness: 380, damping: 26 }}
                  onSubmit={handleTrackSubmit}
                  className="absolute right-0 mt-2 w-72 rounded-xl border border-white/12 bg-[#0d100e]/95 p-3 shadow-2xl backdrop-blur-xl"
                >
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/45">
                    Enter Order Number
                  </label>
                  <div className="mt-1.5 flex gap-1.5">
                    <input
                      type="text"
                      value={orderInput}
                      onChange={(e) => setOrderInput(e.target.value)}
                      placeholder="HS-261128-4821"
                      className="w-full rounded-lg border border-white/14 bg-white/5 px-2.5 py-1.5 font-mono text-xs uppercase text-white placeholder:text-white/30 focus:border-[#3ddc97]/60 focus:outline-none"
                      autoFocus
                    />
                    <button
                      type="submit"
                      className="hs-btn-glow rounded-lg px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </div>

          {isLoggedIn ? (
            <Link
              to="/dashboard"
              className="hs-btn-glow inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white sm:px-3.5 sm:py-2"
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              <span>Seller Console</span>
            </Link>
          ) : (
            <>
              <Link
                to="/auth?mode=login"
                className="hidden rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/70 transition hover:text-white sm:inline-block"
              >
                Seller Sign In
              </Link>
              <Link
                to="/auth?mode=register"
                className="hs-btn-glow inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-white sm:px-3.5 sm:py-2"
              >
                <span>Open Your Store</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
};

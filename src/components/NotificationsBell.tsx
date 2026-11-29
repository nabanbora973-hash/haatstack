import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Bell, Check, Package, CreditCard, Truck, Sparkles } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { apiFetch } from '../lib/api';

interface Notif {
  id: string;
  type: string;
  title: string;
  body: string;
  order_number: string;
  read_at: number | null;
  created_at: number;
}

const ICONS: Record<string, any> = {
  order_placed: Package,
  utr_submitted: CreditCard,
  payment_verified: CreditCard,
  order_shipped: Truck,
  test_event: Sparkles,
};

const timeAgo = (ts: number) => {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

export const NotificationsBell: React.FC<{ storeId: string; refreshToken: string | number }> = ({
  storeId,
  refreshToken,
}) => {
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (!storeId) return;
    try {
      const d = await apiFetch<{ notifications: Notif[]; unread: number }>(
        `/api/seller/stores/${storeId}/notifications`
      );
      setItems(d.notifications || []);
      setUnread(d.unread || 0);
    } catch {}
  }, [storeId]);

  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, [load, refreshToken]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const markAll = async () => {
    try {
      await apiFetch(`/api/seller/stores/${storeId}/notifications/read`, {
        method: 'POST',
        body: JSON.stringify({ all: true }),
      });
      await load();
    } catch {}
  };

  return (
    <div className="relative" ref={boxRef}>
      <motion.button
        whileTap={{ scale: 0.92 }}
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/5 text-white/75 transition hover:border-[#3ddc97]/50 hover:text-white"
        title="Order notifications"
      >
        <Bell className="h-4 w-4" />
        {unread > 0 && (
          <span className="hs-pulse-dot absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#3ddc97] px-1 text-[10px] font-bold text-[#05231a]">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </motion.button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 26 }}
            className="absolute right-0 z-50 mt-2 w-[22rem] overflow-hidden rounded-2xl border border-white/12 bg-[#0d100e]/97 shadow-2xl backdrop-blur-xl"
          >
            <div className="flex items-center justify-between border-b border-white/8 px-4 py-3">
              <span className="text-xs font-bold text-white">Order Notifications</span>
              {unread > 0 && (
                <button
                  onClick={markAll}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3ddc97] hover:underline"
                >
                  <Check className="h-3 w-3" /> Mark all read
                </button>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto">
              {items.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-white/40">
                  No notifications yet — orders, UTRs aur payments yahan dikhte hain.
                </p>
              ) : (
                items.map((n) => {
                  const Icon = ICONS[n.type] || Bell;
                  return (
                    <div
                      key={n.id}
                      className={`flex gap-3 border-b border-white/6 px-4 py-3 last:border-0 ${
                        n.read_at ? 'opacity-60' : ''
                      }`}
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#3ddc97]/12">
                        <Icon className="h-3.5 w-3.5 text-[#3ddc97]" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-white">{n.title}</p>
                        <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-white/55">{n.body}</p>
                        <p className="mt-1 font-mono text-[10px] text-white/30">{timeAgo(n.created_at)}</p>
                      </div>
                      {!n.read_at && <span className="ml-auto mt-1 h-2 w-2 shrink-0 rounded-full bg-[#3ddc97]" />}
                    </div>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

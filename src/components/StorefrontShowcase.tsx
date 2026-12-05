import React, { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, X } from 'lucide-react';

const INFO = {
  textiles: ['Every thread has a story.', 'A sample textile collection, presented with room for the materials and the maker’s story to shine. These images are illustrative and do not represent live seller inventory.'],
  tea: ['A little ritual. A wider audience.', 'A sample tea collection showing how thoughtful product photography can become the heart of a storefront. Visit a seller’s storefront to see their actual listings, availability and prices.'],
  craft: ['Made with character.', 'An illustrative craft collection. These images are samples, not claims about a particular artisan, origin or certification.'],
  store: ['Your products. Your identity.', 'A storefront gives your products, prices and brand story a home of their own. The storefront pictured here is a sample, not a live checkout. Registration is invite-only and requires an invite code.'],
  orders: ['A clearer view of your orders.', 'Manage orders, seller payment checks and dispatch details together. The order and price pictured here are illustrative; this card does not display or change real seller records.'],
  payments: ['Payment confidence starts with clarity.', 'Buyers pay the seller through UPI and submit a UTR. The seller must check receipt in their bank or UPI transaction history before confirming payment. A UTR alone is not proof of payment. These sample cards do not initiate any payment.'],
} as const;
type Topic = keyof typeof INFO;
const Arrow: React.FC = () => <ArrowUpRight size={21} aria-hidden="true" />;
const RoundArrow: React.FC = () => <span className="hs-gallery-round"><ArrowUpRight size={15} aria-hidden="true" /></span>;

/** Marketing-only sample imagery. No payment, order or seller API calls. */
export const StorefrontShowcase: React.FC = () => {
  const [topic, setTopic] = useState<Topic | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (topic && dialog.current && !dialog.current.open) dialog.current.showModal(); }, [topic]);
  const close = () => { dialog.current?.close(); setTopic(null); };
  return <section id="possibilities" className="hs-showcase" aria-labelledby="hs-showcase-title">
    <div className="hs-showcase-heading"><h2 id="hs-showcase-title">Your brand.<br />Every possibility.</h2><p>SAMPLE STOREFRONTS &amp; PRODUCTS<br />Explore what your website can become.</p></div>
    <div className="hs-gallery-grid">
      <div className="hs-gallery-col">
        <button type="button" className="hs-gallery-card hs-gallery-photo" onClick={() => setTopic('textiles')}>
          <img src="/images/eri-stole.jpg" alt="Cream and indigo woven textile on a wooden bench" loading="lazy" decoding="async" width="1408" height="768" />
          <span className="hs-gallery-top">Stories in every thread <Arrow /></span>
          <span className="hs-gallery-bottom">TEXTILES &amp; EVERYDAY HEIRLOOMS <RoundArrow /></span>
        </button>
        <button type="button" className="hs-gallery-card hs-gallery-payment" onClick={() => setTopic('payments')}>
          <span className="hs-gallery-mini">Familiar payments. Clear expectations.</span><span><span className="hs-gallery-h3">Pay direct.<br />Confirm with care.</span><span className="hs-gallery-description">Buyers pay the seller via UPI and submit a UTR. The seller checks receipt before confirming payment.</span></span><span className="hs-gallery-tag">Seller-confirmed · Not auto-verified</span>
        </button>
      </div>
      <div className="hs-gallery-col">
        <div className="hs-gallery-card hs-gallery-statement"><span className="hs-gallery-mini">More than a product</span><p>A little local.<br />A lot of<br />possibility.</p><span className="hs-gallery-mini">Your story. Your storefront. ↗</span></div>
        <button type="button" className="hs-gallery-card hs-gallery-store" onClick={() => setTopic('store')}>
          <span className="hs-gallery-top">A website that’s yours <Arrow /></span>
          <span className="hs-gallery-browser" aria-hidden="true"><span className="hs-gallery-browserbar"><b>BRAHMAPUTRA LEAF</b><span>SAMPLE STORE · ☰</span></span><span className="hs-gallery-cover"><img src="/images/orthodox-tea.jpg" alt="" loading="lazy" decoding="async" width="1200" height="896" /><b>Slow mornings.<br />Beautiful beginnings.</b></span><span className="hs-gallery-products"><img src="/images/green-tea.jpg" alt="" loading="lazy" decoding="async" width="1200" height="896" /><img src="/images/orthodox-tea.jpg" alt="" loading="lazy" decoding="async" width="1200" height="896" /></span></span>
          <span className="hs-gallery-bottom">YOUR PRODUCTS. YOUR IDENTITY. <RoundArrow /></span>
        </button>
      </div>
      <div className="hs-gallery-col">
        <button type="button" className="hs-gallery-card hs-gallery-photo hs-gallery-short" onClick={() => setTopic('tea')}>
          <img src="/images/orthodox-tea.jpg" alt="Amber tea in a glass cup with simple kraft packaging" loading="lazy" decoding="async" width="1200" height="896" />
          <span className="hs-gallery-top">Rooted in good taste <Arrow /></span><span className="hs-gallery-bottom">TEA &amp; LITTLE DAILY RITUALS <RoundArrow /></span>
        </button>
        <button type="button" className="hs-gallery-card hs-gallery-order" onClick={() => setTopic('orders')}>
          <span className="hs-gallery-top">Less scattered. More sorted. <Arrow /></span>
          <span className="hs-gallery-order-ui" aria-hidden="true"><span className="hs-gallery-order-row"><span>YOUR ORDER DESK</span><span>SAMPLE DATA</span></span><span className="hs-gallery-order-title">One place. A clearer day.</span><span className="hs-gallery-order-row"><span>Everyday woven stole × 1</span><span>₹1,250</span></span><span className="hs-gallery-status">● Awaiting seller payment check</span></span>
          <span className="hs-gallery-bottom">FROM ORDER TO DISPATCH <RoundArrow /></span>
        </button>
        <button type="button" className="hs-gallery-card hs-gallery-photo hs-gallery-short" onClick={() => setTopic('craft')}>
          <img src="/images/muga-bag.jpg" alt="An illustrative handcrafted woven bag" loading="lazy" decoding="async" width="1200" height="896" />
          <span className="hs-gallery-top">Carry a little character <Arrow /></span><span className="hs-gallery-bottom">CRAFT &amp; CONSIDERED DETAILS <RoundArrow /></span>
        </button>
      </div>
    </div>
    <p className="hs-gallery-disclaimer">Sample imagery and illustrative data · No real payments in these examples</p>
    <dialog ref={dialog} className="hs-gallery-dialog" aria-labelledby="hs-gallery-dialog-title" onClose={() => setTopic(null)} onClick={e => {
      if (e.target !== e.currentTarget) return;
      const r = e.currentTarget.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
    }}>
      <button type="button" className="hs-gallery-close" aria-label="Close sample explanation" onClick={close}><X size={22} /></button>
      <span className="hs-gallery-mini">HaatStack / Sample concept</span>
      <h2 id="hs-gallery-dialog-title">{topic ? INFO[topic][0] : ''}</h2><p>{topic ? INFO[topic][1] : ''}</p>
      <button type="button" className="hs-gallery-dismiss" onClick={close}>Back to exploring <Arrow /></button>
    </dialog>
  </section>;
};

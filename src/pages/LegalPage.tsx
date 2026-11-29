import React from 'react';
import { Link } from 'react-router-dom';

type Doc = 'terms' | 'privacy' | 'refund';

interface Section {
  h: string;
  p: string[];
  list?: string[];
}

const CONTACT = 'nabanbora973@gmail.com';
const UPDATED = 'November 2026';

const DOCS: Record<Doc, { title: string; kicker: string; sections: Section[] }> = {
  terms: {
    title: 'Terms of Service',
    kicker: 'The simple rules of using HaatStack.',
    sections: [
      {
        h: '1. What HaatStack is',
        p: [
          'HaatStack is an online platform built in Assam, India. It is a venue that helps independent sellers — weavers, artisans, home producers and small businesses — display their products and receive orders from buyers.',
          'HaatStack is NOT the seller of any product. Every product on HaatStack belongs to, and is sold by, the independent seller whose storefront displays it.',
        ],
      },
      {
        h: '2. Sellers',
        p: [
          'Sellers join HaatStack through an invitation code issued by the platform. By registering, a seller confirms that:',
        ],
        list: [
          'The information in their storefront (products, prices, photos, stock) is accurate and theirs to sell.',
          'Payments for orders are received by the seller directly into their own UPI account. HaatStack charges zero commission and never holds seller money.',
          'The seller is responsible for the quality, safety and legality of their goods, for honest pricing, and for packing and dispatching orders they accept.',
          'The seller is responsible for their own tax and business registrations where applicable (for example Udyam, GST when turnover requires it, or the GI-tag claims they make).',
        ],
      },
      {
        h: '3. Buyers',
        p: [
          'When you place an order, your contract of sale is with the seller. HaatStack keeps the order record, forwards your order details to the seller, and helps both sides communicate — for example through order tracking and support.',
        ],
      },
      {
        h: '4. Prohibited use',
        p: ['You agree not to use HaatStack to:'],
        list: [
          'List counterfeit goods, or misrepresent handloom/handicraft origin or GI status.',
          'List anything illegal, hazardous, or that violates any law in India.',
          'Abuse invite codes, attempt unauthorised access, scrape, or disrupt the platform.',
        ],
      },
      {
        h: '5. Availability and changes',
        p: [
          'HaatStack is offered on a best-effort basis and is evolving quickly. Features may improve or change. We may suspend a storefront that breaks these rules or risks buyer trust.',
          'These terms may be updated; the "Last updated" date above will change when they do. Continued use of the platform means you accept the current version.',
        ],
      },
      {
        h: '6. Liability',
        p: [
          'HaatStack works hard to keep order records accurate and the platform available, but we do not guarantee seller performance. In a seller–buyer dispute, HaatStack will reasonably assist both sides (records, communication, escalation) but is not itself liable for a seller\'s product, delay or loss beyond the fees the seller paid us (which for the core platform is zero).',
        ],
      },
      {
        h: '7. Contact',
        p: [`Questions about these terms: ${CONTACT} (with your store name or order number).`],
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    kicker: 'What we collect, why, and what we never do.',
    sections: [
      {
        h: '1. What we collect',
        p: ['We collect only what is needed to run orders:'],
        list: [
          'Buyer details: name, phone number, delivery address — entered by you for an order.',
          'Order details: items, quantity, amount, payment reference (UTR) if you enter it.',
          'Seller details: store name, contact, product listings, UPI ID for direct payments.',
          'Basic technical logs (for security and error-fixing).',
        ],
      },
      {
        h: '2. Why we use it',
        p: [
          'Strictly to fulfil orders, provide support, keep honest records for both sides, and prevent fraud. We do not sell your data. We do not run advertising networks. We do not send marketing spam.',
        ],
      },
      {
        h: '3. Payments',
        p: [
          'Payments happen over UPI (NPCI rails) from your own UPI app, directly to the seller\'s own UPI account. HaatStack never sees or stores your bank login, card details, or UPI PIN. We store only the order amount and the reference number you or the seller record, so both sides have proof of payment.',
        ],
      },
      {
        h: '4. Sharing',
        p: [
          'Your name, phone and address are shared only with the seller of your order — nothing more, and only as needed to deliver it. We may share data with authorities where Indian law requires it.',
        ],
      },
      {
        h: '5. Security',
        p: [
          'All traffic is encrypted (HTTPS/TLS). Access to records is limited to what each role needs. Order records are kept only as long as needed for support and honest bookkeeping.',
        ],
      },
      {
        h: '6. Your choices',
        p: [
          `You can ask us to show, correct or delete your personal data any time: ${CONTACT} with your order number or registered phone. Sellers can close their storefront on request — order records may be retained in anonymised form for accounts honesty.`,
          'We use only essential storage (session and preferences) — no third-party tracking cookies.',
        ],
      },
      {
        h: '7. Contact',
        p: [`Privacy questions: ${CONTACT}. We reply as fast as we can, usually within a week.`],
      },
    ],
  },
  refund: {
    title: 'Refund & Returns Policy',
    kicker: 'Fair, simple, and human — for both sides of the haat.',
    sections: [
      {
        h: '1. Report an issue within 48 hours',
        p: [
          'If your delivery is damaged, wrong, incomplete, or does not arrive, report it within 48 hours of delivery (or of the promised delivery date) to the seller on WhatsApp, or to us at the email below with your order number and photos.',
        ],
      },
      {
        h: '2. How it gets fixed',
        p: ['Depending on the problem, the seller offers:'],
        list: [
          'A free replacement, or',
          'A full refund to the UPI ID that paid (same UPI ID, new UPI transfer, or UTR reversal).',
        ],
      },
      {
        h: '3. Cancel before dispatch = full refund',
        p: [
          'You may cancel any order before it is dispatched and receive a full refund. After dispatch, section 1–2 apply.',
        ],
      },
      {
        h: '4. Made-to-order items',
        p: [
          'Custom or made-to-order pieces (for example bespoke weaves, made-to-measure items) can be cancelled with full refund before work starts. Once work has started, they are refundable only if defective — sellers must clearly mark such items on their storefront.',
        ],
      },
      {
        h: '5. HaatStack\'s role',
        p: [
          'Refunds are paid by the seller directly (platform never holds your money). If a seller is unresponsive or unfair, escalate to us with your order number and payment proof — we keep full order records and will step in, up to removing a seller from the platform.',
        ],
      },
      {
        h: '6. Contact',
        p: [`Escalations and refund help: ${CONTACT} — include your order number (HS-XXXXXXXX-XXXX).`],
      },
    ],
  },
};

const Breadcrumb: React.FC<{ doc: Doc }> = ({ doc }) => (
  <nav className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-stone-500">
    <Link to="/" className="transition-colors hover:text-ink">Home</Link>
    <span aria-hidden>/</span>
    {(Object.keys(DOCS) as Doc[]).map((key, i) => (
      <React.Fragment key={key}>
        {i > 0 && <span aria-hidden>·</span>}
        <Link
          to={`/${key}`}
          className={`transition-colors hover:text-ink ${key === doc ? 'text-forest-600' : ''}`}
        >
          {DOCS[key].title.split(' ')[0]}
        </Link>
      </React.Fragment>
    ))}
  </nav>
);

export const LegalPage: React.FC<{ doc: Doc }> = ({ doc }) => {
  const data = DOCS[doc];
  return (
    <div className="relative">
      <div className="hs-orb-forest pointer-events-none absolute -top-24 right-0 h-64 w-64 opacity-60" aria-hidden />
      <article className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
        <Breadcrumb doc={doc} />
        <p className="mt-8 font-mono text-[11px] uppercase tracking-[0.2em] text-forest-600">
          HaatStack · Legal
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          {data.title}
        </h1>
        <p className="mt-3 text-sm text-stone-400">{data.kicker}</p>
        <p className="mt-1 font-mono text-[11px] text-stone-500">Last updated: {UPDATED}</p>

        <div className="mt-10 space-y-8">
          {data.sections.map((s) => (
            <section key={s.h} className="rounded-2xl border border-white/8 bg-[#0b0e0c]/80 p-6">
              <h2 className="text-base font-semibold text-ink sm:text-lg">{s.h}</h2>
              <div className="mt-3 space-y-2.5">
                {s.p.map((t, i) => (
                  <p key={i} className="text-sm leading-relaxed text-stone-400">{t}</p>
                ))}
              </div>
              {s.list ? (
                <ul className="mt-3 space-y-2">
                  {s.list.map((t, i) => (
                    <li key={i} className="flex gap-2.5 text-sm leading-relaxed text-stone-400">
                      <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-forest-600" aria-hidden />
                      <span>{t}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>

        <p className="mt-10 text-center font-mono text-[11px] text-stone-500">
          HaatStack — built in Assam · haatstack.pages.dev
        </p>
      </article>
    </div>
  );
};

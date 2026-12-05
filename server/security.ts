import { HTTPException } from 'hono/http-exception';

export const PRODUCTION_ORIGINS = [
  'https://haatstack.pages.dev',
  'https://haatstack.nabanbora973.workers.dev',
];

export function isLocalUrl(raw: string): boolean {
  const host = new URL(raw).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

// Reject invalid input rather than silently changing passwords, names or SQL text.
// SQL binding and context-sensitive output escaping remain essential.
export function validateInput(value: unknown, key = '', depth = 0): void {
  const bad = (message: string): never => { throw new HTTPException(400, { message }); };
  if (depth > 12) bad('Request nesting is too deep.');
  if (typeof value === 'string') {
    if (key === 'image_url' && value.startsWith('data:')) {
      // Preserve the existing new-product compressed-image flow. Never allow SVG/HTML.
      if (value.length > 512 * 1024) bad('Compressed image is too large. Use an HTTPS image URL.');
      const match = value.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match) bad('Only JPEG, PNG and WebP image data is allowed.');
      let bytes = '';
      try { bytes = atob(match![2]); } catch { bad('Invalid image encoding.'); }
      const valid = match![1] === 'jpeg' ? bytes.charCodeAt(0) === 255 && bytes.charCodeAt(1) === 216 && bytes.charCodeAt(2) === 255
        : match![1] === 'png' ? [137,80,78,71,13,10,26,10].every((v,i) => bytes.charCodeAt(i) === v)
        : bytes.startsWith('RIFF') && bytes.slice(8,12) === 'WEBP';
      if (!valid) bad('Invalid image signature.');
      return;
    }

    if (value.length > 20000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)) bad('Invalid or oversized text field.');
    if (/^(password)$/.test(key) && value.length > 1024) bad('Password is too long.');
    if (/^(upiId|upi_id)$/.test(key) && value.trim() && !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/.test(value.trim())) bad('Please enter a valid UPI ID.');
    if (key === 'accent_color' && !/^#[0-9a-fA-F]{6}$/.test(value)) bad('Invalid accent colour.');
    if (/^(image_url|tracking_url|notification_webhook_url)$/.test(key) && value.trim()) {
      if (key === 'image_url' && /^\/(?!\/)/.test(value)) return;
      let url: URL;
      try { url = new URL(value); } catch { return bad('Please use a valid HTTPS URL.'); }
      if (url.protocol !== 'https:' || url.username || url.password) bad('Please use an HTTPS URL without embedded credentials.');
      if (key === 'notification_webhook_url' && !isPublicWebhookUrl(value)) bad('Webhook must use a public HTTPS hostname.');
    }
    return;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) bad('Invalid number.');
  if (Array.isArray(value)) {
    if (value.length > 200) bad('Too many items.');
    value.forEach(v => validateInput(v, key, depth + 1));
  } else if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length > 100) bad('Too many fields.');
    for (const [k, v] of entries) {
      if (['__proto__', 'prototype', 'constructor'].includes(k)) bad('Invalid field name.');
      const textFields = /^(email|password|sellerName|storeName|storeSlug|slug|upiId|upi_id|image_url|tracking_url|notification_webhook_url|title|description|name|phone|address|pincode|sessionToken|storeId|variantId|orderNumber|category|city|state|tagline|whatsapp|buyerNote|customer_email)$/;
      if (textFields.test(k) && v != null && typeof v !== 'string') bad(`Invalid text field: ${k}.`);
      if (/^(quantity|stock|price_inr|mrp_inr|gst_percent|local_shipping_fee|national_shipping_fee|free_shipping_min|discount_value|min_order_inr|max_discount_inr|usage_limit|handling_days|low_stock_threshold)$/.test(k)) {
        const n = Number(v);
        if (v === null || typeof v === 'object' || typeof v === 'boolean' || !Number.isFinite(n) || n < 0 || n > 100000000) bad(`Invalid numeric field: ${k}.`);
        if (k === 'quantity' && (!Number.isInteger(n) || n < 1 || n > 1000)) bad('Quantity must be between 1 and 1000.');
        if (k === 'gst_percent' && n > 100) bad('Invalid GST percentage.');
      }
      validateInput(v, k, depth + 1);
    }
  }
}

export function isPublicWebhookUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase().replace(/\.$/, '');
    // Disallow IP literals and local/reserved names; redirects are also disabled at fetch.
    // DNS-rebinding resistance additionally needs an egress proxy/hostname allowlist.
    return u.protocol === 'https:' && !u.username && !u.password && (!u.port || u.port === '443') &&
      h.includes('.') && !h.includes(':') && !/^\d+(\.\d+){3}$/.test(h) &&
      !/(^|\.)(localhost|local|internal|test|invalid|example)$/.test(h);
  } catch { return false; }
}

export function publicError(err: unknown, fallback: string): string {
  if (err instanceof HTTPException && err.status < 500) return err.message;
  if (err instanceof Error && err.message === 'One or more items in your cart are unavailable.') return err.message;
  return fallback;
}

const SECRET_FIELDS = new Set(['razorpay_key_secret', 'razorpay_webhook_secret', 'turnstile_secret_key', 'shiprocket_key', 'shiprocket_email', 'notification_webhook_url', 'password_hash', 'webhook_secret']);
export function redactReferenceData(value: any): any {
  if (Array.isArray(value)) return value.map(redactReferenceData);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .filter(([key]) => !SECRET_FIELDS.has(key)).map(([key, v]) => [key, redactReferenceData(v)]));
  return value;
}

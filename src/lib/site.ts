// Single source of truth for the production origin, used for canonical
// URLs, Open Graph/Twitter tags, and sitemap generation. Update this the
// day the real domain goes live — scripts/prerender.mjs has a copy of the
// same value (it's a plain Node script and can't import this module), so
// keep the two in sync when this changes.
export const SITE_URL = "https://quickwaiterz.com";

/** Auth redirects and shareable links always use the canonical domain in production. */
export function getAppOrigin(): string {
  // VITE_TEST_SITE is set only for the AI agent preview, so its QR codes open the preview.
  if (import.meta.env.DEV || import.meta.env.VITE_TEST_SITE) return window.location.origin;
  return SITE_URL;
}

// Access is invite-only for now: new restaurant accounts start "pending"
// and are activated by hand from /admin after a call. Every "get access"
// CTA on the marketing site opens a WhatsApp chat instead of a self-serve
// trial. Keep this the one place the number lives.
export const WHATSAPP_NUMBER = "923162612303";

export function whatsappLink(message = "Hi! I'd like to get QuickWaiterz for my restaurant."): string {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
}

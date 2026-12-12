// Only the two official addresses are used:
//   https://merchant-visit-regional-portal.pages.dev/  and  https://merchant-visit-regional.pages.dev/
// A per-upload address (abc123.<project>.pages.dev) goes to the official one; an old /app/ link (on either site) goes to the
// staff app. Runs only for the page itself (see _routes.json); all other files are served directly.
// (12 Dec 2026) the portal copy is published with PORTAL = true (deploy.yml): its page gets a strict Content-Security-Policy
// and may not be shown inside another site's frame. The staff app keeps its own policy (in its index.html) and stays
// framable, because Telegram opens it inside a frame.
const PORTAL = false;
const PORTAL_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.telegram.org https://script.google.com https://script.googleusercontent.com; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const sub = url.hostname.match(/^[^.]+\.([a-z0-9-]+\.pages\.dev)$/);
    if (sub) { url.hostname = sub[1]; return Response.redirect(url.toString(), 301); }
    if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
      url.hostname = url.hostname.replace(/-portal\.pages\.dev$/, '.pages.dev');
      url.pathname = '/';
      return Response.redirect(url.toString(), 301);
    }
    const res = await env.ASSETS.fetch(request);
    const out = new Response(res.body, res);
    out.headers.set('X-Content-Type-Options', 'nosniff');
    out.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (PORTAL) {
      out.headers.set('Content-Security-Policy', PORTAL_CSP);
      out.headers.set('X-Frame-Options', 'DENY');
      out.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
      out.headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    }
    return out;
  }
};

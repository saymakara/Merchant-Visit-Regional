// Only the two official addresses are used:
//   https://merchant-visit-regional-portal.pages.dev/  and  https://merchant-visit-regional.pages.dev/
// A per-upload address (abc123.<project>.pages.dev) goes to the official one; an old /app/ link (on either site) goes to the
// staff app. Runs only for the page itself (see _routes.json); all other files are served directly.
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
    return out;
  }
};

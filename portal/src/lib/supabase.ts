import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { resilientFetch } from '../utils/resilientFetch';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
  supabaseAnonKey &&
  supabaseUrl !== 'https://your-project-ref.supabase.co' &&
  !supabaseUrl.includes('your-project')
);

// Fallback dummy URL to prevent createClient throwing an invalid URL error when unconfigured
const clientUrl = isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co';
const clientKey = isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key';

export const supabase: SupabaseClient = createClient(clientUrl, clientKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
  realtime: {
    // (24 Dec 2026, stable connection) the "still here" signal is sent from a worker: browsers slow down the timers of a
    // background tab, which made the server drop the connection and the portal reload its lists on every return
    worker: typeof window !== 'undefined' && typeof window.Worker === 'function',
    params: {
      eventsPerSecond: 25,
    },
  },
  global: {
    // (31 Oct 2026) times each request for Settings → System Health (nothing is sent anywhere)
    // (17 Dec 2026) and asks a READ again quietly when the database was only busy for a moment (utils/resilientFetch)
    fetch: resilientFetch,
    headers: {
      'x-client-info': 'pos-sb-inventory-fast/2.0',
    },
  },
});

/** Opens the live connection again at once instead of waiting for the next automatic try (nothing when it is open). */
export function wakeLiveConnection(): void {
  if (!isSupabaseConfigured) return;
  try {
    if (supabase.getChannels().length > 0 && !supabase.realtime.isConnected()) supabase.realtime.connect();
  } catch { /* the automatic tries continue */ }
}
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeLiveConnection(); });
  window.addEventListener('online', wakeLiveConnection);
}

// Pre-warm DNS + TLS handshake to the Supabase origin immediately on module load for faster ms ping
if (isSupabaseConfigured && typeof document !== 'undefined') {
  try {
    const origin = new URL(clientUrl).origin;
    const dnsLink = document.createElement('link');
    dnsLink.rel = 'dns-prefetch';
    dnsLink.href = origin;
    document.head.appendChild(dnsLink);

    const preconnectLink = document.createElement('link');
    preconnectLink.rel = 'preconnect';
    preconnectLink.href = origin;
    preconnectLink.crossOrigin = 'anonymous';
    document.head.appendChild(preconnectLink);
  } catch {
    // ignore URL parse errors
  }
}

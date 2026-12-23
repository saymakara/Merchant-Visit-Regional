/**
 * (10 Dec 2026) One code base, two portals. The Regional portal is the same build with VITE_EDITION=REGIONAL: it has its
 * own database, Merchant Visit app and Telegram bot, and leaves out the stock pages (Merchant Deployment, Merchant History,
 * Stock Inventory, Stock Requests). (23 Dec 2026) Branch Codes is a Regional page of its own: branches and their location. The Phnom Penh build (no VITE_EDITION) is unchanged.
 */
declare const __REGIONAL_EDITION__: boolean;
/** Fixed at build time (vite.config.ts `define`): a literal true / false in the built files, so the build of the other
 *  edition drops the code entirely. Outside a Vite build (unit tests) it is false: the Phnom Penh behaviour. */
export const IS_REGIONAL: boolean = typeof __REGIONAL_EDITION__ !== 'undefined' && __REGIONAL_EDITION__;

/** pages that do not exist in the Regional portal */
export const REGIONAL_HIDDEN_TABS: ReadonlySet<string> = new Set([
  'merchants', 'merchant_history',
  'inventory', 'inventory_pos', 'inventory_sb', 'sim_cards', 'push_configuring',
  'requisitions',
]);

/** true when this portal has the page */
export const editionHasTab = (tab: string): boolean => !IS_REGIONAL || !REGIONAL_HIDDEN_TABS.has(tab);

/** The portal's name: "Regional Management Portal" in the Regional build, otherwise the Phnom Penh name. */
export const APP_NAME: string = IS_REGIONAL ? 'Regional Management Portal' : 'In-Store Management Portal';
/** In the Regional build the copied Phnom Penh name ("In-Store"/"Instore Management Portal") shows as the Regional name. */
export const editionTitle = (title?: string | null): string => {
  const t = String(title || '').trim();
  if (!t) return APP_NAME;
  return IS_REGIONAL && /^in-?\s?store management portal$/i.test(t) ? APP_NAME : t;
};

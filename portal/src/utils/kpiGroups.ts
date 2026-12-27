/** (26 Dec 2026) KPI Point Matrix: Category > Sub-Category > Item. The item is the KPI rule itself; its sub-category is the one set by hand, else the standard one of the rule code. */
const GROUPS: Record<string, string[]> = {
  Installation: ['POS_INSTALL', 'POS_INTEGRATED', 'SB_INSTALL', 'KHQR_INSTALL'],
  Replacement: ['POS_REPLACE', 'POS_BATTERY', 'SB_REPLACE', 'KHQR_REPLACE'],
  'Print & Laminate': ['KHQR_PRINT_LAMINATE', 'KHQR_MATERIAL'],
  'Operational Support': ['POS_MAINT', 'SB_MAINT'],   // and every POS_OP_ / SB_OP_ request type
  Maintenance: ['POS_INACTIVE', 'MV_POS_OFFLINE_COUNT', 'SB_MAINTENANCE'],
  'Return & Terminate': ['POS_RETURN', 'SB_RETURN'],
  'Distance Bonus': ['POS_FAR_BONUS', 'SB_FAR_BONUS', 'KHQR_FAR_BONUS'],
  Onboarding: ['CC_PRIMARY', 'CC_SUPP', 'CC_ONBOARD_FAIL', 'MV_ACCOUNT_OPENING', 'MV_QR_MERCHANT_ONBOARDING', 'MV_DECLINED_CASH_ONLY_NO_QR'],
  Delivery: ['MV_DELIVERY_MERCHANT_CREDIT_CARD'],
  'KHQR Service': ['MV_KHQR_ISSUE', 'MV_KHQR_IN_GOOD_CONDITION', 'MV_QR_REFRESHMENT', 'MV_REVIEW_GIANT_QR', 'MV_GASOLINE_KHQR_LOGO', 'MV_ADD_DUAL_CCY', 'MV_RETURN_TERMINATE_QR'],
  Inspection: ['MV_PAYWAY_INSPECTION', 'MV_QR_API_INSPECTION'],
  'Merchant Support': ['MV_KEY_MERCHANT_VISIT', 'MV_MOBILE_PHONE_SUPPORT', 'MV_PAYSOUND_ALERT_TELEGRAM', 'MV_BRING_DOCUMENT_TO_MERCHANT', 'MV_OTHER_BANK_S_PROMO', 'MV_ON_SITE_ATM_LOCATION', 'MV_MARKET_COVERAGE'],
  'Booth Event': ['MV_BOOTH_EVENT_FULL_DAY', 'MV_BOOTH_EVENT_HALF_DAY'],
  'Standby VIP': ['MV_STANDBY_VIP_FULL_DAY', 'MV_STANDBY_VIP_HALF_DAY'],
  'Branch Management': ['TL_BRANCHES'],
  'Back Office Tasks': [],   // every MV_HO_ task
  Others: [],
};
const ORDER = Object.keys(GROUPS);
const BY_CODE = new Map(ORDER.flatMap((g) => GROUPS[g].map((c) => [c, g] as const)));
const CATEGORY_ORDER = ['POS Terminal', 'Sound Box', 'KHQR', 'Credit Card', 'Merchant Visit', 'Other'];

/** A task added by hand has no fixed place: its name decides, else "Others". */
const guess = (name: string): string =>
  /return|terminat/i.test(name) ? 'Return & Terminate'
    : /replace/i.test(name) ? 'Replacement'
    : /install/i.test(name) ? 'Installation'
    : /inspect/i.test(name) ? 'Inspection'
    : /mainten/i.test(name) ? 'Maintenance'
    : /onboard/i.test(name) ? 'Onboarding'
    : 'Others';

type GroupedRule = { code: string; subCategory: string; itemGroup?: string };

export function standardSubCategory(rule: GroupedRule): string {
  if (/^(POS|SB)_OP_/.test(rule.code)) return 'Operational Support';
  if (rule.code.startsWith('MV_HO_')) return 'Back Office Tasks';
  return BY_CODE.get(rule.code) || guess(rule.subCategory);
}

export const kpiSubCategory = (rule: GroupedRule): string => rule.itemGroup?.trim() || standardSubCategory(rule);

/** Own sub-categories come after the standard ones, by name. */
const rank = (group: string): number => {
  const i = ORDER.indexOf(group);
  return i < 0 ? ORDER.length : i;
};

type SortableRule = GroupedRule & { category: string; sortOrder: number };

/** Matrix order: the items of one category and sub-category stay together. */
export function compareKpiRules(a: SortableRule, b: SortableRule): number {
  const ga = kpiSubCategory(a), gb = kpiSubCategory(b);
  return (CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category))
    || (rank(ga) - rank(gb))
    || ga.localeCompare(gb)
    || (a.sortOrder - b.sortOrder)
    || a.code.localeCompare(b.code);
}

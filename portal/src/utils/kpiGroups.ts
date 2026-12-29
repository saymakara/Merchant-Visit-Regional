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
const CATEGORY_ORDER = ['POS Terminal', 'Sound Box', 'KHQR', 'Credit Card', 'Merchant Visit', 'Team-Lead', 'Other', 'Back Office'];

const displayCategory = (r: { code: string; category: string }): string =>
  /^MV_HO_/.test(r.code) ? 'Back Office' : /^TL_/.test(r.code) ? 'Team-Lead' : r.category;

const catRank = (r: { code: string; category: string }): number => {
  const i = CATEGORY_ORDER.indexOf(displayCategory(r));
  return i < 0 ? CATEGORY_ORDER.indexOf('Other') : i;
};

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

/** Matrix order: field categories first, Team-Lead next, Back Office tasks at the bottom by default. */
export function compareKpiRules(a: SortableRule, b: SortableRule): number {
  const ga = kpiSubCategory(a), gb = kpiSubCategory(b);
  return (catRank(a) - catRank(b))
    || (rank(ga) - rank(gb))
    || ga.localeCompare(gb)
    || (a.sortOrder - b.sortOrder)
    || a.code.localeCompare(b.code);
}

/** Concise one-line Verification & Source Rule labels for the KPI Point Matrix (full DB text stays in hover title). */
const SHORT_RULE_DESC: Record<string, string> = {
  POS_INSTALL: 'Approved POS installation',
  POS_INTEGRATED: 'Approved integrated POS install',
  POS_REPLACE: 'Approved POS replacement',
  POS_BATTERY: 'Approved battery replacement',
  POS_MAINT: 'POS operational support (app)',
  POS_OP_INSPECT: 'POS inspection at merchant',
  POS_OP_TRAIN: 'Merchant staff training',
  POS_OP_PAPER: 'Paper roll delivery',
  POS_OP_ADD_MAT: 'Add POS materials',
  POS_OP_RET_MAT: 'Return POS materials',
  POS_OP_OTHERS: 'Other POS support',
  POS_INACTIVE: 'POS inactive maintenance',
  POS_RETURN: 'POS terminal returned',
  POS_ADAPTOR: 'POS adaptor delivery',
  POS_STAND: 'POS stand setup',
  POS_DOCK: 'Charging dock install',
  POS_FAR_BONUS: 'POS distance bonus',
  MV_POS_OFFLINE_COUNT: 'POS offline count (app)',
  SB_INSTALL: 'Approved Sound Box install',
  SB_REPLACE: 'Approved Sound Box replacement',
  SB_MAINTENANCE: 'Approved Sound Box maintenance',
  SB_MAINT: 'Sound Box support (app)',
  SB_OP_INSPECT: 'Sound Box inspection',
  SB_OP_TRAIN: 'Sound Box staff training',
  SB_OP_BATTERY: 'Sound Box battery swap',
  SB_OP_ADD_MAT: 'Add Sound Box materials',
  SB_OP_RET_MAT: 'Return Sound Box materials',
  SB_OP_REP_MAT: 'Replace Sound Box materials',
  SB_OP_REPLACE_MAT: 'Replace Sound Box materials',
  SB_OP_CONFIG: 'Sound Box configuration (app)',
  SB_OP_OTHERS: 'Other Sound Box support',
  SB_RETURN: 'Sound Box returned',
  SB_ADAPTOR: 'Sound Box adaptor delivery',
  SB_FAR_BONUS: 'Sound Box distance bonus',
  KHQR_INSTALL: 'New KHQR installation',
  KHQR_REPLACE: 'KHQR stand replacement',
  KHQR_PRINT_LAMINATE: 'Print & laminate QR kit',
  KHQR_MATERIAL: 'KHQR material issued',
  KHQR_FAR_BONUS: 'KHQR distance bonus',
  CC_PRIMARY: 'Approved primary card',
  CC_SUPP: 'Approved supplementary card',
  CC_ONBOARD_FAIL: 'Onboarding failed (app)',
  MV_DELIVERY_MERCHANT_CREDIT_CARD: 'Credit card delivered (app)',
  MV_BOOTH_EVENT_FULL_DAY: 'Booth event (full day)',
  MV_BOOTH_EVENT_HALF_DAY: 'Booth event (half day)',
  MV_STANDBY_VIP_FULL_DAY: 'Standby VIP (full day)',
  MV_STANDBY_VIP_HALF_DAY: 'Standby VIP (half day)',
  MV_QR_API_INSPECTION: 'QR API inspection (app)',
  TL_BRANCHES: 'Daily Zone-Lead check-in',
};

export function shortRuleDescription(rule: { code: string; subCategory: string; description?: string }): string {
  const mapped = SHORT_RULE_DESC[rule.code];
  if (mapped) return mapped;
  const raw = (rule.description || '').trim();
  if (!raw) return 'Verified record';
  if (rule.code.startsWith('MV_HO_')) return raw;

  let text = raw
    .replace(/\s*[-–—]\s*added by sync[\s\S]*$/i, '')
    .replace(/\s*\(per submission\s*\/\s*outlet\)/gi, '')
    .replace(/\s*\([^)]{16,}\)\s*$/g, '')
    .trim();

  const mvPref = /^Merchant Visit app:\s*/i;
  if (mvPref.test(text)) {
    const body = text.replace(mvPref, '').trim();
    if (body.toLowerCase() === rule.subCategory.trim().toLowerCase()) return 'Merchant Visit app';
    return body.replace(/^(POS|SB)\s+Request\s*>\s*/i, '') + ' (app)';
  }
  const opPref = /^(POS|Sound Box)\s+Operational Support:\s*/i;
  if (opPref.test(text)) {
    const body = text.replace(opPref, '').trim();
    return body.toLowerCase() === rule.subCategory.trim().toLowerCase() ? 'Operational Support (app)' : body;
  }
  return text || 'Verified record';
}

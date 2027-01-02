/** (26 Dec 2026) KPI Point Matrix: Category > Sub-Category > Item. The item is the KPI rule itself; its sub-category is the one set by hand, else the standard one of the rule code. */
const GROUPS: Record<string, string[]> = {
  Installation: ['POS_INSTALL', 'POS_INTEGRATED', 'SB_INSTALL', 'KHQR_INSTALL', 'MV_GIANT_QR_INSTALLATION'],
  Replacement: ['POS_REPLACE', 'SB_REPLACE', 'KHQR_REPLACE'],
  'Return & Termination': ['POS_RETURN', 'SB_RETURN', 'MV_RETURN_TERMINATE_QR'],
  Configuration: ['POS_OP_CONFIG', 'SB_OP_CONFIG', 'MV_ADD_DUAL_CCY'],
  Training: ['POS_OP_TRAIN', 'SB_OP_TRAIN'],
  Inspection: ['POS_OP_INSPECT', 'POS_OP_INSPECT_ALL', 'SB_OP_INSPECT', 'SB_OP_INSPECT_ALL', 'MV_PAYWAY_INSPECTION', 'MV_QR_API_INSPECTION'],
  'Maintenance & Support': ['POS_MAINT', 'POS_BATTERY', 'POS_INACTIVE', 'POS_INACTIVE_ALL', 'MV_POS_OFFLINE_COUNT', 'SB_MAINT', 'SB_MAINTENANCE', 'SB_MAINTENANCE_ALL'],   // and every other POS_OP_ / SB_OP_ request type
  'QR Printing': ['KHQR_PRINT_LAMINATE', 'KHQR_MATERIAL'],
  'Distance Bonus': ['POS_FAR_BONUS', 'SB_FAR_BONUS', 'KHQR_FAR_BONUS'],
  Application: [],
  Onboarding: ['CC_PRIMARY', 'CC_SUPP', 'CC_ONBOARD_FAIL', 'MV_ACCOUNT_OPENING', 'MV_QR_MERCHANT_ONBOARDING'],
  'Loan Referral': ['MV_REFERRAL_LOAN'],
  Delivery: ['MV_DELIVERY_MERCHANT_CREDIT_CARD', 'MV_BRING_DOCUMENT_TO_MERCHANT'],
  'Merchant Visit': ['MV_KYC', 'MV_KEY_MERCHANT_VISIT', 'MV_DECLINED_CASH_ONLY_NO_QR', 'MV_KHQR_ISSUE', 'MV_KHQR_IN_GOOD_CONDITION', 'MV_QR_REFRESHMENT', 'MV_REVIEW_GIANT_QR', 'MV_GASOLINE_KHQR_LOGO', 'MV_MOBILE_PHONE_SUPPORT', 'MV_PAYSOUND_ALERT_TELEGRAM', 'MV_OTHER_BANK_S_PROMO', 'MV_MARKET_COVERAGE'],
  'ATM Support': ['MV_ON_SITE_ATM_LOCATION'],
  'Merchant Support': [],
  'Remote Call': ['MV_KHQR_FOLLOW_UP_CALL', 'MV_KHQR_CALL_NOT_SUCCESS'],
  'Booth & Standby': ['MV_BOOTH_EVENT_FULL_DAY', 'MV_BOOTH_EVENT_HALF_DAY', 'MV_STANDBY_VIP_FULL_DAY', 'MV_STANDBY_VIP_HALF_DAY'],
  'Zone Monitoring': ['TL_BRANCHES'],
  'Profile Update': [],
  Reporting: [],
  'Staff Records': [],
  'Back Office Tasks': [],   // an MV_HO_ task without its own sub-category
  Others: [],
};
const ORDER = Object.keys(GROUPS);
const BY_CODE = new Map(ORDER.flatMap((g) => GROUPS[g].map((c) => [c, g] as const)));
const CATEGORY_ORDER = ['POS Terminal', 'Sound Box', 'KHQR', 'Credit Card', 'Merchant Visit', 'Cross Sale', 'Booth', 'Standby', 'Zone-Lead', 'Other', 'Back Office'];

/** (1 Jan 2027) Categories of the official KPI list. Only names for the KPI Point Matrix: the stored category stays, as the KPI totals are built on it. */
const MATRIX_CATEGORY: Record<string, string[]> = {
  KHQR: ['MV_ADD_DUAL_CCY', 'MV_GIANT_QR_INSTALLATION', 'MV_KEY_MERCHANT_VISIT', 'MV_RETURN_TERMINATE_QR', 'MV_KHQR_FOLLOW_UP_CALL', 'MV_KHQR_CALL_NOT_SUCCESS'],
  'Cross Sale': ['MV_QR_MERCHANT_ONBOARDING', 'MV_ACCOUNT_OPENING', 'MV_REFERRAL_LOAN'],
  Booth: ['MV_BOOTH_EVENT_FULL_DAY', 'MV_BOOTH_EVENT_HALF_DAY'],
  Standby: ['MV_STANDBY_VIP_FULL_DAY', 'MV_STANDBY_VIP_HALF_DAY'],
};
const MATRIX_BY_CODE = new Map(Object.entries(MATRIX_CATEGORY).flatMap(([cat, codes]) => codes.map((c) => [c, cat] as const)));

export const matrixCategory = (r: { code: string; category: string }): string =>
  /^MV_HO_/.test(r.code) ? 'Back Office' : /^TL_/.test(r.code) ? 'Zone-Lead' : MATRIX_BY_CODE.get(r.code) || r.category;

const catRank = (r: { code: string; category: string }): number => {
  const i = CATEGORY_ORDER.indexOf(matrixCategory(r));
  return i < 0 ? CATEGORY_ORDER.indexOf('Other') : i;
};

/** (1 Jan 2027) Back Office tasks stored as "Other" with a name of their own in the matrix; the rest of them show "Other". */
const GENERAL_LABEL: Record<string, string> = {
  MV_HO_TRACKING_MANAGING_ALL_BOOTH_EVENT: 'Booth',
  MV_HO_BOOK_ITSM_CREATE_USER_MODIFY_CREAT: 'System Request',
  // (2 Jan 2027) the same two tasks under their Regional code
  MV_HO_REG_TRACKING_MANAGING_ALL_BOOTH_EV: 'Booth',
  MV_HO_REG_BOOK_ITSM_CREATE_USER_MODIFY_C: 'System Request',
};
/** The name shown for a Back Office task: its product, else Booth, System Request or Other. */
export const backOfficeLabel = (r: { code: string; category: string }): string =>
  r.category === 'Other' ? GENERAL_LABEL[r.code] || 'Other' : r.category;

/** (1 Jan 2027) Back Office tasks are listed by that name. */
const BACK_OFFICE_ORDER = ['POS Terminal', 'Sound Box', 'KHQR', 'Credit Card', 'Merchant Visit', 'Booth', 'System Request', 'Other'];
const productRank = (r: { code: string; category: string }): number =>
  /^MV_HO_/.test(r.code) ? BACK_OFFICE_ORDER.indexOf(backOfficeLabel(r)) : 0;

/** A task added by hand has no fixed place: its name decides, else "Others". */
const guess = (name: string): string =>
  /return|terminat/i.test(name) ? 'Return & Termination'
    : /replace/i.test(name) ? 'Replacement'
    : /install/i.test(name) ? 'Installation'
    : /inspect/i.test(name) ? 'Inspection'
    : /mainten/i.test(name) ? 'Maintenance & Support'
    : /onboard/i.test(name) ? 'Onboarding'
    : 'Others';

type GroupedRule = { code: string; subCategory: string; itemGroup?: string };

export function standardSubCategory(rule: GroupedRule): string {
  if (rule.code.startsWith('MV_HO_')) return 'Back Office Tasks';
  return BY_CODE.get(rule.code) || (/^(POS|SB)_OP_/.test(rule.code) ? 'Maintenance & Support' : guess(rule.subCategory));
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
    || (productRank(a) - productRank(b))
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
  POS_OP_INSPECT: 'POS inspection at merchant (1 terminal)',
  POS_OP_INSPECT_ALL: '2 or more terminals at the same outlet',
  POS_OP_TRAIN: 'Merchant staff training',
  POS_OP_PAPER: 'Paper roll delivery',
  POS_OP_ADD_MAT: 'Add POS materials',
  POS_OP_RET_MAT: 'Return POS materials',
  POS_OP_OTHERS: 'Other POS support',
  POS_INACTIVE: 'POS inactive maintenance (1 terminal)',
  POS_INACTIVE_ALL: '2 or more terminals at the same outlet',
  POS_RETURN: 'POS terminal returned',
  POS_ADAPTOR: 'POS adaptor delivery',
  POS_STAND: 'POS stand setup',
  POS_DOCK: 'Charging dock install',
  POS_FAR_BONUS: 'POS distance bonus',
  MV_POS_OFFLINE_COUNT: 'POS offline count (app)',
  SB_INSTALL: 'Approved Sound Box install',
  SB_REPLACE: 'Approved Sound Box replacement',
  SB_MAINTENANCE: 'Approved Sound Box maintenance (1 sound box)',
  SB_MAINTENANCE_ALL: '2 or more sound boxes at the same outlet',
  SB_MAINT: 'Sound Box support (app)',
  SB_OP_INSPECT: 'Sound Box inspection (1 sound box)',
  SB_OP_INSPECT_ALL: '2 or more sound boxes at the same outlet',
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
  MV_GIANT_QR_INSTALLATION: 'Giant QR installation (app)',
  MV_KYC: 'KYC done at a KHQR installation (app)',
  MV_REFERRAL_LOAN: 'Loan referral sent to branch (app)',
  MV_KHQR_FOLLOW_UP_CALL: 'Call or recall answered (app)',
  MV_KHQR_CALL_NOT_SUCCESS: 'Call not answered: counted, no points',
  TL_BRANCHES: 'Daily Zone-Lead check-in',
};

/** The matrix shows a fixed text for this task, whatever its description says. */
export const hasFixedRuleText = (code: string): boolean => code in SHORT_RULE_DESC;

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

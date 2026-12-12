import { User, Device, Branch, Requisition, StageInfo, LifecycleStage } from '../types';

// Branch list only. Staff come from the database (no staff names or phone numbers are kept in this public code).
export const RAW_BRANCHES: { id: string; name: string; st: [string, string, string, string, string][] }[] = [
  {"id": "100", "name": "Head Office Branch", "st": []},
  {"id": "101", "name": "Borei Keyla Branch", "st": []},
  {"id": "102", "name": "Mao Tse Toung Branch", "st": []},
  {"id": "103", "name": "Stade Chas Branch", "st": []},
  {"id": "104", "name": "Tuek Thla Branch", "st": []},
  {"id": "105", "name": "Toul Kork Branch", "st": []},
  {"id": "106", "name": "Central Branch", "st": []},
  {"id": "107", "name": "Stung Mean Chey Branch", "st": []},
  {"id": "108", "name": "Independent Monument Branch", "st": []},
  {"id": "109", "name": "Chbar Ampov Branch", "st": []},
  {"id": "110", "name": "Chaom Chau Branch", "st": []},
  {"id": "111", "name": "Samdach Sothearos Branch", "st": []},
  {"id": "112", "name": "Ou Baek K'am Branch", "st": []},
  {"id": "113", "name": "Saensokh Branch", "st": []},
  {"id": "114", "name": "Russey Keo Branch", "st": []},
  {"id": "115", "name": "Phsar Derm Thkov Branch", "st": []},
  {"id": "116", "name": "Santhor Mok Branch", "st": []},
  {"id": "117", "name": "Chamkar Doung Branch", "st": []},
  {"id": "119", "name": "Chraoy Changvar Branch", "st": []},
  {"id": "120", "name": "Samdach Monireth Branch", "st": []},
  {"id": "121", "name": "Chaom Chau 2 Branch", "st": []},
  {"id": "122", "name": "Mittapheap Branch", "st": []},
  {"id": "123", "name": "Boeng Trabaek Branch", "st": []},
  {"id": "124", "name": "Chaom Chau 3 Branch", "st": []},
  {"id": "126", "name": "Samraong Kraom Branch", "st": []},
  {"id": "127", "name": "Stueng Mean Chey 2 Branch", "st": []},
  {"id": "129", "name": "Grand Phnom Penh Branch", "st": []},
  {"id": "130", "name": "Khan Praek Pnov Branch", "st": []},
  {"id": "131", "name": "Kamboul Branch", "st": []},
  {"id": "132", "name": "Chamkar Mon Branch", "st": []},
  {"id": "133", "name": "Nirouth Branch", "st": []},
  {"id": "134", "name": "Ou Baek K'am 2 Branch", "st": []},
  {"id": "801", "name": "Central Market Branch", "st": []}
];

export function buildInitialUsers(): User[] {
  const users: User[] = [];
  let seq = 1;
  RAW_BRANCHES.forEach(b => {
    (b.st || []).forEach(row => {
      const empId = String(row[0] || `EMP-${seq}`);
      const name = String(row[1] || 'Staff Officer').trim();
      const position = String(row[2] || 'MS Officer').trim();
      const rawStatus = String(row[3] || 'Operating').trim();
      const status = rawStatus === 'Operating' ? 'Operating' : 'Pending';
      const contact = String(row[4] || '').trim();
      const isSuperAdmin = empId === '8986' || empId === '5546';
      const accessRole = isSuperAdmin ? 'SUPER_ADMIN' : b.id === '100' ? 'ADMIN' : 'BRANCH';
      users.push({
        uid: `USR-${empId}-${seq++}`,
        empId,
        name,
        label: `${name} (${empId})`,
        accessRole,
        branchId: b.id,
        branchName: b.name,
        position,
        contact,
        status,
        updatedAt: '2026-10-18',
        password: empId,
        location: 'Phnom Penh',
      });
    });
  });
  return users;
}

export function buildInitialBranches(users: User[]): Branch[] {
  return RAW_BRANCHES.map(b => {
    const branchUsers = users.filter(u => u.branchId === b.id);
    const staff = branchUsers.filter(u => u.status !== 'Suspended').map(u => u.name);
    return {
      id: b.id,
      code: b.id,
      name: b.name,
      region: 'Phnom Penh',
      staff: Array.from(new Set(staff.length > 0 ? staff : branchUsers.map(u => u.name))),
      staffDetails: branchUsers
    };
  });
}

export const STAGE_META: Record<LifecycleStage, StageInfo> = {
  HQ_STOCK: {
    label: 'Admin HQ Stock (Branch Code 100)',
    badgeClassLight: 'bg-slate-100 text-slate-700 border-slate-300 font-semibold',
    badgeClassDark: 'bg-slate-100 text-slate-700 border-slate-300 font-semibold',
    short: 'Admin HQ Stock',
    color: '#334155'
  },
  BRANCH_RESERVE: {
    label: 'Branch Reserve',
    badgeClassLight: 'bg-sky-100 text-sky-800 border-sky-300 font-semibold dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-400/40',
    badgeClassDark: 'bg-sky-500/20 text-sky-200 border-sky-400/40 font-semibold',
    short: 'Branch Reserve',
    color: '#0284c7'
  },
  CONFIGURING: {
    label: 'Under Configuring',
    badgeClassLight: 'bg-amber-50 text-amber-800 border-amber-200 font-semibold dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/40',
    badgeClassDark: 'bg-amber-500/20 text-amber-200 border-amber-400/40 font-semibold',
    short: 'Under Configuring',
    color: '#f59e0b'
  },
  COMPLETE: {
    label: 'Installed Live',
    badgeClassLight: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold',
    badgeClassDark: 'bg-emerald-50 text-emerald-800 border-emerald-200 font-semibold',
    short: 'Installed Live',
    color: '#0f766e'
  },
  FAULTY: {
    label: 'Terminated & Returned',
    badgeClassLight: 'bg-rose-50 text-rose-800 border-rose-200 font-semibold',
    badgeClassDark: 'bg-rose-50 text-rose-800 border-rose-200 font-semibold',
    short: 'Terminated & Returned',
    color: '#be123c'
  },
  LOST: {
    label: 'Device Lost',
    badgeClassLight: 'bg-rose-50 text-rose-800 border-rose-200 font-semibold dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/40',
    badgeClassDark: 'bg-rose-500/20 text-rose-200 border-rose-400/40 font-semibold',
    short: 'Device Lost',
    color: '#be123c'
  }
};

export const RAW_DEVICES: Array<{
  s: string;
  m: string;
  dt: string;
  b: string;
  stf: string;
  g: LifecycleStage;
  mid: string;
  tid: string;
  mn: string;
  mp: string;
  ad: string;
  dd: string;
  rr: string;
  rc: number;
}> = [];

export function deriveBatterySerial(serial: string, isPos: boolean = true, index: number = 0): string {
  if (isPos) {
    // POS Battery Serial format sample: 160525A0005709
    const match = serial.match(/\d+$/);
    const offset = match ? Math.max(0, parseInt(match[0].slice(-4), 10) - 297) : index;
    const seq = String(5709 + offset).padStart(7, '0');
    return `160525A${seq}`;
  }
  const clean = serial.replace(/^(POS-|SB-)/i, '');
  return `SB-BAT-${clean}`;
}

export function buildInitialDevices(branches: Branch[]): Device[] {
  if (RAW_DEVICES.length === 0) return [];
  return RAW_DEVICES.map((d, idx) => {
    const bObj = branches.find(b => b.id === d.b) || branches[0];
    const isPos = true;
    const batterySerial = deriveBatterySerial(d.s, isPos, idx);
    const cycleEvents: string[] = [
      `${d.dt} 08:30:00 | Cycle #1: HQ Stock-In | Registered in Branch Code 100 (HQ Warehouse) · Battery: ${batterySerial} (24m cycle start) — Officer: SAY Chanmakara (8986)`,
    ];
    if (d.b !== '100') {
      cycleEvents.unshift(
        `${d.dt} 14:15:00 | Cycle #1: Branch Dispatch | Assigned to Branch Code ${d.b} (${bObj.name}) Reserve — Officer: ${d.stf}`
      );
    }
    if (d.mn) {
      cycleEvents.unshift(
        `${d.dd || "2026-10-15"} 11:20:00 | Cycle #${(d.rc || 0) + 1}: Merchant Installation | Installed at ${d.mn} (MID: ${d.mid}, TID: ${d.tid}) in Branch Code ${d.b} — Officer: ${d.stf}`
      );
    }
    if (d.rr) {
      cycleEvents.unshift(
        `${d.dd || "2026-10-16"} 16:40:00 | Cycle #${(d.rc || 0) + 1}: Return / RMA | Flagged "${d.rr}" in Branch Code ${d.b} — Ready for refurbishment or HQ return`
      );
    }

    return {
      serial: d.s,
      batterySerial,
      batteryInstalledDate: d.dt,
      type: "POS Terminal",
      model: d.m || "Wizar POS Q2 Pro",
      stockInDate: d.dt,
      branchId: d.b,
      branchName: bObj.name,
      staff: d.stf,
      installedByStaff: d.stf,
      replacedByStaff: (d.rc && d.rc > 0) ? (d.stf === 'NI Oudomroth (10811)' ? 'CHHOEUN Seyha (5546)' : 'SEOUN Chettra (25490)') : undefined,
      returnedByStaff: (d.rr || (d.rc && d.rc > 0 && d.g === 'BRANCH_RESERVE')) ? (d.stf === 'NI Oudomroth (10811)' ? 'SAY Chanmakara (8986)' : 'CHHOEUN Seyha (5546)') : undefined,
      stage: d.g,
      deploymentStatus: d.g === "COMPLETE" ? "Deployed" : (d.g === "BRANCH_RESERVE" || d.g === "HQ_STOCK" ? "In-Stock (Reserve)" : "In-process"),
      stockStatus: d.g === "COMPLETE" ? "At Merchant" : "In-Stock",
      mid: d.mid,
      tid: d.tid,
      merchantName: d.mn,
      merchantPhone: d.mp,
      location: "Phnom Penh",
      address: d.ad,
      deployedDate: d.dd,
      returnReason: d.rr,
      redeployCount: d.rc,
      hoursInStage: 12,
      updatedAt: d.dd || d.dt,
      note: d.mn ? `Assigned to ${d.mn} (${d.mid})` : `Stored in Branch Code ${d.b} (${bObj.name}) Reserve (Battery: ${batterySerial})`,
      history: cycleEvents,
      archived: false,
      integrityHash: `SHA256-${d.s}-${1000 + idx}`
    };
  });
}

export function createInitialRequisitions(): Requisition[] {
  return [];
}


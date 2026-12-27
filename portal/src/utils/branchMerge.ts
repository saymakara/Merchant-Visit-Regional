import type { Branch, User } from '../types';
import { isUserInPhnomPenh } from './fieldScope';
import { deduplicateStaffList } from './staffUtils';

/** The server's branch list, keeping the staff names this browser already holds for each branch. */
export function mergeServerBranches(current: Branch[], server: Array<Omit<Branch, 'staff' | 'staffDetails'>>): Branch[] {
  const local = new Map(current.map((b) => [b.id, b]));
  return server.map((b) => ({
    ...(local.get(b.id) || { staff: [], staffDetails: [] }),
    id: b.id,
    code: b.code,
    name: b.id === '100' ? 'Head Office' : b.name,
    region: b.region,
  }));
}

/** Puts the active Phnom Penh staff names on their branch. With an empty account list the names already shown are kept. */
export function withStaffNames(branches: Branch[], users: User[]): Branch[] {
  const byBranch = new Map<string, string[]>();
  for (const u of users) {
    if (u.status === 'Suspended' || !isUserInPhnomPenh(u)) continue;
    const id = String(u.branchId).trim();
    const name = u.name.trim();
    const list = byBranch.get(id) || [];
    if (!list.includes(name)) list.push(name);
    byBranch.set(id, list);
  }
  return branches.map((b) => ({
    ...b,
    staff: users.length > 0
      ? byBranch.get(String(b.code).trim()) || byBranch.get(String(b.id).trim()) || []
      : deduplicateStaffList(b.staff || []),
  }));
}

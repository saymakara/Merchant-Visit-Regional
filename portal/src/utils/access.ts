/**
 * (2 Jan 2027, as Phnom Penh) Portal role "Viewer": sees the records of every branch and can download the lists, but changes nothing.
 * The database refuses every change from a Viewer (SQL 22); these helpers only keep the change buttons off the screen.
 */
import type { UserRole } from '../types';

export const isViewer = (role: UserRole | string | null | undefined): boolean => role === 'VIEWER';
/** the records of every branch, not only one */
export const seesAllBranches = (role: UserRole | string | null | undefined): boolean =>
  role === 'SUPER_ADMIN' || role === 'ADMIN' || role === 'VIEWER';
/** pages a Viewer never opens: accounts, audit log, settings and the entry page of the own KPI */
const VIEWER_CLOSED = new Set(['users', 'iam', 'audit_log', 'settings', 'brand_logo', 'back_office_kpi']);
export const pageClosedTo = (role: UserRole | string | null | undefined, tab: string): boolean => isViewer(role) && VIEWER_CLOSED.has(tab);
export const VIEW_ONLY_TEXT = 'View only: a Viewer account cannot make changes.';

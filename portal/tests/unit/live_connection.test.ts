// (24 Dec 2026) Live channel rule (catch up once after a break) and the shared branch helpers.
// Run: npx tsx tests/unit/live_connection.test.ts
import { channelStatus } from '../../src/utils/liveChannel';
import { mergeServerBranches, withStaffNames } from '../../src/utils/branchMerge';
let fails = 0;
const ok = (c: boolean, m: string) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
let now = 1_000_000;
Date.now = () => now;

let log: string[] = [];
const s = channelStatus({ onLive: (l) => log.push(l ? 'live' : 'down'), onBack: (ms) => log.push('back ' + ms) });
s('SUBSCRIBED');
ok(log.join() === 'live', 'first connection: live, no catch-up read');
s('SUBSCRIBED');
ok(log.join() === 'live', 'repeated status: nothing twice');
log = []; s('CHANNEL_ERROR'); now += 4000; s('TIMED_OUT'); now += 3000; s('SUBSCRIBED');
ok(log.join() === 'down,live,back 7000', 'break: one catch-up, measured from the first problem');
log = [];
const late = channelStatus({ onLive: (l) => log.push(l ? 'live' : 'down'), onBack: () => log.push('back') });
late('TIMED_OUT'); late('SUBSCRIBED');
ok(log.join() === 'live,back', 'first try failed: changes since the page load are read once');

const b = (id: string, name: string, staff: string[]) => ({ id, code: id, name, region: 'Phnom Penh', staff, staffDetails: [] }) as any;
const merged = mergeServerBranches([b('100', 'Old', ['A']), b('200', 'Old 2', ['B'])], [b('100', 'HQ', []), b('300', 'New', [])]);
ok(merged.length === 2 && merged[0].name === 'Head Office' && merged[0].staff[0] === 'A' && merged[1].staff.length === 0, "server list wins, known staff names are kept, branch 100 is 'Head Office'");
const user = (branchId: string, name: string, status = 'Active', location = 'Phnom Penh') => ({ branchId, name, status, location }) as any;
const named = withStaffNames([b('100', 'x', ['Old']), b('200', 'y', ['Old'])], [user('100', ' Dara '), user('100', 'Dara'), user('100', 'Gone', 'Suspended')]);
ok(named[0].staff.join() === 'Dara' && named[1].staff.length === 0, 'active staff once per branch, suspended accounts left out');
ok(withStaffNames([b('100', 'x', ['Keep'])], [])[0].staff.join() === 'Keep', 'no accounts loaded: names on the screen are kept');
console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
process.exit(fails ? 1 : 0);

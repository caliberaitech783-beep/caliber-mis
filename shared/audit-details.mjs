// What the Audit Trail keeps of the details an action hands it.
//
// Owner, 6 Dec 2026 ("Yes, build both"): until then the Audit Trail writer threw away every detail a screen worked out
// (the A Form no. a line had before, from whom to whom, whose OTP it was, how many). It keeps the safe ones now:
// - a detail is kept only when the list of its screen (the Module column of the Audit Trail) names it, at every depth;
// - the never-list wins over everything, at every depth: no rupee figure of pay, no bank name, account no., IFSC, PAN,
//   UAN or Aadhaar, no OTP digits, password or key, no mobile, phone or chat number, no reason of a person's leave;
//   a run of ten or more digits inside a kept value is hidden as well;
// - a value is cut to 240 letters, a list to 20 items, three levels deep, and a line's details to about 4,000 characters.
// A name that a later change hands over is not kept until someone puts it on one of the lists: test/audit-details.test.mjs
// reads every audit line of the server and fails until each name is decided. Lines written before 6 Dec 2026 have no
// details: they were never kept. The server stores what auditDetailsRecord leaves (audit_events.details); the Audit Trail
// screen, its Excel and PDF and the Excel of automation A21 show it in words with auditDetailsText.

export const AUDIT_DETAIL_LIMITS = Object.freeze({text: 240, items: 20, depth: 3, line: 4000});
// The key that names the details left out because the line was full.
export const AUDIT_DETAILS_CUT = '_cut';
const HIDDEN = '[number hidden]';

// A name is never kept when one of its words is here. A name is read as words: toPay is "to pay", bankName "bank name",
// passAmount "pass amount", chatId "chat id".
export const NEVER_WORDS = Object.freeze([
 // Pay: any rupee figure.
 'amount', 'gross', 'pay', 'salary', 'wage', 'wages', 'income', 'deduction', 'deductions', 'advance', 'arrear', 'basic', 'ctc',
 'net', 'rate', 'rupees', 'epf', 'pf', 'esic', 'tds',
 // Bank details and identity numbers.
 'bank', 'account', 'ifsc', 'pan', 'uan', 'aadhaar', 'aadhar',
 // Secrets.
 'password', 'passcode', 'pin', 'token', 'secret', 'hash', 'credential', 'credentials', 'cookie', 'authorization',
 // How a person is reached.
 'mobile', 'phone', 'contact', 'email', 'chat', 'ip', 'address',
]);
// Names that are never kept as a whole: an OTP itself and the other one-time codes and keys. otpFrom (who gave the OTP)
// and nitishOtpCount (how many OTPs) are kept: they are not the OTP.
export const NEVER_NAMES = Object.freeze(['otp', 'otpCode', 'otpHash', 'otpValue', 'code', 'apiKey', 'privateKey']);

const NEVER_WORD_SET = new Set(NEVER_WORDS);
const NEVER_NAME_SET = new Set(NEVER_NAMES.map((name) => name.toLowerCase()));
const words = (name) => String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[^A-Za-z0-9]+/g, ' ').trim().toLowerCase().split(/\s+/);
export function auditDetailNever(name = '') {
 const key = String(name);
 return NEVER_NAME_SET.has(key.toLowerCase()) || words(key).some((word) => NEVER_WORD_SET.has(word));
}

// The names most screens use, in the words the Audit Trail shows. A name with no label is shown as its words
// (linesLeftOut: "Lines left out").
const LABELS = Object.freeze({
 reason: 'Reason', remark: 'Remark', sentTo: 'Sent to', channels: 'Sent by', askedBy: 'Asked by', otpFrom: 'OTP given by', correctionNo: 'Correction no.',
 directors: 'Directors', approvedBy: 'Approved by', requestedBy: 'Asked by', employee: 'Employee', employeeId: 'EMP. ID',
 name: 'Name', site: 'Site', sites: 'Sites', date: 'Date', dates: 'Dates', from: 'From', to: 'To', fromDate: 'From date',
 days: 'Days', people: 'People', lines: 'Lines', added: 'Added', changed: 'Changed', removed: 'Removed', updated: 'Updated',
 saved: 'Saved', count: 'Count', status: 'Status', level: 'Level', card: 'Card', employees: 'Employees', scheme: 'Scheme',
 kind: 'Kind', total: 'Total', id: 'ID', door: 'Door no.', book: 'Book', batchId: 'Batch ID', cardId: 'Card ID', cardNo: 'Card no.',
 bookNo: 'Card no.', linesLeftOut: 'Lines left out', hrUser: 'HR Pulse user', mark: 'Mark',
});

// One rule a screen: keep (the names kept, at every depth), never (names of this screen that are never kept, besides the
// words above), labels (words for its names) and actions (an action that keeps less than its screen).
const rule = (keep, {never = [], labels = {}, actions = {}} = {}) => Object.freeze({
 keep: Object.freeze([...keep]), never: Object.freeze([...never]), labels: Object.freeze({...labels}), actions: Object.freeze({...actions}),
});

// The counts a saved Site Sheet vs Trip Card check keeps (SAVED_COUNTS of shared/site-sheet-saved.mjs).
const SITE_SHEET_COUNTS = ['people', 'judged', 'notJudged', 'mismatches', 'open', 'card', 'noCard', 'away', 'uncounted', 'vtc', 'moreOt', 'lessOt', 'other',
 'corrections', 'cardsOk', 'cardsAttention', 'datesCompared', 'datesPending', 'cardsPassed', 'cardsRejected', 'otherPassed',
 'otherRejected', 'left', 'otherWaiting'];
// The fields of an equipment alias and of its OTP request that are kept (publicAlias and publicAliasOtp of
// shared/equipment-aliases.mjs). Their history and OTP rows are not.
const ALIAS_FIELDS = ['id', 'equipmentId', 'kind', 'writtenKey', 'writtenText', 'status', 'site', 'book', 'batchId', 'requestedBy',
 'createdAt', 'approvalRoute', 'emergencyReason', 'nitishOtpCount', 'approvedBy', 'approvedAt', 'suspendedReason', 'suspendedAt',
 'retiredAt', 'allSites', 'revokedBy', 'revokedAt', 'revokeRoute', 'revokeReason', 'equipmentDoor', 'equipmentName', 'equipmentSite',
 'aliasId', 'purpose', 'route', 'reason', 'requestedAt', 'expiresAt', 'sentTo', 'channels', 'attempts'];

export const AUDIT_DETAIL_RULES = Object.freeze({
 'A Form master': rule(['aFormNo', 'before', 'lines', 'added', 'changed', 'removed', 'linesLeftOut'],
  {labels: {aFormNo: 'A Form no.', before: 'A Form no. before', lines: 'Lines read'}}),
 'Attendance approval': rule(['approved', 'refused', 'date', 'level', 'status', 'error', 'reason', 'sentTo', 'channels', 'dates', 'count', 'sent', 'site', 'realDay'],
  {labels: {approved: 'Days approved', refused: 'Days refused', error: 'Why', count: 'Approver lines', sent: 'Messages sent', realDay: 'A real day'}}),
 'Attendance from HR Pulse': rule(['hrUser', 'mark', 'reason', 'otpFrom']),
 // The people of the equipment list mismatch can be typed as mobile numbers: only how many is kept (people).
 'Automation Centre': rule(['enabled', 'intervalHours', 'popup', 'telegram', 'whatsapp', 'people', 'batch', 'sent', 'verdict', 'channel', 'siteHeads', 'hods', 'rowsNotTaken', 'site', 'date', 'shift', 'reason'],
  {never: ['logins'], labels: {enabled: 'Switched on', intervalHours: 'Every (hours)', popup: 'Pop-up', telegram: 'Telegram', whatsapp: 'WhatsApp', sent: 'Sent', channel: 'Telegram channel'}}),
 // A saved card corrected from its paper (server/routes/vlb-card-correction.mjs): which book, why, the source checked,
 // and each field with the value before and after (readings, trip times, machine numbers, trips).
 'Card correction': rule(['book', 'site', 'date', 'reason', 'source', 'changes', 'field', 'before', 'after', 'correctionNo', 'sentTo', 'otpFrom']),
 'Caliber ID re-check': rule(['driver', 'name', 'site', 'date', 'formA', 'formANames', 'from', 'fromName', 'to', 'toName', 'correction', 'applied', 'refused', 'cards', 'bookNo'],
  {labels: {driver: 'Driver', formA: 'Form A no.', formANames: 'Names on Form A', fromName: 'From (name)', toName: 'To (name)', correction: 'Correction no.', applied: 'Applied', refused: 'Refused', cards: 'Cards'}}),
 'Employee master': rule(['reason', 'sent', 'from', 'to', 'fromDate', 'date', 'mode', 'siteChanged', 'sentTo', 'channels', 'card', 'batchId', 'cardId', 'door', 'cardNo', 'book',
  'approvedBy', 'requestedBy', 'alreadyThere', 'designation', 'site', 'kind', 'aFormConfirmed', 'aForm', 'own', 'boxNames', 'bookDate', 'added',
  'lines', 'updated', 'siteChanged', 'notListed', 'left', 'linesLeftOut', 'peopleLeftAsTheyAre', 'name', 'same', 'stopped', 'summary', 'people',
  'unchanged', 'removed', 'moved', 'held'],
  {labels: {sent: 'Sent', alreadyThere: 'Already at that site', aFormConfirmed: 'Confirmed against FORM A', aForm: 'A Form no. on the card', own: 'Own A Form no.',
   boxNames: 'The box names EMP. no.', bookDate: 'Card date', siteChanged: 'Site changed', notListed: 'Not on the list', left: 'Marked left', same: 'Both lists the same',
   stopped: 'Copy stopped', summary: 'Summary', moved: 'Moved', held: 'Held'}}),
 'Scanned card': rule(['aForm', 'own', 'boxNames', 'site', 'bookDate'],
  {labels: {aForm: 'A Form no. on the card', own: 'Own A Form no.', boxNames: 'The box names EMP. no.', bookDate: 'Card date'}}),
 'Equipment master': rule(['add', 'edit', 'delete', 'total', 'site', 'sentTo', 'channels', 'approvedBy', 'equipmentId', 'pulseWrite', 'mode', 'at',
  'count', 'reason', 'ids', 'login', 'name', 'caliberId', ...ALIAS_FIELDS],
  {never: ['history', 'otps'], labels: {add: 'Added', edit: 'Edited', delete: 'Deleted', total: 'Changes', equipmentId: 'Equipment ID', pulseWrite: 'Written to Pulse',
   mode: 'Mode', at: 'At', ids: 'IDs', login: 'Login', caliberId: 'Caliber ID', writtenText: 'Written as', writtenKey: 'Written key', allSites: 'All sites',
   nitishOtpCount: 'OTPs to Nitish'}}),
 'Daily mapping': rule(['roster', 'people', 'matched', 'reason', 'sentTo', 'channels', 'directors', 'status'],
  {labels: {roster: 'Roster', people: 'People', matched: 'Matched', status: 'Request'}}),
 'Final Attendance Roster': rule(['employee', 'from', 'to', 'reason', 'remark', 'sentTo', 'madeAbsent', 'waitingForOtp', 'askedBy', 'days', 'name', 'sites',
  'people', 'payableDays', 'otDays', 'cardOt', 'channels', 'directors', 'total', 'added', 'removed', 'pdfSentTo', 'reference'],
  {labels: {madeAbsent: 'Made Absent', waitingForOtp: 'Waiting for the OTP', name: 'Holiday', payableDays: 'Payable days', otDays: 'OT days',
   cardOt: 'OT days on the trip cards', total: 'People on the list', pdfSentTo: 'Result PDF sent to', reference: 'Request no.'}}),
 // The reason of a leave can name an illness: never kept. The reason a leave was removed, and of a rule change, is kept.
 'Machine Roster': rule(['to', 'from', 'reason', 'machines'], {labels: {to: 'Moved to', from: 'Moved from', machines: 'Machines'}}),
 'Leave Master': rule(['employee', 'days', 'reason', 'sentTo', 'channels', 'directors'], {actions: {'Add a leave': {never: ['reason']}}}),
 // What was printed or saved (shared/print-download-log.mjs): the file's name and what the screen said of it.
 'Prints and downloads': rule(['file', 'output'], {labels: {file: 'File', output: 'What'}}),
 'Production release': rule(['actor', 'recipient', 'requestedBy', 'computer', 'runUrl', 'prNumber', 'prTitle', 'changes', 'brief', 'by', 'status', 'told'],
  {never: ['ip'], labels: {actor: 'Started by', recipient: 'Sent to', computer: 'Computer', runUrl: 'Run', prNumber: 'Pull request no.', prTitle: 'Pull request',
   changes: 'What changed', brief: 'In short', by: 'Approved by', told: 'People told'}}),
 'Pulse Master Sync': rule(['note']),
 'Salary approval': rule(['employee', 'remark', 'heldAs', 'passing', 'onHold', 'to', 'reason', 'sentTo', 'channels', 'directors'],
  {never: ['toPay', 'passAmount', 'holdAmount'], labels: {heldAs: 'Held as', passing: 'Salaries passing', onHold: 'Salaries on hold', to: 'Sent back to'}}),
 // total is rupees here: never kept.
 'Salary bank file': rule(['kind', 'employees', 'downloads', 'saved', 'added', 'removed'],
  {never: ['total', 'expectedTotal'], labels: {kind: 'File', downloads: 'Downloads', saved: 'Finance lines saved'}}),
 'Salary processing': rule(['lines', 'changed', 'saved', 'removed', 'employee', 'date', 'remark', 'rows', 'problems', 'reason', 'from', 'to', 'employees', 'replaced',
  'deletedRows', 'currentEntries', 'preservedAdvances', 'scheme'],
  {never: ['otherIncome', 'otherDeduction', 'salaryAdvance', 'loanAdvance', 'amount', 'gross', 'toPay'],
   labels: {lines: 'Lines saved', replaced: 'Replaced', rows: 'Rows read', problems: 'Problems', deletedRows: 'Rows deleted', currentEntries: 'Entries now',
    preservedAdvances: 'Entries with an advance kept'}}),
 'Salary re-run': rule(['sites', 'reason', 'sentTo', 'channels', 'status']),
 'Shift Chart (All Machines)': rule(['again', 'machines', 'model']),
 'Site Sheet vs Trip Card': rule(['reason', 'checks', 'ranBy', 'otpFrom', 'sentTo', 'file', 'counts', ...SITE_SHEET_COUNTS, 'line', 'remark', 'request', 'undo', 'undone',
  'decidedBy', 'description', 'askedBy', 'lines', 'made', 'back', 'question', 'proposed', 'listRows', 'row', 'employeeId', 'present', 'absent', 'takenBack'],
  {labels: {checks: 'Checks', ranBy: 'Run by', file: 'File', counts: 'Counts', line: 'Line', request: 'Request no.', undo: 'Decision to undo', undone: 'Decision undone',
   decidedBy: 'Decided by', description: 'Description', made: 'Corrections made', back: 'Corrections taken back', question: 'Question', proposed: 'Proposed',
   listRows: 'Lines in the answer', row: 'Row of the sheet', present: 'Made Present', absent: 'Made Absent', takenBack: 'Taken back'}}),
 'Telegram': rule(['sent', 'logins', 'fileName', 'bytes', 'sentTo', 'notLinked', 'notSent'],
  {labels: {sent: 'Sent', logins: 'Logins', fileName: 'File', bytes: 'Size (bytes)', notLinked: 'Telegram not connected', notSent: 'Not sent'}}),
 'VTC from HR Pulse': rule(['hrUser']),
 // The changed fields of a transfer are in the Changes column already.
 'Vehicle transfers': rule(['sentTo', 'channels', 'source', 'destination', 'reason'], {never: ['changedFields']}),
});

const plain = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LONG_NUMBER = /\+?\d{10,}/g;
const cut = (text, limit) => (text.length > limit ? text.slice(0, limit - 1) + '…' : text);

// Whether `name` of a line of `module` (and `action`) is kept.
export function auditDetailKept(module = '', name = '', action = '') {
 const found = AUDIT_DETAIL_RULES[module];
 if (!found || name === AUDIT_DETAILS_CUT) return false;
 if (!found.keep.includes(name) || found.never.includes(name) || found.actions[action]?.never?.includes(name)) return false;
 return !auditDetailNever(name);
}

function cleanValue(value, kept, depth) {
 if (value === undefined || value === null) return undefined;
 if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value.toISOString();
 if (typeof value === 'boolean') return value;
 if (typeof value === 'number') return !Number.isFinite(value) ? undefined : Number.isInteger(value) && Math.abs(value) >= 1e9 ? HIDDEN : value;
 if (typeof value === 'bigint') return cleanValue(String(value), kept, depth);
 if (typeof value === 'string') {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text) return undefined;
  return cut(UUID.test(text) ? text : text.replace(LONG_NUMBER, HIDDEN), AUDIT_DETAIL_LIMITS.text);
 }
 if (typeof value !== 'object' || depth >= AUDIT_DETAIL_LIMITS.depth) return undefined;
 if (Array.isArray(value)) {
  const items = value.map((item) => cleanValue(item, kept, depth + 1)).filter((item) => item !== undefined);
  if (!items.length) return undefined;
  const more = items.length - AUDIT_DETAIL_LIMITS.items;
  return more > 0 ? [...items.slice(0, AUDIT_DETAIL_LIMITS.items), `… and ${more} more`] : items;
 }
 const out = {};
 for (const [name, item] of Object.entries(value)) {
  if (!kept(name)) continue;
  const clean = cleanValue(item, kept, depth + 1);
  if (clean !== undefined) out[name] = clean;
 }
 return Object.keys(out).length ? out : undefined;
}

// The details of one line as the Audit Trail stores them: only the kept names, cleaned and cut. {} when nothing is kept.
export function auditDetailsRecord(details, {module = '', action = ''} = {}) {
 if (!plain(details) || !AUDIT_DETAIL_RULES[module]) return {};
 const kept = (name) => auditDetailKept(module, name, action);
 const out = {}, left = [];
 for (const [name, value] of Object.entries(details)) {
  if (!kept(name)) continue;
  const clean = cleanValue(value, kept, 1);
  if (clean === undefined) continue;
  out[name] = clean;
  if (JSON.stringify(out).length > AUDIT_DETAIL_LIMITS.line) { delete out[name]; left.push(name); }
 }
 if (left.length) out[AUDIT_DETAILS_CUT] = left.slice(0, AUDIT_DETAIL_LIMITS.items);
 return out;
}

const spaced = (name) => {
 const text = String(name).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
 return text.charAt(0).toUpperCase() + text.slice(1);
};

// The stored details in words, as the Audit Trail screen and its exports show them:
// "A Form no. before: AF-1001 · Sent to: mohitchadda, manishchadda". '' when there are none.
export function auditDetailsText(details, module = '') {
 if (!plain(details)) return '';
 const labels = AUDIT_DETAIL_RULES[module]?.labels || {};
 const label = (name) => labels[name] || LABELS[name] || spaced(name);
 const show = (value) => {
  if (Array.isArray(value)) return value.map(show).join(value.some(plain) ? '; ' : ', ');
  if (plain(value)) return '(' + Object.entries(value).map(([name, item]) => `${label(name)}: ${show(item)}`).join(', ') + ')';
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return String(value ?? '');
 };
 return Object.entries(details).map(([name, value]) => name === AUDIT_DETAILS_CUT
  ? `Left out, the line was full: ${(Array.isArray(value) ? value : [value]).map(label).join(', ')}`
  : `${label(name)}: ${show(value)}`).join(' · ');
}

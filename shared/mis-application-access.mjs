import {managerRoleSelection} from './admin-access.mjs';
import {isMisAdministrator,MIS_ADMIN_PAGES} from './mis-admin-access.mjs';
import {normalizedMisSelection,MIS_PERMISSION_OPTIONS} from './mis-permissions.mjs';
// Attendance Management and Attendance Regularization pages (src/attendance-management.jsx) follow the Reports right.
export const ATTENDANCE_PAGE_NAMES=['Biometric integration','Mismatch attendance','Late come / early going','Miss punch'];
export const TRIP_EXCEPTION_RIGHTS=['Vehicle Log Book','Trip Card Bulk Scan','Reports'];
// The Trip Timing screen shows its "Ask for an exception time" link only to a login that may open the page: a site MIS login
// by its rights, a Pulse administrator (the routes are administrator routes) by role.
// The menu, the link and the page share this one rule; `view` is the screen the login is on ('desktop' or 'mobile').
export function canAskTripException(session,view){
 if(!session)return false;
 if(session.permissions?.separateMisCredentials)return misPageAllowed(session,'Trip Exception Time',view);
 return session.role==='super'&&['admin','super admin'].includes(String(session.permissions?.adminLevel||'').trim().toLowerCase());
}
export function misPageAllowed(session,page,view){
 if(!session?.permissions?.separateMisCredentials)return false;
 if(page==='Drill Log Book')return misPageAllowed(session,'Equipment Log Book',view);
 if(['Fleet Capacity','Equipment Deployment',...ATTENDANCE_PAGE_NAMES].includes(page))return misPageAllowed(session,'Reports',view);
 if(page==='Capacity master')return isMisAdministrator(session)&&misPageAllowed(session,'Equipment master',view);
 // A Form Master (src/a-form-master.jsx) is part of the employee lists and follows the Employee master right.
 if(page==='A Form Master')return misPageAllowed(session,'Employee master',view);
 // Caliber ID Re-check (src/caliber-recheck.jsx): the people who scan and enter the cards choose the right driver, and so
 // may whoever keeps Employee Master. The correction run itself is an administrator's action (server/routes/caliber-recheck.mjs).
 // Caliber Punch Re-check (owner, 24 Nov 2026): the same people as Caliber ID Re-check, whose routes it uses.
 if(page==='Caliber Punch Re-check')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Machine Category Re-check (owner, 24 Nov 2026): the same people, read only.
 if(page==='Machine Category Re-check')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Machine Roster (owner, 25 Nov 2026): the site-wise machine list, for the same people, read only.
 if(page==='Machine Roster')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Temporary transfers (owner, 18 Dec 2026): a machine lent to another site by dates. The same people open the page;
 // who may raise, approve or change one is decided by role and site in server/routes/temporary-transfers.mjs.
 if(page==='Temporary transfers')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Trip Exception Time (spec 2026-12-03, 5.7): the people who make or scan the cards, and whoever reads reports; the rights of its routes.
 if(page==='Trip Exception Time')return TRIP_EXCEPTION_RIGHTS.some(name=>misPageAllowed(session,name,view));
 // VTC Master and OD Master (owner, 28 Nov 2026): HR (whoever keeps Employee Master) and the card makers, as Caliber ID
 // Re-check, each for the sites of their login (server/routes/attendance-masters.mjs).
 if(page==='VTC Master'||page==='OD Master')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Final Attendance Roster (owner, 28 Nov 2026): the same people, each for the sites of their login (server/routes/final-roster.mjs).
 if(page==='Final Attendance Roster'||page==='Leave Master')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Daily Mapping (owner, 12 Dec 2026): the people of the Final Attendance Roster, each for the sites of their login.
 if(page==='Daily Mapping')return misPageAllowed(session,'Caliber ID Re-check',view);
 // Attendance approval (owner, 27 Nov 2026): every MIS login; the page lists only the sites and levels given to it.
 if(page==='Attendance approval')return true;
 // Salary Processing (owner, 28 Nov 2026): every MIS login may open it; the page lists only the sites whose Office HR, RHR or
 // Director the login is, or all for an MIS administrator (server/routes/salary.mjs).
 if(page==='Salary Processing'||page==='Other Income & Deductions')return true;
 // Payroll Dashboard (owner, 2 Dec 2026): every MIS login may open it; it lists only the sites whose salary the login
 // may see (server/routes/payroll-dashboard.mjs).
 if(page==='Payroll Dashboard')return true;
 // Salary Tracker (owner, 2 Dec 2026): every MIS login may open it; the read lists only the sites whose RHR or Director the
 // login is, or all for an MIS administrator, and nothing for anyone else (server/routes/salary-tracker.mjs).
 if(page==='Salary Tracker')return true;
 if(page==='Caliber ID Re-check')return ['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan','Employee master'].some(name=>misPageAllowed(session,name,view));
 if(page==='Batch reopening approvals')return session.role==='super'&&session.permissions.adminLevel==='Manager'&&managerRoleSelection(session.permissions.managerRoles?.length?session.permissions.managerRoles:session.permissions.managerRole).includes('Project Manager');
 if(['Tickets','Telegram Integration','Automation Centre'].includes(page))return true;
 if(MIS_ADMIN_PAGES.includes(page))return isMisAdministrator(session);
 if(page==='Create VLB Batch')return ['Vehicle Log Book','Equipment Log Book'].some(name=>misPageAllowed(session,name,view));
 if(['LMV Log Book','LMV Manual','LMV Scan'].includes(page))return misPageAllowed(session,page==='LMV Scan'?'Trip Card Bulk Scan':'Vehicle Log Book',view);
 page=page==='VLB Reports'?'Trip Card Bulk Scan':page==='ELB Reports'?'Job Card Bulk Scan':page==='Saved VLB'?'Vehicle Log Book':page==='Saved ELB'?'Equipment Log Book':page;
 if(page==='Scan Backup'||page==='Deletion'){const selection=view==='desktop'?normalizedMisSelection(session.permissions.misDesktopAccess):view==='mobile'?normalizedMisSelection(session.permissions.misMobileAccess):[...normalizedMisSelection(session.permissions.misDesktopAccess),...normalizedMisSelection(session.permissions.misMobileAccess)];return selection.includes(page)||['Vehicle Log Book','Equipment Log Book'].every(name=>selection.includes(name));}
 return (view==='desktop'?normalizedMisSelection(session.permissions.misDesktopAccess):view==='mobile'?normalizedMisSelection(session.permissions.misMobileAccess):[...normalizedMisSelection(session.permissions.misDesktopAccess),...normalizedMisSelection(session.permissions.misMobileAccess)]).includes(page);
}
export function misRequestAllowed(session,req){
 if(!session?.permissions?.separateMisCredentials)return true;
 const route=req.path||'',read=['GET','HEAD'].includes(req.method);
 if(route==='/api/security/account')return read;
 if(['/api/security/session/migrate','/api/security/mfa/enroll','/api/security/mfa/confirm','/api/security/mfa/verify'].includes(route))return req.method==='POST';
 const allowed=page=>misPageAllowed(session,page);
 if(route==='/api/capacity-master/fleet')return allowed('Capacity master')&&(read||req.method==='PUT');
 if(route==='/api/reports/fleet-population')return read&&allowed('Reports');
 // Report links (owner, 7 Dec 2026: "SIGN-IN"): the file of a report Pulse-II sent as a link is asked for at this one
 // address, by a read, and every signed-in MIS login may ask. Who gets which file is decided by the handler
 // (mayOpenReportLink in shared/report-link.mjs: an MIS administrator every file, a login with the Reports page the fleet
 // and ticket reports, nobody else any). It is not decided here, because a request this list refuses is written in the
 // Audit Trail without the login's name, and "every refused try is written" means who tried and which file.
 // Nothing else under this address is open, to anybody. The address counts only as it is written, in small letters
 // (the code alone may hold capitals): the server would match /API/reports/…, and the Audit Trail would not see it.
 if(/^\/api\/reports\/links\/[A-Za-z0-9-]{6,36}\/download$/.test(route))return read;
 if(/^\/api\/reports\/links/i.test(route))return false;
 // The Director report bundle stores report files of every site and answers with their links: only an MIS administrator
 // starts it. Until 7 Dec 2026 the rule for every address beginning /api/report let any login with the Reports page send it.
 if(route.startsWith('/api/reports/director/send'))return req.method==='POST'&&isMisAdministrator(session);
 if(route==='/api/capacity-master')return allowed('Capacity master')&&(read||req.method==='POST');
 if(route==='/api/mis-ticket-sites')return read;
 if(route==='/api/mis-admin/backup')return isMisAdministrator(session)&&req.method==='POST';
 if(route==='/api/mis-admin/status')return isMisAdministrator(session)&&read;
 // Tab Usage (owner, 6 Dec 2026): every login reports the tab it opened; only an MIS administrator reads the report.
 if(route==='/api/tab-usage')return req.method==='POST'||(read&&isMisAdministrator(session));
 // Prints and downloads in the Audit Trail (owner, 7 Dec 2026): every login reports what it printed or saved; nothing is read here.
 if(route==='/api/print-download-log')return req.method==='POST';
 // Send a PDF on the MIS bot (5 Dec 2026): the route itself lets only Mohit Chadda or Manish Chadda in.
 if(route==='/api/telegram-pdf/people')return read;
 if(route==='/api/telegram-pdf/send')return req.method==='POST';
 if(route==='/api/mis-telegram/me'||route==='/api/mis-telegram/link')return read&&route.endsWith('/me')||req.method==='POST'&&route.endsWith('/link');
 if(route.startsWith('/api/mis-telegram/'))return isMisAdministrator(session)&&((read&&route==='/api/mis-telegram/settings')||(req.method==='PUT'&&route==='/api/mis-telegram/settings')||(req.method==='POST'&&route==='/api/mis-telegram/test')
  // 16 Nov 2026: "Send sample release approval" and the list of who has connected Telegram were refused to the owner's MIS login.
  ||(req.method==='POST'&&route==='/api/mis-telegram/test-release-approval')||(read&&route==='/api/mis-telegram/links'));
 if(route==='/api/automation-centre/my-channels')return read;
 if(route==='/api/automation-centre')return read&&isMisAdministrator(session);
 if(route==='/api/automation-centre/equipment-mismatch'||route==='/api/automation-centre/switch')return req.method==='PUT'&&isMisAdministrator(session);
 if(route==='/api/automation-centre/health-report/people')return (read||req.method==='PUT')&&isMisAdministrator(session);
 // VLB batch alerts on the Telegram Integration page (16 Nov 2026: "This MIS menu is not assigned to your login" for the owner's MIS login).
 if(route==='/api/vlb-batch-alerts/settings')return (read||req.method==='PUT')&&isMisAdministrator(session);
 if(route==='/api/vlb-batch-alerts/state')return read&&isMisAdministrator(session);
 if(route==='/api/vlb-batch-alerts/run')return req.method==='POST'&&isMisAdministrator(session);
 // "Send sample to Telegram" on A24 and A25.
 if(route==='/api/automation-centre/scan-batch-report/sample'||route==='/api/automation-centre/health-report/sample'||route==='/api/automation-centre/exchange-filing/sample')return req.method==='POST'&&isMisAdministrator(session);
 // "Create Telegram channel" on an automation line (16 Nov 2026: the owner's MIS login got
 // "This MIS menu is not assigned to your login" because PR 387 left these routes off the list).
 // A37 Shift wise report summary (27 Dec 2026): the people list, the site channels and the sample.
 if(route==='/api/automation-centre/shift-report')return read&&isMisAdministrator(session);
 if(route==='/api/automation-centre/shift-report/marks')return read&&isMisAdministrator(session);
 if(route==='/api/automation-centre/shift-report/marks/cancel')return req.method==='POST'&&isMisAdministrator(session);
 if(route==='/api/automation-centre/shift-report/people')return req.method==='PUT'&&isMisAdministrator(session);
 if(['/api/automation-centre/shift-report/channel/code','/api/automation-centre/shift-report/channel/unlink','/api/automation-centre/shift-report/sample'].includes(route))return req.method==='POST'&&isMisAdministrator(session);
 if(route==='/api/automation-centre/channel')return (read||req.method==='DELETE')&&isMisAdministrator(session);
 if(route==='/api/automation-centre/channel/code'||route==='/api/automation-centre/channel/test')return req.method==='POST'&&isMisAdministrator(session);
 if(route==='/api/print-helper/certificate')return read;
 if(route==='/api/print-helper/sign')return req.method==='POST';
 if(['/api/print-helper/setup','/api/print-helper/setup/override.crt'].includes(route))return isMisAdministrator(session)&&(read||req.method==='POST'&&route==='/api/print-helper/setup');
 if(route==='/api/user-sessions'||route==='/api/user-login-history'||route==='/api/audit-events'||route==='/api/log-retention'||route==='/api/storage-overview'||route==='/api/diagnostics'||route==='/api/diagnostics/performance'||route==='/api/diagnostics/speed-test'||route==='/api/speed-report')return read&&isMisAdministrator(session);
 // User Sessions › Force close (owner, 6 Dec 2026: "Yes, add it"): an MIS administrator may force close one session, named
 // by its id. Remote assistance and clearing the login history stay refused for every MIS login.
 if(/^\/api\/user-sessions\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(route))return req.method==='DELETE'&&isMisAdministrator(session);
 // User Sessions › Message and Announce to all users (owner, 7 Dec 2026: "MIS administrators"): an MIS administrator may
 // send a direct message to one session, send an announcement and withdraw one. The handlers ask the rule again
 // (canMessageUsers). Reading and closing them is for every MIS login (further down).
 if(/^\/api\/user-sessions\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/messages$/.test(route))return req.method==='POST'&&isMisAdministrator(session);
 // The administrators' own list (the last 20 with who sent them, the withdrawn ones too) is read by the Announce window
 // only; it stood open to every MIS login while nothing could be sent.
 if(route==='/api/announcements')return isMisAdministrator(session)&&(read||req.method==='POST');
 if(/^\/api\/announcements\/\d{1,18}\/withdraw$/.test(route))return req.method==='PATCH'&&isMisAdministrator(session);
 if(route==='/api/backups'||/^\/api\/backups\/[a-f0-9-]{36}\/download$/.test(route))return read&&isMisAdministrator(session);
 // ELB BD hours repair after the Pulse machine match fix (PR 414): dry run (GET) and apply (POST), MIS administrators only.
 // 17 Nov 2026: the owner's MIS login got "This MIS menu is not assigned to your login" because PR 414 left it off this list.
 if(route==='/api/admin/elb-pulse-repair')return (read||req.method==='POST')&&isMisAdministrator(session);
 // 18 Nov 2026: the list of sites with Pulse-filled cards, read only, same administrators.
 if(route==='/api/admin/elb-pulse-repair/sites')return read&&isMisAdministrator(session);
 // Attendance approval (owner, 27 Nov 2026): every login may ask; the route itself lets an approver act only at the level
 // and sites given to that login, and only an administrator changes the approver list.
 if(route==='/api/attendance-approval'||route==='/api/attendance-approval/day'||route==='/api/attendance-approval/mine')return read;
 if(route==='/api/attendance-approval/approvers')return read||req.method==='PUT';
 if(route==='/api/attendance-approval/act'||route==='/api/attendance-approval/no-work')return req.method==='POST';
 // RHR unlock with OTP: the route checks that the site is the login's.
 if(route==='/api/attendance-approval/lock')return read;
 // Send sample to my Telegram: only to the login's own chat.
 if(route==='/api/attendance-approval/sample')return req.method==='POST';
 if(route==='/api/attendance-approval/unlock'||route==='/api/attendance-approval/unlock/verify')return req.method==='POST';
 // Salary processing: the routes themselves check that the login is the site's Office HR, RHR, Director or an MIS administrator.
 if(['/api/salary','/api/salary/calculate','/api/salary/readiness','/api/salary/run','/api/salary/statutory'].includes(route))return read;
 if(route==='/api/salary/master'||route==='/api/salary/master/bank'||route==='/api/salary/adjustments')return read||req.method==='POST';
 if(['/api/salary/other-adjustments','/api/salary/other-adjustments/bulk','/api/salary/other-adjustments/delete','/api/salary/other-adjustments/delete-site'].includes(route))return req.method==='POST';
 if(route==='/api/salary/save')return req.method==='POST';
 // 30 Nov 2026: the owner's MIS login got "This MIS menu is not assigned to your login" on the Designation Salary Rule
 // because PRs 645, 647 and 648 left these routes off the list. The routes check the role themselves (rule: MIS administrator).
 if(route==='/api/salary/rules'||route==='/api/salary/arrears')return read||req.method==='POST';
 if(route==='/api/salary/delete')return req.method==='POST';
 // Salary approval: the routes check that the login is the site's RHR or Director, and whose turn it is.
 if(route==='/api/salary/review')return read;
 if(['/api/salary/review/hold','/api/salary/review/unhold','/api/salary/review/pass','/api/salary/review/approve','/api/salary/review/return','/api/salary/review/otp','/api/salary/review/otp/verify','/api/salary/review/otp/cancel'].includes(route))return req.method==='POST';
 // Re-run salary for the month (owner, 5 Dec 2026): the routes check the login's salary sites; the OTP goes to Mohit / Manish Chadda only.
 if(route==='/api/salary/rerun')return read;
 if(['/api/salary/rerun/preview','/api/salary/rerun/otp','/api/salary/rerun/otp/verify'].includes(route))return req.method==='POST';
 // Hold salary ledger and Finance bank files (payroll steps 11 to 13): the routes check that the login is the site's RHR, Director or
 // Finance; the Finance logins are named by an MIS administrator, which the route checks too.
 if(route==='/api/salary/ledger'||route==='/api/salary/bank')return read;
 if(route==='/api/salary/bank/export'||route==='/api/salary/bank/download')return req.method==='POST';
 if(route==='/api/salary/finance')return read||req.method==='PUT';
 // Payroll Dashboard: reads only (Sr 1 with its steps, Sr 3 · Exceptions); the routes give each login only the sites whose salary it may see.
 if(['/api/payroll-dashboard/status','/api/payroll-dashboard/site','/api/payroll-dashboard/day','/api/payroll-dashboard/day-people','/api/payroll-dashboard/cards','/api/payroll-dashboard/exceptions','/api/payroll-dashboard/exceptions/site','/api/payroll-dashboard/roster-people','/api/payroll-dashboard/person','/api/payroll-dashboard/sheet','/api/payroll-dashboard/ot-difference','/api/payroll-dashboard/ot-difference/sites'].includes(route))return read;
 // Salary Tracker: two reads; the route checks that the login is an MIS administrator, or the site's RHR or Director.
 if(route==='/api/salary/tracker'||route==='/api/salary/tracker/site')return read;
 // Only session maintenance and menu discovery are unconditional. New routes fail closed.
 if(['/api/logout','/api/session-heartbeat','/api/session-messages','/api/preferred-language','/api/navigation-settings','/api/request-shifts','/api/announcements','/api/notifications'].includes(route))return read||['/api/logout','/api/session-heartbeat','/api/preferred-language'].includes(route);
 // Announcements and an administrator's direct message reach MIS logins (owner, 7 Dec 2026: "Yes, fix it"). The screen
 // reads the announcements still to be closed at /api/announcements/pending, beside /api/session-messages, and closes each
 // with a PATCH. Only /api/announcements itself stood on this list, so every MIS login was refused that read every 15
 // seconds and the screen then showed neither an announcement nor a direct message. The routes give a login only its own:
 // announcements it has not closed, and the messages of its own session.
 if(route==='/api/announcements/pending')return read;
 if(/^\/api\/announcements\/\d{1,18}\/image$/.test(route))return read;
 if(/^\/api\/announcements\/\d{1,18}\/acknowledge$/.test(route)||/^\/api\/session-messages\/\d{1,18}\/dismiss$/.test(route))return req.method==='PATCH';
 if(route==='/api/session-location')return read||req.method==='POST';
 if(route==='/api/masters')return read;
 // Report controls use the same menu grant as their source tables. The server
 // still validates export payloads and scopes saved views to the signed-in user.
 if(route==='/api/exports/pdf')return req.method==='POST'&&['Reports','Trip Card Bulk Scan','Job Card Bulk Scan','Vehicle Log Book','Equipment Log Book','Dashboard'].some(allowed);
 if(route==='/api/saved-reports')return (read||req.method==='POST')&&['Reports','Trip Card Bulk Scan','Job Card Bulk Scan','Vehicle Log Book','Equipment Log Book','Dashboard'].some(allowed);
 if(/^\/api\/saved-reports\/[^/]+$/.test(route))return req.method==='DELETE'&&['Reports','Trip Card Bulk Scan','Job Card Bulk Scan','Vehicle Log Book','Equipment Log Book','Dashboard'].some(allowed);
 // Equipment aliases (written card label -> Pulse record) are learned in scan review and manual
 // book entry and listed under Equipment master. Changing the approver and direct revoke stay
 // administrator actions; the route itself also requires an administrator for those.
 if(route==='/api/equipment-aliases'||route.startsWith('/api/equipment-aliases/')){
  const menu=['Trip Card Bulk Scan','Job Card Bulk Scan','Vehicle Log Book','Equipment Log Book','Equipment master'].some(allowed);
  if(route==='/api/equipment-aliases/settings')return menu&&(read||req.method==='PUT'&&isMisAdministrator(session));
  if(route==='/api/equipment-aliases')return menu&&(read||req.method==='POST');
  if(route==='/api/equipment-aliases/number-mismatch')return menu&&read&&isMisAdministrator(session);
  if(route==='/api/equipment-aliases/number-mismatch/revoke')return menu&&req.method==='POST'&&isMisAdministrator(session);
  if(/^\/api\/equipment-aliases\/[0-9a-f-]{36}\/otp(?:\/[0-9a-f-]{36}\/verify)?$/i.test(route))return menu&&req.method==='POST';
  if(/^\/api\/equipment-aliases\/[0-9a-f-]{36}$/i.test(route))return menu&&req.method==='DELETE'&&isMisAdministrator(session);
  return false;
 }
 if(route.startsWith('/api/masters/'))return allowed(decodeURIComponent(req.params?.master||route.split('/')[3]||''));
 if(/^\/api\/equipment-master\/changes(?:\/[^/]+\/verify)?\/?$/i.test(route))return req.method==='POST'&&allowed('Equipment master');
 if(route==='/api/employee-master/location')return req.method==='GET';
 if(/^\/api\/employee-master\/location\/\d{1,18}$/.test(route))return req.method==='PUT';
 if(route.startsWith('/api/employee-master')||route.startsWith('/api/erp-employees'))return allowed('Employee master');
 // The re-check of saved cards against Employee Master. Reading and choosing the right driver follow the page above;
 // the run of the choices that still wait is for MIS administrators only. Listed route by route: anything else under
 // it fails closed.
 if(route==='/api/caliber-recheck'||route.startsWith('/api/caliber-recheck/')){
  if(!allowed('Caliber ID Re-check'))return false;
  if(route==='/api/caliber-recheck'||route==='/api/caliber-recheck/record'||route==='/api/caliber-recheck/confirmed'||route==='/api/caliber-recheck/punches'||route==='/api/caliber-recheck/cards'||route==='/api/caliber-recheck/machines')return read;
  // Machine Roster (owner, 25 Nov 2026) reads the Equipment master only.
  if(route==='/api/caliber-recheck/roster')return read;
  // Category transfer (owner, 7 Dec 2026): the register, the OTP request and the OTP check. Kept in the MIS only.
  if(route==='/api/caliber-recheck/category-transfers')return read;
  if(route==='/api/caliber-recheck/category-transfers/otp'||route==='/api/caliber-recheck/category-transfers/verify')return req.method==='POST';
  // Choosing the right driver (Submit corrects the card at once, owner 23 Nov 2026), "This card is right" (confirm)
  // and the Undo of a correction: the same people, the same sites.
  if(route==='/api/caliber-recheck/pick'||route==='/api/caliber-recheck/confirm'||route==='/api/caliber-recheck/shift')return req.method==='POST';
  if(/^\/api\/caliber-recheck\/(?:pick|confirm|correction)\/\d{1,18}$/.test(route))return req.method==='DELETE';
  if(route==='/api/caliber-recheck/apply')return req.method==='POST'&&isMisAdministrator(session);
  return false;
 }
 // VTC Master and OD Master: read, save, change and remove, for the people of the pages above (the route checks the site).
 if(route==='/api/attendance-masters'||route==='/api/attendance-masters/people'||/^\/api\/attendance-masters\/\d{1,18}$/.test(route)){
  if(!allowed('VTC Master'))return false;
  if(route==='/api/attendance-masters')return read||req.method==='POST';
  if(route==='/api/attendance-masters/people')return read;
  return req.method==='PUT'||req.method==='DELETE';
 }
 // Final Attendance Roster: the roster, single-punch decisions, staff OT days, holidays, final marks, the lock and the Director's
 // unlock OTP, for the people of the pages above (the route checks the site; a wide holiday needs an MIS administrator there).
 // Daily Mapping (server/routes/daily-mapping.mjs): the two reads, and the lock, reject, undo, OTP and cancel requests.
 if(route==='/api/daily-mapping'||route==='/api/daily-mapping/day')return read&&allowed('Daily Mapping');
 if(['/api/daily-mapping/lock','/api/daily-mapping/reject','/api/daily-mapping/undo','/api/daily-mapping/verify','/api/daily-mapping/cancel'].includes(route))return req.method==='POST'&&allowed('Daily Mapping');
 if(route==='/api/final-roster'||route.startsWith('/api/final-roster/')){
  if(!allowed('Final Attendance Roster'))return false;
  if(['/api/final-roster','/api/final-roster/site','/api/final-roster/sanctions','/api/final-roster/corrections','/api/final-roster/salary'].includes(route))return read;
  if(route==='/api/final-roster/holidays')return read||req.method==='POST';
  if(/^\/api\/final-roster\/holidays\/\d{1,18}$/.test(route))return req.method==='DELETE';
  if(route==='/api/final-roster/pay-lists')return read||req.method==='POST';
  if(route==='/api/final-roster/pay-lists/remove'||route==='/api/final-roster/pay-lists/verify'||route==='/api/final-roster/pay-lists/resend')return req.method==='POST';
  if(route==='/api/final-roster/pay-lists/pdf')return read;
  if(route==='/api/final-roster/pay-lists/result')return req.method==='POST';
  if(route==='/api/final-roster/staff-ot')return req.method==='PUT';
  if(route==='/api/final-roster/ot-edit')return req.method==='POST';
  if(['/api/final-roster/sanction','/api/final-roster/final','/api/final-roster/lock','/api/final-roster/unlock','/api/final-roster/unlock/verify','/api/final-roster/correction','/api/final-roster/correction/many','/api/final-roster/correction/verify','/api/final-roster/correction/resend','/api/final-roster/correction/cancel','/api/final-roster/correction/pay','/api/final-roster/holidays/verify','/api/final-roster/holidays/resend'].includes(route))return req.method==='POST';
  return false;
 }
 // Leave Master: the leaves of other staff, for the same people; the rule and a site's work type change only with a Director's OTP.
 if(route==='/api/leave-master'||route.startsWith('/api/leave-master/')){
  if(!allowed('Leave Master'))return false;
  if(route==='/api/leave-master')return read||req.method==='POST';
  if(route==='/api/leave-master/people')return read;
  if(route==='/api/leave-master/change'||route==='/api/leave-master/change/verify')return req.method==='POST';
  return /^\/api\/leave-master\/\d{1,18}$/.test(route)&&req.method==='DELETE';
 }
 if(route==='/api/erp-masters/status')return read&&['Work Order master','Financial Year master','Company master','Pulse Master Sync'].some(allowed);
 if(route==='/api/erp-masters/sync')return allowed('Pulse Master Sync');
 if(route.startsWith('/api/erp-masters/attachments'))return allowed('Work Order master');
 if(route.startsWith('/api/erp-masters/'))return allowed(decodeURIComponent(route.split('/')[3]||''));
 if(/^\/api\/(?:pulse-master-sync|master-sync)(?:\/|$)/.test(route))return allowed('Pulse Master Sync');
 if(route==='/api/pulse-trip-verification'&&read||/^\/api\/pulse-trip-verification\/\d+\/retry$/.test(route)&&req.method==='POST')return ['Pulse Master Sync','Vehicle Log Book','Trip Card Bulk Scan'].some(allowed);
 if(route.startsWith('/api/log-book-deletions'))return allowed('Deletion');
 if(route.startsWith('/api/scan-backups'))return allowed('Scan Backup');
 // employee-refresh is the Refresh button of the same Fetch box as the lookup (an ID not found: HR Pulse is asked), so the same menus.
 if(route.startsWith('/api/log-books/options')||route==='/api/log-books/hours'||route==='/api/log-books/employee-lookup'||route==='/api/log-books/employee-refresh')return ['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 // Previous readings of the card's machine, and the reasons for a difference from them (shared/previous-readings.mjs,
 // shared/meter-gap.mjs): read from the entry screens and the Meter Continuity Report. 7 Dec 2026: the previous
 // readings address was left off this list when it was released, so every site login got 403 on that panel.
 if(route==='/api/log-book-previous-readings'||route==='/api/log-book-meter-gap-reasons'){
  if(route==='/api/log-book-meter-gap-reasons'&&req.method==='PUT')return isMisAdministrator(session);
  return read&&['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan','Reports'].some(allowed);
 }
 // Fetch from Pulse-II with OTP on a card (server/routes/employee-site-move.mjs): asked and confirmed from the same
 // Fetch box as the lookup above, so the same menus. 23 Nov 2026: PR 486 left these two off this list, so a site
 // MIS login pressing the button got "This MIS menu is not assigned to your login".
 if(route==='/api/log-books/employee-site-move'||route==='/api/log-books/employee-day-work'||/^\/api\/log-books\/employee-(site-move|day-work)\/[0-9a-f-]{36}\/verify$/i.test(route))return req.method==='POST'&&['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 // Meter fault approval (owner, 1 Dec 2026, R2): asked and verified from the VLB entry and scan review screens.
 // One-card correction in a closed batch (owner, 1 Dec 2026, R7): MIS only, checked again on the server.
 // Request correction from the card status screen (8 Dec 2026): the same correction for VLB, LMV, ELB and DLB cards,
 // opened from the scan review; /cards reads the saved cards a review may correct.
 if(route==='/api/log-books/card-corrections'||route==='/api/log-books/card-corrections/otp')return req.method==='POST'&&['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 if(route==='/api/log-books/card-corrections/cards')return read&&['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 if(route==='/api/log-books/meter-fault/approvers')return read&&['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 if(route==='/api/log-books/meter-fault'||/^\/api\/log-books\/meter-fault\/[0-9a-f-]{36}\/verify$/i.test(route))return req.method==='POST'&&['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 // Trip Timing exception time (spec 2026-12-03): asked, read and verified from the Trip Timing report page.
 if(route==='/api/log-books/trip-exceptions/site'||route==='/api/log-books/trip-exceptions/sites')return read&&TRIP_EXCEPTION_RIGHTS.some(allowed);
 if(route==='/api/log-books/trip-exceptions'||/^\/api\/log-books\/trip-exceptions\/[0-9a-f-]{36}\/verify$/i.test(route))return req.method==='POST'&&TRIP_EXCEPTION_RIGHTS.some(allowed);
 if(route.startsWith('/api/log-books/vehicle'))return allowed('Vehicle Log Book');
 if(/^\/api\/log-books\/lmv(?:\/|$)/.test(route))return allowed('Vehicle Log Book');
 // VTC Training (shared/vtc-training.mjs) is saved beside Present — 0 trips, by the same people.
 // /api/shift-attendance/delete: one Present — 0 trips entry, deleted by the people who may save it (19 Dec 2026).
 if(route==='/api/shift-attendance'||route==='/api/training-attendance'||route==='/api/shift-attendance/delete'){
  const kind=read?req.query?.kind:req.body?.kind;
  return (route==='/api/shift-attendance'&&read||req.method==='POST')&&(kind==='vehicle'?allowed('Vehicle Log Book'):kind==='equipment'&&allowed('Equipment Log Book'));
 }
 if(/^\/api\/vlb-batch-deletions(?:\/|$)/.test(route))return allowed('Vehicle Log Book');
 if(/^\/api\/vlb-batches(?:\/|$)/.test(route)){
  if(allowed('Batch reopening approvals')&&(read&&route==='/api/vlb-batches/approvals'||req.method==='POST'&&/^\/api\/vlb-batches\/[0-9a-f-]{36}\/reopen-decision$/i.test(route)))return true;
  if(read)return allowed('Vehicle Log Book')||allowed('Equipment Log Book');
  if(/^\/api\/vlb-batches\/[0-9a-f-]{36}\/(?:fleet(?:\/|$)|close(?:-preview)?$)/i.test(route))return allowed('Equipment Log Book')||allowed('Vehicle Log Book');
  return allowed('Vehicle Log Book');
 }
 if(/^\/api\/vehicle-transfers\/express(?:\/|$)/.test(route))return allowed('Vehicle Log Book')||allowed('Equipment Log Book');
 if(/^\/api\/temporary-transfers(?:\/|$)/.test(route))return allowed('Temporary transfers');
 if(route.startsWith('/api/log-books/equipment')||route.startsWith('/api/drill-log-books'))return allowed('Equipment Log Book');
 if(route.startsWith('/api/scan')||route.startsWith('/api/bulk-card')){const kind=req.misResourceKind||req.params?.kind||req.query?.kind||req.body?.kind;return kind==='vehicle'?allowed('Trip Card Bulk Scan'):kind==='equipment'?allowed('Job Card Bulk Scan'):allowed('Trip Card Bulk Scan')||allowed('Job Card Bulk Scan');}
 if(route==='/api/tickets/resolve')return req.method==='PATCH'&&isMisAdministrator(session);
 if(route.startsWith('/api/tickets'))return allowed('Tickets');
 if(route==='/api/hr-workspace/session')return req.method==='POST';
 if(route.startsWith('/api/dashboard'))return allowed('Dashboard');
 if(route.startsWith('/api/reports/fleet-reconciliation'))return ['Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 if(route.startsWith('/api/report'))return allowed('Reports');
 if(route==='/api/requests'&&read)return req.query?.scope==='reports'?allowed('Reports'):allowed('Dashboard');
 if(route==='/api/fleet-equipment')return read&&['Dashboard','Vehicle Log Book','Equipment Log Book','Trip Card Bulk Scan','Job Card Bulk Scan'].some(allowed);
 return false;
}

export async function authorizeMisRequest(session,req,pool){
 if(session?.permissions?.separateMisCredentials){
  req.misAllowedScanKinds=[...(misPageAllowed(session,'Trip Card Bulk Scan')?['vehicle']:[]),...(misPageAllowed(session,'Job Card Bulk Scan')?['equipment']:[])];
  const match=/^\/api\/(scan-batches|scan-cards)\/([0-9a-f-]{36})(?:\/|$)/i.exec(req.path||'');
  if(match){
   const sql=match[1]==='scan-batches'?'SELECT kind FROM mis_scan_batches WHERE id=$1':'SELECT b.kind FROM mis_scan_cards c JOIN mis_scan_batches b ON b.id=c.batch_id WHERE c.id=$1';
   const {rows}=await pool.query(sql,[match[2]]);if(!rows[0])return false;req.misResourceKind=rows[0].kind;
  }
 }
 return misRequestAllowed(session,req);
}


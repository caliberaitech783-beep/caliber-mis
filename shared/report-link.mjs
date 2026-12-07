// Report links (owner, 7 Dec 2026: "SIGN-IN"). A report Pulse-II sends as a link (the Audit Trail export, the timed ticket
// and fleet reports, the Director report bundle) opens only after a Pulse-II sign-in. Until that day the link was the only
// key: whoever held it got the file, and nothing recorded the opening.
//
// The address in the message (/r/<code>, /reports/published/<id>) hands out nothing. It opens the app at /?report=<code>,
// the app asks for the sign-in as for every page, and only then asks the server for the file at the address below.
// This file holds the rule of who may open which file; server.mjs holds the two routes and src/report-link.jsx the screen.
import {accessAllows} from './admin-access.mjs';
import {generalUserCanAccessMenu} from './mobile-access.mjs';
import {isMisAdministrator} from './mis-admin-access.mjs';
import {misPageAllowed} from './mis-application-access.mjs';

// The code of a link: the short code a publisher gave the file (10 or 16 letters and digits) or the file's own id.
export const REPORT_LINK_ID=/^[a-z0-9-]{6,36}$/i;
export const reportLinkId=value=>{const id=String(value??'').trim();return REPORT_LINK_ID.test(id)?id:'';};
// The page of the app a link opens, and the address the signed-in page asks the file from.
export const REPORT_LINK_PARAM='report';
export const reportLinkPage=id=>'/?'+REPORT_LINK_PARAM+'='+encodeURIComponent(id);
export const reportLinkDownload=id=>'/api/reports/links/'+encodeURIComponent(id)+'/download';

// What a stored report file is, told by the name its publisher gave it (server.mjs: publishAuditWorkbook,
// publishCrmReportFiles, publishDirectorReportFiles, publishDirectorReportArchive):
//   'audit'  the Audit Trail export's two workbooks, the Audit Trail and User Activity;
//   'report' a ticket report, a fleet report of a site, a report of the Director bundle or its ZIP;
//   'other'  a name none of them gives. It is treated as the strictest kind, never as the widest.
// `auditExport` is true when the file's code stands on an Audit Trail export run, whatever the file is called.
export function reportLinkKind(filename,{auditExport=false}={}){
  const name=String(filename||'').trim();
  if(auditExport||/^Caliber[ -]Pulse-(?:Audit-Trail|User-Activity)-/i.test(name))return 'audit';
  if(/^Caliber-Pulse-(?:CRM|Fleet)-[^/\\]+\.(?:pdf|xlsx)$/i.test(name))return 'report';
  if(/^director-[^/\\]+\.(?:pdf|xlsx)$/i.test(name))return 'report';
  if(/^caliber-pulse-director-reports-[^/\\]+\.zip$/i.test(name))return 'report';
  return 'other';
}

// Who has the Reports menu. An MIS login (every login Pulse-II's own sign-in page starts) by its pages. A login of the
// older Pulse screen by its tab list, a General User by its menus; any other login of that screen has no Reports menu here.
export function hasReportsMenu(session){
  const permissions=session?.permissions||{};
  if(permissions.separateMisCredentials)return misPageAllowed(session,'Reports');
  if(session?.role==='super')return accessAllows(permissions.tabAccess,'Reports')||accessAllows(permissions.mobileTabAccess,'Reports');
  return session?.assignedRole==='General User'&&generalUserCanAccessMenu(session,'Reports');
}

// The rule (owner, 7 Dec 2026): "Audit Trail and User Activity files open only for MIS administrators; fleet and ticket
// reports for a login with the Reports menu." An MIS administrator opens every stored report file. A file of a kind
// nobody named opens for MIS administrators only.
export function mayOpenReportLink(session,kind){
  if(!session)return false;
  if(isMisAdministrator(session))return true;
  return kind==='report'&&hasReportsMenu(session);
}

// What the person is told. The screen shows these words as they are.
export const REPORT_LINK_WORDS={
  unknown:'This report link is not known. Ask for the report to be sent again.',
  expired:'This report link has expired. Ask for the report to be sent again.',
  administrators:'This report opens only for an MIS administrator.',
  reports:'This report opens only for a login that has the Reports menu.',
};
export const reportLinkRefusal=kind=>kind==='report'?REPORT_LINK_WORDS.reports:REPORT_LINK_WORDS.administrators;

// The file name as it may stand in a response heading: the publishers' names are plain already; anything else is made so.
export const reportLinkFileName=value=>String(value||'report').replace(/[^\x20-\x7e]+/g,'-').replace(/["\\/]+/g,'').trim().slice(0,180)||'report';


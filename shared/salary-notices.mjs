// Telegram notice at each stage of a salary sheet (owner, 30 Nov 2026, payroll fix "Telegram notice at each approval
// stage"; until then a sheet waiting for someone showed only on the page). One short summary per person and site, to the
// person whose turn it is:
//   Office HR saves          → RHR (Level 3) reviews
//   RHR passes               → Directors (Level 4) approve
//   Director approves        → Finance exports the bank file
//   sent back                → Office HR (Level 2) or RHR, whoever it went back to
//   held salary released     → Finance (release file)
//   approved sheet reopened  → Directors approve again
// Nobody above that person is copied, and the person who did it is not told (owner, 29 Nov 2026: "if a head for the
// message is rhr, then director should not be disturbed"; summary, not a stream). Rules only; the table, the wait and
// the sending are in server/routes/salary-notices.mjs.
import {approversFor,scopeCovers} from './attendance-approval.mjs';
import {monthLabel} from './final-roster.mjs';

export const NOTICE_KINDS=Object.freeze({
 saved:{level:3,turn:'RHR',where:'Review and approval'},
 passed:{level:4,turn:'Director',where:'Review and approval'},
 approved:{finance:true,turn:'Finance',where:'Bank file'},
 'returned-office':{level:2,turn:'Office HR',where:'Salary sheet'},
 'returned-rhr':{level:3,turn:'RHR',where:'Review and approval'},
 released:{finance:true,turn:'Finance',where:'Released hold salaries'},
 reopened:{level:4,turn:'Director',where:'Review and approval'},
});
// The kind of a send back: to Office HR the sheet is 'returned', to RHR it is 'saved' again (shared/salary-approval.mjs).
export const returnKind=status=>status==='returned'?'returned-office':'returned-rhr';

const lower=value=>String(value||'').trim().toLowerCase();
// approvers: [{level,scope,login}] of Masters › Attendance Approval (Trip Cards); finance: [{scope,login}] of the Bank file tab.
// actor: the login that did it, who is not told.
export function noticeRecipients(kind,{approvers=[],finance=[],site,actor=''}){
 const info=NOTICE_KINDS[kind];if(!info)return [];
 const logins=info.finance?(finance||[]).filter(one=>scopeCovers(one.scope,site)).map(one=>lower(one.login)):approversFor(approvers,site,info.level);
 return [...new Set(logins.filter(Boolean))].filter(login=>login!==lower(actor));
}

const html=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const inr=value=>'₹'+Math.round(Number(value)||0).toLocaleString('en-IN');
const many=(count,one,more)=>`${Number(count)||0} ${Number(count)===1?one:more}`;
// One line of the summary for one stage of one sheet. d: the figures the stage wrote (who, how many, how much).
export function noticeLine({kind,month,calcNo,details:d={}}){
 const head=`<b>${html(calcNo||'')}${d.scheme?' · '+html(d.scheme):''} · ${html(monthLabel(month))}</b>`,by=html(d.by||'');
 if(kind==='saved')return `${head}: ${d.rerun?`saved again by the re-run of the month (${html(d.reason)})`:`saved by ${by}`} · ${many(d.employees,'employee','employees')} · to pay ${inr(d.toPay)}. Waiting for your review: hold only the exceptions, then Save and pass.`;
 if(kind==='passed')return `${head}: passed by RHR ${by} · ${d.passing} to pay ${inr(d.passAmount)} · ${d.onHold} on hold ${inr(d.holdAmount)}. Waiting for your approval.`;
 if(kind==='approved')return `${head}: approved by ${by}. Bank file ready: ${many(d.bankEmployees,'salary','salaries')} · ${inr(d.bankTotal)}. Export it on the Bank file tab.`;
 if(kind==='returned-office')return `${head}: sent back to you by ${by} (${html(d.role||'')}): “${html(d.remark||'')}”. Correct it and save the calculation again.`;
 if(kind==='returned-rhr')return `${head}: sent back to you by ${by} (${html(d.role||'')}): “${html(d.remark||'')}”. Review it again.`;
 if(kind==='released')return `${head}: held salary of ${html(d.name||'')} released with a Director's OTP · ${inr(d.amount)}. It waits for the release file.`;
 if(kind==='reopened')return `${head}: the approved sheet was opened again with a Director's OTP for ${by}: “${html(d.reason||'')}”. It waits for your approval again.`;
 return `${head}: ${html(kind)}`;
}
// items: the waiting notices of one person and site, oldest first → the Telegram text (HTML).
export function noticeMessage({site,items=[]}){
 const kinds=[...new Set(items.map(item=>item.kind))].filter(kind=>NOTICE_KINDS[kind]);
 const where=[...new Set(kinds.map(kind=>NOTICE_KINDS[kind].where))].join(', ');
 return [
  `<blockquote>💰 <b>PULSE-II · SALARY</b>\nWaiting for you</blockquote>`,
  `📍 <b>${html(String(site||'').toUpperCase())}</b>`,
  ...items.map(item=>'• '+noticeLine(item)),
  '',
  `Open: Masters › Salary Processing › ${html(where||'Review and approval')}`,
 ].join('\n');
}

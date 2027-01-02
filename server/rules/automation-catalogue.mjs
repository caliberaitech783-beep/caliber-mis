import {whatsappPurposeEnabled} from '../../shared/whatsapp-report-settings.mjs';
import {formatDisplayDateTime} from '../../shared/date-time-format.mjs';

// Every automatic message the application sends, one line per rule. The Automation Centre page
// lists these in this order; the code (A01, A02 ...) is fixed once given, so new rules are added
// at the end. Each line says what starts the message, which channels it uses, who receives it,
// where it is switched on or off, and where its sent messages are counted from.
//
// on(context) answers 'on', 'off' or null (channel not used) for each channel.
// why(context) lists the conditions that stop the message going out although its switch is ON.
// count: outbox = MIS Telegram outbox event prefixes; history = Pulse message history report types.
// Every line also has an ON/OFF switch on the page (server/services/automation-switches.mjs);
// A01's switch is the "Automation switched on" box of its own settings.
// channel:true = the line can be linked to a Telegram channel (server/services/automation-channels.mjs).
// Only lines sent by the Pulse-II (MIS) bot can; approval codes never can.

const state=value=>value?'on':'off';
const misBot=context=>context.misTelegram.enabled;
const pulseBot=(context,purpose)=>context.pulseTelegram.configured&&!context.pulseTelegram.paused&&context.pulseTelegramPurpose(purpose);
const whatsapp=(context,purpose)=>context.whatsappConfigured&&whatsappPurposeEnabled(context.whatsappSettings,purpose);
const REPORT_SETTINGS='Pulse > WhatsApp Integration > Report settings';
const TELEGRAM_PAGE='Telegram Integration page';
const CODE_WARNING='Nobody will receive this code, so the step that needs it cannot be finished while it is OFF.';

const need=(ok,text)=>ok?'':text;
const misBotWhy=context=>need(misBot(context),'the Pulse-II Telegram bot is not connected (Telegram Integration page)');
const whatsappWhy=context=>need(context.whatsappConfigured,'WhatsApp is not set up');
const scheduleWhy=context=>need(context.scheduledJobs,'scheduled jobs are off on this server');
const vlbWhy=context=>[need(context.vlbAlertsRunning,'app setting VLB_BATCH_ALERTS is 0'),need(context.vlbAlerts.enabled,'VLB batch alerts are switched off on the Telegram Integration page')];
const pulseWhy=(context,purpose)=>[
 need(context.pulseTelegramPurpose(purpose)||whatsappPurposeEnabled(context.whatsappSettings,purpose),'this message is off in '+REPORT_SETTINGS),
 need(context.pulseTelegram.configured,'the Pulse Telegram bot is not set up'),
 need(!context.pulseTelegram.paused,'Pulse Telegram delivery is paused on the server'),
 whatsappWhy(context)];

const requestAlert=(code,key,name,rule,purpose,event)=>({code,key,name,category:'Breakdown',rule,trigger:'At once, when it happens',
 people:'Site supervisors of the chosen roles, site Telegram group',format:'Short text: site, door number, what changed',controlledIn:REPORT_SETTINGS,
 telegram:context=>state(pulseBot(context,purpose)),whatsapp:context=>state(whatsapp(context,purpose)),popup:()=>'on',why:context=>pulseWhy(context,purpose),
 count:{history:['System notification'],shared:'Breakdown alerts A12 to A17 are counted together'},event});

export const AUTOMATIONS=[
 {code:'A01',key:'equipment-mismatch',channel:true,name:'Equipment list mismatch',category:'Masters',editable:'equipment-mismatch',
  rule:'Equipment Deployment (Pulse-II) differs from the Pulse equipment list: a machine missing on one side, at a different site, or in a different group',
  trigger:context=>'Every '+context.mismatch.intervalHours+' hours, repeated until the lists match',
  people:context=>context.mismatch.logins.length?context.mismatch.logins.join(', '):'MIS managers (no login list set)',
  format:'Totals on both sides, count of each kind of difference, first 15 machines, link to the report',controlledIn:'This page',
  telegram:context=>state(context.mismatch.enabled&&context.mismatch.telegram&&misBot(context)),
  whatsapp:context=>state(context.mismatch.enabled&&context.mismatch.whatsapp&&context.whatsappConfigured),
  popup:context=>state(context.mismatch.enabled&&context.mismatch.popup),count:{outbox:['equipment-mismatch']},
  why:context=>[need(context.mismatch.telegram||context.mismatch.whatsapp,'Telegram and WhatsApp are both unticked in Change settings'),context.mismatch.telegram?misBotWhy(context):'',context.mismatch.whatsapp?whatsappWhy(context):'']},
 {code:'A02',key:'vlb-batch-not-created',channel:true,name:'VLB batch not created',category:'Log books',
  rule:context=>'No batch exists '+context.vlbAlerts.createdByHours+' hours after the shift ended',
  trigger:context=>'Checked every minute, reminder every '+context.vlbAlerts.reminderHours+' hours',
  people:'Site Project Managers, production head',format:'Site, date, shift, hours late',controlledIn:TELEGRAM_PAGE,
  telegram:context=>state(context.vlbAlertsRunning&&context.vlbAlerts.enabled&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['vlb-alert/not_created']},
  why:context=>[...vlbWhy(context),misBotWhy(context)]},
 {code:'A03',key:'vlb-batch-not-closed',channel:true,name:'VLB batch still open',category:'Log books',
  rule:context=>'Batch not closed '+context.vlbAlerts.closedByHours+' hours after the shift ended',
  trigger:context=>'Checked every minute, reminder every '+context.vlbAlerts.reminderHours+' hours',
  people:'Site Project Managers, production head',format:'Site, date, shift, batch name, stage, cards so far',controlledIn:TELEGRAM_PAGE,
  telegram:context=>state(context.vlbAlertsRunning&&context.vlbAlerts.enabled&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['vlb-alert/not_closed']},
  why:context=>[...vlbWhy(context),misBotWhy(context)]},
 {code:'A04',key:'pulse-pending',channel:true,name:'Pending in Pulse reminder',category:'Masters',
  rule:'Express transfers or new machines approved in Pulse-II are still not entered in Pulse',trigger:'Once a day at 09:00',
  people:context=>context.vlbAlerts.pulseAdminLogins.length?context.vlbAlerts.pulseAdminLogins.join(', '):'No Pulse administrator login set',
  format:'List of pending transfers and machines',controlledIn:TELEGRAM_PAGE,
  telegram:context=>state(context.vlbAlertsRunning&&context.vlbAlerts.pulseAdminLogins.length>0&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['pulse-pending']},
  why:context=>[need(context.vlbAlertsRunning,'app setting VLB_BATCH_ALERTS is 0'),need(context.vlbAlerts.pulseAdminLogins.length>0,'no Pulse administrator login is set on the Telegram Integration page'),misBotWhy(context)]},
 {code:'A05',key:'alias-otp',name:'Equipment alias approval code',category:'Approvals',rule:'A written machine label needs approval before it is remembered',
  trigger:'At once, on request',people:'Alias approver, site Project Manager',format:'6-digit code with the label and machine',controlledIn:'Rule EQUIPMENT_ALIAS_OTP',
  telegram:context=>state(misBot(context)),whatsapp:context=>state(context.whatsappConfigured),popup:()=>null,count:{outbox:['alias-otp']},
  why:context=>[misBotWhy(context),whatsappWhy(context)],offWarning:CODE_WARNING},
 {code:'A06',key:'alias-suspended',channel:true,name:'Equipment alias suspended',category:'Masters',rule:'Pulse now has a real machine with the same number as a remembered label',
  trigger:'After each Pulse master sync',people:'Alias approver, MIS managers',format:'Label, machine, reason',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['alias-shadow']},why:context=>[misBotWhy(context)]},
 {code:'A07',key:'alias-weekly',channel:true,name:'Equipment alias weekly summary',category:'Masters',rule:'Summary of remembered machine labels',
  trigger:'Monday 09:00',people:'Alias approver, MIS managers',format:'Counts and new labels of the week',controlledIn:'Runs with VLB batch alerts',
  telegram:context=>state(context.vlbAlertsRunning&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['alias-weekly']},
  why:context=>[need(context.vlbAlertsRunning,'app setting VLB_BATCH_ALERTS is 0'),misBotWhy(context)]},
 {code:'A08',key:'transfer-otp',name:'Express transfer approval code',category:'Approvals',rule:'A machine is moved to another site from a batch',
  trigger:'At once, on request',people:'Source site Project Manager',format:'6-digit code with machine and both sites',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:context=>state(context.whatsappConfigured),popup:()=>null,count:{outbox:['transfer-otp']},
  why:context=>[misBotWhy(context),whatsappWhy(context)],offWarning:CODE_WARNING},
 {code:'A09',key:'equipment-otp',name:'New equipment approval code',category:'Approvals',rule:'A machine not in the master is added from a batch',
  trigger:'At once, on request',people:'Site Project Manager',format:'6-digit code with the machine details',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:context=>state(context.whatsappConfigured),popup:()=>null,count:{outbox:['equipment-otp']},
  why:context=>[misBotWhy(context),whatsappWhy(context)],offWarning:CODE_WARNING},
 {code:'A10',key:'vlb-approval-otp',name:'VLB reopen / unlock approval code',category:'Approvals',rule:'A closed batch is reopened or a locked card is unlocked',
  trigger:'At once, on request',people:'Site Project Manager',format:'6-digit code with batch name',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:context=>state(context.whatsappConfigured),popup:()=>null,count:{outbox:['vlb-approval-otp']},
  why:context=>[misBotWhy(context),whatsappWhy(context)],offWarning:CODE_WARNING},
 {code:'A11',key:'mis-ticket',channel:true,name:'MIS ticket created / resolved',category:'Tickets',rule:'A support ticket is raised or resolved in Pulse-II',
  trigger:'At once',people:'MIS admin chat; the person who raised it, on resolution',format:'Ticket number, site, priority, message',controlledIn:TELEGRAM_PAGE,
  telegram:context=>state(misBot(context)),whatsapp:()=>null,popup:()=>'on',count:{outbox:['created','resolved']},why:context=>[misBotWhy(context)]},
 requestAlert('A12','request-opened','Breakdown opened','A breakdown request is raised','requestOpened'),
 requestAlert('A13','request-closed','Breakdown closed / on road','A breakdown is closed and the machine is back on road','requestClosed'),
 requestAlert('A14','request-verified','Breakdown MIS verified','MIS verifies a closed breakdown','requestVerified'),
 requestAlert('A15','request-idle','Machine marked idle','A machine is marked idle','requestIdle'),
 {...requestAlert('A16','request-reminders','Off road escalation / idle reminder','A machine stays off road or idle beyond the set hours','offRoadEscalation'),trigger:'Checked every minute'},
 {...requestAlert('A17','daily-update','Daily maintenance update','Maintenance writes the daily remark on an open breakdown','dailyUpdate')},
 {code:'A18',key:'crm-report',name:'Scheduled ticket report',category:'Reports',rule:'Open and resolved tickets, on the chosen days and times',
  trigger:context=>(context.whatsappSettings.crm?.times||[]).join(', ')||'Chosen times',people:'Admin, Manager, Super Admin (chosen roles)',format:'Summary text, PDF when long',controlledIn:REPORT_SETTINGS,
  telegram:context=>state(context.scheduledJobs&&pulseBot(context,'consolidatedTicketReport')),whatsapp:context=>state(context.scheduledJobs&&whatsapp(context,'consolidatedTicketReport')),popup:()=>null,
  why:context=>[scheduleWhy(context),...pulseWhy(context,'consolidatedTicketReport')],count:{history:['Consolidated CRM report']}},
 {code:'A19',key:'hierarchy-report',name:'Scheduled fleet report bundle',category:'Reports',rule:'Fleet and breakdown reports by designation, on each schedule',
  trigger:'Per designation schedule',people:'Each designation on its schedule',format:'Report text with linked PDF',controlledIn:REPORT_SETTINGS,
  telegram:context=>state(context.scheduledJobs&&pulseBot(context,'consolidatedRequestReport')),whatsapp:context=>state(context.scheduledJobs&&whatsapp(context,'consolidatedRequestReport')),popup:()=>null,
  why:context=>[scheduleWhy(context),...pulseWhy(context,'consolidatedRequestReport')],
  count:{history:['Consolidated fleet report','Consolidated request report','Director linked report bundle']}},
 {code:'A20',key:'password-otp',name:'Password reset code',category:'Approvals',rule:'A user asks to reset the password',trigger:'At once, on request',
  people:'The user only (private chat)',format:'One-time code',controlledIn:REPORT_SETTINGS,
  telegram:context=>state(context.pulseTelegram.configured),whatsapp:context=>state(whatsapp(context,'passwordResetOtp')),popup:()=>null,count:{history:['Password reset OTP']},
  why:context=>[need(context.pulseTelegram.configured,'the Pulse Telegram bot is not set up'),whatsappWhy(context),need(whatsappPurposeEnabled(context.whatsappSettings,'passwordResetOtp'),'password codes are off in '+REPORT_SETTINGS)],
  offWarning:'Nobody can reset a forgotten password while it is OFF.'},
 {code:'A21',key:'audit-export',name:'Audit Trail export',category:'Reports',rule:'Latest two days of the audit trail',trigger:'Every two days',
  people:'Audit recipients',format:'Excel file',controlledIn:'Audit Trail page',telegram:()=>null,whatsapp:context=>state(context.scheduledJobs&&context.whatsappConfigured),
  email:context=>state(context.scheduledJobs&&context.emailConfigured),popup:()=>null,count:{history:['Audit Trail export']},
  why:context=>[scheduleWhy(context),need(context.emailConfigured,'email is not set up'),whatsappWhy(context)],
  offWarning:'The two-day Audit Trail file is not sent while it is OFF.'},
 {code:'A22',key:'oem-email',name:'OEM breakdown email',category:'Breakdown',rule:'Open breakdowns by manufacturer, escalation levels L1 to L4',trigger:'Daily after 17:00',
  people:'Manufacturer contacts by level',format:'Email with Excel and PDF',controlledIn:'OEM email page',telegram:()=>null,whatsapp:()=>null,
  email:context=>state(context.scheduledJobs&&context.emailConfigured),popup:()=>null,count:{oem:true},
  why:context=>[scheduleWhy(context),need(context.emailConfigured,'email is not set up')]},
 {code:'A23',key:'deletion-otp',name:'Deletion approval code',category:'Approvals',rule:'A log book, batch or scanned card is to be deleted',trigger:'At once, on request',
  people:'The fixed deletion approver',format:'One-time code',controlledIn:'Deletion page',telegram:()=>null,whatsapp:context=>state(context.deletionWhatsApp),popup:()=>null,count:{},
  why:context=>[need(context.deletionWhatsApp,'deletion WhatsApp is not set up')],offWarning:CODE_WARNING},
 {code:'A24',key:'scan-batch-report',channel:true,name:'Site-wise batch completion report',category:'Log books',
  rule:'A scan entry has every card read; a VLB batch (site, date, shift) is closed',trigger:'Checked every minute, once per entry and once per batch',
  people:'Owner (logins with the owner\'s registered mobile)',format:'Site, cards, total time, queue wait, time per card, auto-check, accuracy, corrected fields, model',
  controlledIn:'App setting MIS_SCAN_BATCH_REPORT (on unless off)',
  telegram:context=>state(context.scanBatchReportRunning!==false&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['scan-batch-report']},
  why:context=>[need(context.scanBatchReportRunning!==false,'app setting MIS_SCAN_BATCH_REPORT is off'),misBotWhy(context)]},
 {code:'A25',key:'health-report',channel:true,name:'Speed report (slow or not)',category:'Reports',
  rule:'Is Pulse-II slow or not since the last report; batches closed; the batch that took longest from start to close, with the usernames that started and locked it',
  trigger:'10:00, 16:00 and 21:00 IST, each covering the time since the last report',
  people:'Owner (logins with the owner\'s registered mobile) and the people on the Speed report people tab',
  format:'Verdict (green / amber / red) with reasons, batches closed, longest batch, card reading, card saving, server, engines',
  controlledIn:'Stopped for everyone on 24 Dec 2026. App setting MIS_HEALTH_REPORT (off unless on); live server only',
  telegram:context=>state(context.healthReportRunning!==false&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['health-report']},
  why:context=>[need(context.healthReportRunning!==false,'stopped for everyone on 24 Dec 2026 (app setting MIS_HEALTH_REPORT is not on), or this is not the live server'),misBotWhy(context)]},
 {code:'A26',key:'employee-move-otp',name:'Driver / operator site change approval code',category:'Approvals',rule:'A card at one site carries a driver or operator of another site, and Fetch from Pulse-II is pressed',
  trigger:'At once, on request',people:'Project Manager of the site the worker is leaving',format:'6-digit code with the worker, both sites, the card date and the vehicle',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:context=>state(context.whatsappConfigured),popup:()=>null,count:{outbox:['employee-move-otp']},
  why:context=>[misBotWhy(context),whatsappWhy(context)],offWarning:CODE_WARNING},
 {code:'A27',key:'hr-employee-copy',name:'Employee Master copy from HR Pulse stopped or held',category:'Masters',
  rule:'The minute copy of Employee Master from HR Pulse stops itself (one minute would switch off more than 50 people), holds a change for a person, has not been able to copy for 10 minutes, or the live server has lost its connection to HR Pulse (the server setting HR_SYNC_KEY is missing) for 10 minutes, told again every hour while it lasts',
  trigger:'At once, when it happens',people:'Owner (logins with the owner\'s registered mobile) and Mr Mohit Chadda',
  format:'What happened, how many people, the first few lines, and where to look (Sync all masters)',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['hr-employee-copy']},
  why:context=>[misBotWhy(context)]},
 {code:'A28',key:'drive-space',channel:true,name:'Server drive nearly full (400 of 500 GB)',category:'Server',
  rule:'The 500 GB drive shared by Pulse-II, its test slot and Pulse has 400 GB or more in use; told again every 6 hours while it stays there (a new crossing is told at once after it has come down below 390 GB)',
  trigger:context=>{const last=context.driveSpace?.last;return 'Checked every 10 minutes on the live server'+(last?.usedGb!==undefined?`; last reading ${last.usedGb} GB of ${last.totalGb} GB used, ${last.freeGb} GB free`:last?.error?`; last reading: ${last.error}`:'');},
  people:'Owner (logins with the owner\'s registered mobile) and Mr Mohit Chadda',
  format:'GB used and free, since when it is above 400 GB, what it stops, where to see what fills it',controlledIn:'This page; live server only',
  telegram:context=>state(context.driveSpace?.running&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['drive-space']},
  why:context=>[need(context.driveSpace?.running,'this is not the live server'),misBotWhy(context)]},
 {code:'A29',key:'hr-trip-card-days',name:'HR Pulse saved trip card days not the same as Pulse-II',category:'Masters',
  rule:'Once a night every trip card day saved in HR Pulse is checked against what Pulse-II holds. Told when a saved day was changed in Pulse-II after saving, or was saved before days were signed; those days are marked in HR Pulse and read from Pulse-II again. Also told once when HR Pulse has not taken the changed days for 30 minutes, or the nightly check could not be made',
  trigger:context=>{const night=context.hrDayWatch?.lastNight;return 'Changed days are sent to HR Pulse every 2 minutes; the nightly check runs from 02:30 on the live server'+(night?`; last check ${formatDisplayDateTime(night.at,'')||night.day}: ${night.same?'all the same':`${night.differed} changed, ${night.unsigned} saved before signing, ${night.marked} marked`}`:'');},
  people:'Owner (logins with the owner\'s registered mobile) and Mr Mohit Chadda',
  format:'How many saved days were not the same, site-wise with their dates, how many were marked, and how many old HR-only corrections are still listed',controlledIn:'This page; live server only',
  telegram:context=>state(context.hrDayWatch?.running&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['hr-trip-card-days']},
  why:context=>[need(context.hrDayWatch?.running,'this is not the live server'),misBotWhy(context)]},
 // Owner, 30 Nov 2026 (payroll fix "Telegram notice at each approval stage"). Never in a channel: salary figures are personal.
 {code:'A30',key:'salary-stage',name:'Salary sheet waiting for you (payroll stage notice)',category:'Approvals',
  rule:'A salary sheet reaches the next person: Office HR saves it (RHR is told), RHR passes it (the Directors), the Director approves it (Finance, bank file), it is sent back (Office HR or RHR, whoever it went to), a held salary is released from the ledger (Finance) or the approved sheet is opened again with an OTP (the Directors). Nobody above that person is copied and the one who did it is not told',
  trigger:'One summary per person and site, once nothing new has come for 10 minutes (30 at most); live server only',
  people:'The person whose turn it is: RHR, Directors, Finance or Office HR of the site (Masters › Attendance Approval (Trip Cards), Salary Processing › Bank file)',
  format:'The site, then one line per sheet: calc no., month, who did what, how many and how much, and the tab to open',controlledIn:'This page; live server only',
  telegram:context=>state(context.salaryNotices?.running&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['salary-stage']},
  why:context=>[need(context.salaryNotices?.running,'this is not the live server'),misBotWhy(context)]},
 // Owner, 3 Dec 2026 (the strict shift rule, shared/duty-shift.mjs): "plz remind me on 10 th dec, how many such batches
 // are pending through telegram."
 {code:'A31',key:'shift-rule-pending',name:'December VLB / ELB cards still on Day, Night or 12 Hrs (10 December reminder)',category:'Log books',
  rule:'From duty date 1 December 2026 VLB and ELB work in Shift A, B or C of 8 hours only. December cards saved before that rule as Day, Night or 12 Hrs are not changed by the system; they are counted site-wise and told once',
  trigger:context=>{const last=context.shiftRuleReminder?.last;return 'Once, at 10:00 on 10 December 2026, on the live server'+(last?.toldAt?`; told: ${last.cards} cards in ${last.batches} batches`:'');},
  people:'Owner (logins with the owner\'s registered mobile) and Mr Mohit Chadda',
  format:'Site-wise: cards and batches still on Day, Night or 12 Hrs (VLB and ELB apart), the total, and how to correct a card',controlledIn:'This page; live server only',
  telegram:context=>state(context.shiftRuleReminder?.live&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['shift-rule-pending']},
  why:context=>[need(context.shiftRuleReminder?.live,'this is not the live server'),misBotWhy(context)]},
 // Owner, 4 Dec 2026 (Trip Timing exception time): breakfast times and daily stops, approved by a Telegram code. Not a channel line: a channel copy would carry the code.
 {code:'A32',key:'trip-exception-otp',name:'Trip exception time approval code',category:'Approvals',rule:'A site sends its breakfast times or a day\'s stop times (blasting, strike, other) for Trip Timing',
  trigger:'At once, on request',people:'Dhruv and Mohit',format:'6-digit code with the site, date and stop times',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['trip-exception-otp']},
  why:context=>[misBotWhy(context)],offWarning:CODE_WARNING},
 // Owner, 7 Dec 2026 (Machine Roster category transfer); site-wise OTP numbers from 8 Dec 2026. The code is personal.
 {code:'A33',key:'category-transfer-otp',name:'Vehicle category transfer approval code',category:'Approvals',rule:'A machine is to be moved to another log book category (VLB, ELB, LMV or DLB) on Machine Roster',
  trigger:'At once, on request',people:'The OTP number of the machine’s site; for a site with none, the category transfer approver',format:'6-digit OTP with the machines, their sites, the old and new category, the reason and who asked',controlledIn:'This page',
  telegram:context=>state(misBot(context)),whatsapp:context=>state(context.whatsappConfigured),popup:()=>null,count:{outbox:['category-transfer-otp']},
  why:context=>[misBotWhy(context),whatsappWhy(context)],offWarning:CODE_WARNING},
 // Mr Mohit Chadda, 10 Dec 2026: the company's own exchange filings (the 5 Dec intimation of investor meetings reached nobody on Telegram).
 {code:'A34',key:'exchange-filing',channel:true,name:'Caliber stock exchange filing (NSE)',category:'Company',
  rule:'Each new filing of Caliber Mining and Logistics Limited (NSE: CMLL) on the exchange is told once, with its subject, the exchange\'s time and the link to the document.',
  trigger:context=>{const last=context.exchangeFilings?.last;return 'NSE\'s public announcements feed is read every 5 minutes on the live server'+(last?.checkedAt?(last.ok?`; last read found ${last.items} filings of all companies, ${last.ours} of Caliber`:`; the last read failed (${last.error||'no answer'})`):'')+(last?.latest?.subject?`; last told: ${last.latest.subject} (${last.latest.published})`:'')+'.';},
  people:'Mr Mohit Chadda (login mohitchadda, Telegram connected); a linked channel also gets each filing',
  format:'Telegram text: company, subject, what the exchange says of it, its time on NSE, link to the document',controlledIn:'This page; live server only',
  telegram:context=>state(context.exchangeFilings?.running&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['exchange-filing']},
  why:context=>[need(context.exchangeFilings?.running,'this is not the live server'),misBotWhy(context),need(context.exchangeFilings?.last?.ok!==false,'the server could not read the NSE feed at the last check')]},
 // Owner, 12 Dec 2026: "create a channel named OTP OPEN BATCHES" for the batch change Approve / Reject, which was lost
 // among the speed alerts in the muted bot chat (server/routes/batch-change-approval.mjs). Not an approval code: the
 // request names the change, and only a tap by Mr Mohit Chadda, Mr Dhruv, Mr Stupal or Mr Anoop counts, in their chat or in the channel.
 {code:'A36',key:'batch-change-approval',channel:true,name:'Batch change Approve / Reject',category:'Approvals',
  rule:'A pull request, an AI speed fix or a production release changes MIS batch work (the batch files): it goes live only after Mr Mohit Chadda, Mr Dhruv, Mr Stupal or Mr Anoop taps Approve',
  trigger:'At once, when GitHub asks; the request stays open 20 minutes',
  people:'Mr Mohit Chadda, Mr Dhruv, Mr Stupal and Mr Anoop in their own Telegram; a linked channel gets each request too, with the same buttons (a tap there counts only for them)',
  format:'What was asked and by whom, the fix, the commits and batch files changed, with Approve and Reject buttons',controlledIn:'This page (the channel copy only)',
  telegram:context=>state(misBot(context)),whatsapp:()=>null,popup:()=>null,count:{shared:'Not counted: sent at once with its buttons, not through the message queue'},
  why:context=>[misBotWhy(context)],
  offWarning:'OFF stops only the channel copy. Mr Mohit Chadda, Mr Dhruv, Mr Stupal and Mr Anoop still get every request in their own Telegram, or no batch change could go live.'},
 {code:'A37',key:'shift-report-summary',name:'Shift wise report summary',category:'Log books',
  rule:'A batch is locked: its trip cards, trips, OT drivers, trips and gaps above 30 minutes and how late it was locked, each beside the same shift of the previous day, with a remark (red = worse, green = better)',
  trigger:'Checked every minute, once per locking of a batch; a batch reopened and locked again is told again, marked RE-LOCKED',
  people:'The site\'s Telegram channel, e.g. JAYANT (SHIFT WISE REPORT SUMMARY); the site\'s heads and the heads of department of its region from the imported list (Shift report people tab); the owner',
  format:'One picture: site, batch, lock time, late or on time, the figures with the previous day and a coloured remark; then a PDF of the names (OT drivers, trips above 30 minutes)',
  controlledIn:'This page; app setting MIS_SHIFT_REPORT (on unless off); live server only',
  channelNote:'One channel per site: create them on the Shift report people tab.',
  telegram:context=>state(context.shiftReportRunning!==false&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['shift-report']},
  why:context=>[need(context.shiftReportRunning!==false,'app setting MIS_SHIFT_REPORT is off, or this is not the live server'),misBotWhy(context)]},
 {code:'A38',key:'shift-report-daily',name:'Daily lock summary of all sites',category:'Log books',
  rule:'Every batch locked in the India day that just ended (12 am to 12 am), one line each: site, shift, hours after the shift it was locked (late in red), trip cards, trips, OT drivers, trips and gaps above 30 minutes; the day\'s totals; the sites that locked no batch',
  trigger:'Once a day at 12:15 am IST; when the server was down at that time, at its next start that day',
  people:'The owner',
  format:'One picture of all sites, then a PDF: the batches, the OT drivers and the trips above 30 minutes by name',
  controlledIn:'This page; app setting MIS_SHIFT_REPORT (on unless off); live server only',
  telegram:context=>state(context.shiftReportRunning!==false&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['shift-daily']},
  why:context=>[need(context.shiftReportRunning!==false,'app setting MIS_SHIFT_REPORT is off, or this is not the live server'),misBotWhy(context)]},
 {code:'A39',key:'shift-lock-deadline',name:'10-hour lock deadline and negative mark',category:'Log books',
  rule:'A shift dated from 1 January 2027 whose batch is not locked within 10 hours of the shift end in the Shift Master, or that has no batch: one negative mark against the site\'s MIS Head and one message that the shift report has not arrived. A batch locked in time and reopened later is not marked',
  trigger:'Checked every minute; once per site, date and shift',
  people:'The site\'s Telegram channel (the channels of the Shift report people tab); the site\'s MIS Head from the imported list; the owner',
  format:'Text: site, date and shift, when the 10-hour deadline completed, whether a batch exists, and whose negative mark it is. The marks of a month are on the Shift report people tab',
  controlledIn:'This page; app setting MIS_SHIFT_REPORT (on unless off); live server only',
  channelNote:'It uses the site channels of A37: create them on the Shift report people tab.',
  telegram:context=>state(context.shiftReportRunning!==false&&misBot(context)),whatsapp:()=>null,popup:()=>null,count:{outbox:['shift-deadline']},
  why:context=>[need(context.shiftReportRunning!==false,'app setting MIS_SHIFT_REPORT is off, or this is not the live server'),misBotWhy(context)]},
];
export const AUTOMATION_KEYS=new Set(AUTOMATIONS.map(item=>item.key));

const resolve=(value,context)=>typeof value==='function'?value(context):value;
// Why a line has no channel button.
const channelNote=item=>item.channel?'':item.channelNote?item.channelNote:item.offWarning===CODE_WARNING||/otp$/.test(item.key)?'Approval codes are personal and are never posted in a channel.'
 :item.telegram({misTelegram:{},pulseTelegram:{},pulseTelegramPurpose:()=>false,vlbAlerts:{},mismatch:{},whatsappSettings:{}})===null?'This automation does not use Telegram.'
 :'Sent by the Pulse bot: a channel is not available for it yet.';
const sentence=text=>text.charAt(0).toUpperCase()+text.slice(1)+'.';
// The channel linked to a line (no chat id goes to the page), and its posts sent to date.
function channelRow(item,context){
 if(!item.channel)return {allowed:false,note:channelNote(item),linked:null};
 const linked=context.channels?.[item.key]||null,posts=context.channelPosts?.[item.key]||null;
 return {allowed:true,note:'',linked:linked?{title:linked.title,inviteLink:linked.inviteLink,linkedBy:linked.linkedBy,linkedAt:linked.linkedAt,lost:Boolean(linked.lostAt),lostAt:linked.lostAt}:null,
  postsSent:posts?.sent||0,lastPostAt:posts?.lastSentAt||null};
}
export function automationRows(context,counts={}){
 const switches=context.switches||{};
 return AUTOMATIONS.map((item,index)=>{
  const own={telegram:item.telegram(context),whatsapp:item.whatsapp(context),email:item.email?item.email(context):null,popup:item.popup(context)};
  // A01 is switched by its own settings box; every other line by its switch on this page.
  const record=item.editable==='equipment-mismatch'?{enabled:Boolean(context.mismatch?.enabled)}:switches[item.key]||{enabled:true};
  const switchedOn=record.enabled!==false;
  // When the switch is OFF no Telegram, WhatsApp or email goes out. In-app pop-ups of breakdowns and tickets
  // are part of the request itself and stay.
  const channels=switchedOn?own:Object.fromEntries(Object.entries(own).map(([name,value])=>[name,value===null||name==='popup'&&!item.editable?value:'off']));
  const sending=['telegram','whatsapp','email'].some(name=>channels[name]==='on');
  const reasons=[...new Set((item.why?item.why(context):[]).filter(Boolean))];
  const count=counts[item.key]||null;
  return {number:index+1,code:item.code,key:item.key,name:item.name,category:item.category,editable:item.editable||'',
   rule:resolve(item.rule,context),trigger:resolve(item.trigger,context),people:resolve(item.people,context),format:item.format,controlledIn:item.controlledIn,
   switchedOn,switchChangedBy:record.changedBy||'',switchChangedAt:record.changedAt||'',offWarning:item.offWarning||'',
   notSendingReason:switchedOn&&!sending?(reasons.length?sentence('Nothing goes out: '+reasons.slice(0,2).join('; ')):'Nothing goes out: its channels are off.'):'',
   channels,active:switchedOn&&Object.values(channels).includes('on'),
   sent:count?count.sent:null,sentTelegram:count?.telegram??null,sentWhatsApp:count?.whatsapp??null,sentEmail:count?.email??null,
   lastSentAt:count?.lastSentAt||null,countedFrom:count?.from||null,countNote:item.count.shared||(Object.keys(item.count).length?'':'Not counted: these codes leave no delivery record'),
   channel:channelRow(item,context)};
 });
}

// Shift wise report summary (owner, 27 Dec 2026): the moment a batch is locked, one message about that batch goes to the
// people of its site (Project Manager, HR Head, Production Head, Maintenance Head, Manway Head, MIS Head), to the heads
// of department of its region (WCL, NCL or Both) and to the site's own Telegram channel, e.g. "JAYANT (SHIFT WISE
// REPORT SUMMARY)". Every figure stands beside the same shift of the previous day, with a remark: red when it is worse,
// green when it is better.
// Pure rules only: the people list as it is read from the team's Excel, who gets a site's message, and the summary
// lines with their remarks. No name or mobile number lives in this code: the list is kept in app_settings.
import {canonicalSiteName} from './site-location.mjs';
import {REGION_DATA,displaySiteName} from './region-scope.mjs';
import {lateTargetHours} from './shift-lock-deadline.mjs';

export const SHIFT_REPORT_KEY='shift-report-summary';
export const SHIFT_REPORT_EVENT='shift-report';
export const SHIFT_DAILY_KEY='shift-report-daily';
export const SHIFT_DAILY_EVENT='shift-daily';
export const SHIFT_DAILY_TITLE='DAILY LOCK SUMMARY · ALL SITES';
export const SHIFT_REPORT_TITLE='SHIFT WISE REPORT SUMMARY';
export const SHIFT_REPORT_PEOPLE_KEY='shift_report_people';
// The late target of a locking: 24 hours, and 10 hours for a shift dated from 1 January 2027 (shift-lock-deadline.mjs).
export const LATE_HOURS=24;
export const SHIFT_REPORT_REGIONS=['WCL','NCL','Both'];
const MAX_PEOPLE=400;

const text=(value,max=120)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,max);
const loginOf=value=>text(value,80).toLowerCase();
const mobileOf=value=>{const digits=String(value??'').replace(/\D/g,'');return digits.length>=10?digits.slice(-10):'';};
const SITES=REGION_DATA.flatMap(region=>region.sites.map(site=>({site,key:canonicalSiteName(site),region:region.code})));
const siteOf=value=>{const key=canonicalSiteName(text(value));return SITES.find(s=>s.key===key||s.key.replace(/ 2nd$/,'')===key)||null;};
export const shiftReportSites=()=>SITES.map(s=>({...s}));
export const shiftReportRegionOf=site=>siteOf(site)?.region||'';

// "JAYANT (SHIFT WISE REPORT SUMMARY)": the site without OC and (2nd), as the owner wrote it.
export const siteChannelName=site=>displaySiteName(site).replace(/\s*\(2nd\)/i,'').replace(/\s+O[CB]$/i,'').toUpperCase()+' ('+SHIFT_REPORT_TITLE+')';
// The key a site's channel is kept under beside the automations' own channels.
export const siteChannelKey=site=>{const found=siteOf(site);return found?SHIFT_REPORT_KEY+'@'+found.key:'';};
export const siteOfChannelKey=key=>{const [name,site]=String(key||'').split('@');return name===SHIFT_REPORT_KEY&&site?SITES.find(s=>s.key===site)?.site||'':'';};

const regionOf=value=>{const word=text(value,20).toUpperCase();return word==='WCL'?'WCL':word==='NCL'?'NCL':['BOTH','ALL','ALL SITES'].includes(word)?'Both':'';};

export function normalizeShiftReportPeople(value={}){
 const seen=new Set(),siteHeads=[],hods=[];
 for(const row of Array.isArray(value.siteHeads)?value.siteHeads:[]){
  const site=siteOf(row?.site),login=loginOf(row?.login),mobile=mobileOf(row?.mobile);
  if(!site||!(login||mobile))continue;
  const key=site.key+'|'+login+'|'+mobile+'|'+text(row.role).toLowerCase();if(seen.has(key))continue;seen.add(key);
  siteHeads.push({site:site.site,role:text(row.role,60),name:text(row.name),login,mobile});
 }
 for(const row of Array.isArray(value.hods)?value.hods:[]){
  const region=regionOf(row?.region),site=region?null:siteOf(row?.site),login=loginOf(row?.login),mobile=mobileOf(row?.mobile);
  if(!(region||site)||!(login||mobile))continue;
  const key='hod|'+(region||site.key)+'|'+login+'|'+mobile;if(seen.has(key))continue;seen.add(key);
  hods.push({designation:text(row.designation,60),name:text(row.name),login,mobile,...(region?{region}:{site:site.site})});
 }
 return {siteHeads:siteHeads.slice(0,MAX_PEOPLE),hods:hods.slice(0,MAX_PEOPLE),importedBy:text(value.importedBy),importedAt:text(value.importedAt,40)};
}

// The team's Excel, sheet by sheet as rows of cells. The sheets are found by their names ("Site heads", "HOD", "Other
// users"), the columns by their headings, so a renamed sheet ("Site heads details") or a role the team wrote its own
// way ("Maintenance Head (Tipper)") is read as it is. The grey EXAMPLE row and empty rows are left out. Every row that
// is not taken is said, with its sheet and row number.
const headingIndex=(header,pattern)=>header.findIndex(cell=>pattern.test(text(cell)));
function sheetRows(rows){
 const at=rows.findIndex(row=>Array.isArray(row)&&row.some(cell=>/full name/i.test(text(cell))));
 if(at<0)return null;
 const header=rows[at];
 const column={site:headingIndex(header,/^site/i),role:headingIndex(header,/^(role|department|designation)/i),name:headingIndex(header,/full name/i),
  login:headingIndex(header,/user id|login/i),mobile:headingIndex(header,/mobile/i),region:headingIndex(header,/gets messages|wcl|region/i)};
 const cell=(row,index)=>index<0?'':text(row[index]);
 return rows.slice(at+1).map((row,index)=>({line:at+index+2,first:text(row?.[0]),site:cell(row,column.site),role:cell(row,column.role),name:cell(row,column.name),login:cell(row,column.login),mobile:cell(row,column.mobile),region:cell(row,column.region)}))
  .filter(row=>!/^example$/i.test(row.first)&&(row.name||row.login||row.mobile));
}
export function parseShiftReportSheets(sheets={}){
 const problems=[],siteHeads=[],hods=[];let found=0;
 const check=(sheet,row)=>{
  if(!row.login&&!mobileOf(row.mobile)){problems.push(`${sheet}, row ${row.line}: no Pulse-II User ID and no mobile number.`);return false;}
  if(row.mobile&&!mobileOf(row.mobile))problems.push(`${sheet}, row ${row.line}: the mobile number "${row.mobile}" is not 10 digits; the User ID alone is used.`);
  return true;
 };
 for(const [name,rows] of Object.entries(sheets||{})){
  if(!Array.isArray(rows))continue;
  const kind=/site\s*heads?/i.test(name)?'heads':/hod/i.test(name)?'hod':/other\s*users?/i.test(name)?'other':'';
  if(!kind)continue;
  const lines=sheetRows(rows);
  if(!lines){problems.push(`${name}: the heading row (Full name, Pulse-II User ID, Mobile number) was not found.`);continue;}
  found++;
  for(const row of lines){
   if(!check(name,row))continue;
   if(kind==='heads'){
    if(!siteOf(row.site)){problems.push(`${name}, row ${row.line}: "${row.site}" is not a site of Pulse-II.`);continue;}
    siteHeads.push({site:row.site,role:row.role,name:row.name,login:row.login,mobile:row.mobile});
   }else{
    const region=kind==='hod'?regionOf(row.region):regionOf(row.site);
    if(!region&&!(kind==='other'&&siteOf(row.site))){problems.push(`${name}, row ${row.line}: choose ${kind==='hod'?'WCL, NCL or Both':'a site or All sites'} for ${row.name||row.login}.`);continue;}
    hods.push({designation:row.role,name:row.name,login:row.login,mobile:row.mobile,...(region?{region}:{site:row.site})});
   }
  }
 }
 if(!found)problems.push('No sheet named "Site heads" or "HOD" was found in this file.');
 return {people:normalizeShiftReportPeople({siteHeads,hods}),problems};
}

// Everyone on the list who gets the message of a batch of `site`: its own heads, and the heads of department of its
// region or of every region. One line per person (a person named twice is one).
export function shiftReportPeopleFor(people,site){
 const here=siteOf(site),list=normalizeShiftReportPeople(people),out=new Map();
 if(!here)return [];
 const add=(person,why)=>{const key=person.login||person.mobile;if(!out.has(key))out.set(key,{name:person.name,login:person.login,mobile:person.mobile,why});};
 for(const person of list.siteHeads)if(siteOf(person.site)?.key===here.key)add(person,person.role||'Site');
 for(const person of list.hods)if(person.region==='Both'||person.region===here.region||person.site&&siteOf(person.site)?.key===here.key)add(person,person.designation||'HOD');
 return [...out.values()];
}

// The lines of the summary. better: which way is good ('up' more is good, 'down' less is good, '' neither).
export const SUMMARY_LINES=[
 {key:'cards',label:'Trip cards',better:''},
 {key:'trips',label:'Trips',better:'up'},
 {key:'otDrivers',label:'OT drivers',better:'down'},
 {key:'late30',label:'30+ min trips',better:'down'},
 {key:'gap30',label:'30+ min gaps',better:'down'},
 {key:'longest',label:'Longest trip',better:'down',unit:' min'},
 {key:'changed',label:'Cards changed after saving',better:'down'},
];
const numberOf=value=>value===null||value===undefined||value===''||!Number.isFinite(Number(value))?null:Number(value);
const shown=(value,unit='')=>value===null?'—':String(Math.round(value*10)/10)+unit;
// tone: 'bad' (red) when the figure moved the wrong way, 'good' (green) the right way, 'same', or '' when there is no
// previous batch to compare or the line has no good direction.
export function remarkOf(line,now,before){
 if(now===null||before===null)return {text:before===null?'No previous batch':'—',tone:''};
 const diff=Math.round((now-before)*10)/10;
 if(!diff)return {text:'No change',tone:'same'};
 const up=diff>0,amount=shown(Math.abs(diff),line.unit||'');
 const tone=!line.better?'':(up===(line.better==='up'))?'good':'bad';
 return {text:`${up?'▲':'▼'} ${amount} ${up?'increased':'decreased'}`,tone};
}
const figuresOf=f=>f?{cards:numberOf(f.cards),trips:numberOf(f.trips),otDrivers:numberOf(f.ot?.drivers),late30:numberOf(f.late?.trips),gap30:numberOf(f.late?.gaps),longest:numberOf(f.late?.longest),changed:numberOf(f.changed)}:null;

// batch: {site,date,shiftLabel,name,lockedAt,lockedBy,lockHours,relocked}; current / previous: the figures of the batch
// and of the same shift of the previous day (null when that batch is not locked or does not exist).
export function buildShiftSummary({batch,current,previous=null,previousLabel=''}){
 const now=figuresOf(current),before=figuresOf(previous);
 const lines=SUMMARY_LINES.map(line=>{const a=now[line.key],b=before?before[line.key]:null;
  return {key:line.key,label:line.label,now:shown(a,line.unit),before:before?shown(b,line.unit):'—',remark:remarkOf(line,a,b)};});
 const ot=current?.ot||{},split=o=>o?`${o.red||0} · ${o.orange||0} · ${o.review||0}`:'—';
 lines.splice(lines.findIndex(l=>l.key==='otDrivers')+1,0,{key:'otSplit',label:'Red · Orange · To check',now:split(ot),before:previous?split(previous.ot||{}):'—',remark:{text:'',tone:''},sub:true});
 const target=lateTargetHours(batch.date),hours=numberOf(batch.lockHours),late=hours!==null&&hours>target;
 return {site:displaySiteName(batch.site),date:batch.date,shiftLabel:batch.shiftLabel,batchName:batch.name||'',lockedAt:batch.lockedAt||'',lockedBy:batch.lockedBy||'',relocked:Boolean(batch.relocked),
  lock:{hours,late,text:hours===null?'Lock time against the shift end is not known':`LOCKED ${Math.round(hours)} h AFTER SHIFT END · ${late?'LATE':'ON TIME'} (target ${target} h)`},
  previousLabel:previous?previousLabel:'',lines,sample:Boolean(batch.sample)};
}

const escapeHtml=value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const dot=tone=>tone==='bad'?'🔴':tone==='good'?'🟢':'▫️';
const ddmmyy=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')?date.slice(8)+'-'+date.slice(5,7)+'-'+date.slice(2,4):date||'';
// The short text under the picture; the chat list and the notification name the site and the batch.
export const shiftSummaryCaption=s=>`<b>${escapeHtml(s.site.toUpperCase())} · ${SHIFT_REPORT_TITLE}${s.sample?' (SAMPLE)':''}</b>\n📋 ${escapeHtml(ddmmyy(s.date)+' · '+s.shiftLabel)}${s.relocked?' · RE-LOCKED':''}`;
// The whole summary as text: sent only when the picture cannot be drawn or sent.
export function shiftSummaryMessage(s){
 return [shiftSummaryCaption(s),`🔒 ${escapeHtml(s.lockedAt)}${s.lockedBy?' · by '+escapeHtml(s.lockedBy):''}`,`${s.lock.late?'🔴':'🟢'} ${escapeHtml(s.lock.text)}`,'',
  ...s.lines.map(l=>l.sub?`     ${escapeHtml(l.label)}: ${escapeHtml(l.now)}`:`${dot(l.remark.tone)} ${escapeHtml(l.label)}: <b>${escapeHtml(l.now)}</b>${s.previousLabel?` (was ${escapeHtml(l.before)}) ${escapeHtml(l.remark.text)}`:''}`),
  '',s.previousLabel?`Compared with ${escapeHtml(s.previousLabel)}. 🔴 worse · 🟢 better.`:'No locked batch of the previous day\'s same shift to compare with.'].join('\n').slice(0,3900);
}

// The 12:15 am message of all sites (owner, 27 Dec 2026: "daily the number of batches have been completed ... 12 AM to
// 12 AM ... batch wise OT details summary, 30 plus minutes summary ... after 12 AM every day I should get"): every batch
// locked in the India day that just ended, one line each, with the day's totals and the sites that locked nothing.
// batches: [{summary}] (buildShiftSummary's answer, or null when the figures could not be made, with site/date/shiftLabel).
const lineNumber=(summary,key)=>{const value=parseFloat(summary?.lines?.find(l=>l.key===key)?.now);return Number.isFinite(value)?value:null;};
export function buildDailySummary({day,batches=[],sample=false}){
 const order=new Map(SITES.map((s,index)=>[s.key,index]));
 const rows=batches.map(({summary,site,date,shiftLabel})=>{const s=summary||{};
  return {site:displaySiteName(s.site||site),siteKey:canonicalSiteName(s.site||site),date:s.date||date,shiftLabel:s.shiftLabel||shiftLabel||'',lockedAt:s.lockedAt||'',lockedBy:s.lockedBy||'',relocked:Boolean(s.relocked),
   lockHours:summary?s.lock?.hours??null:null,late:Boolean(s.lock?.late),known:Boolean(summary),
   cards:lineNumber(summary,'cards'),trips:lineNumber(summary,'trips'),ot:lineNumber(summary,'otDrivers'),late30:lineNumber(summary,'late30'),gap30:lineNumber(summary,'gap30'),longest:lineNumber(summary,'longest')};})
  .sort((a,b)=>(order.get(a.siteKey)??99)-(order.get(b.siteKey)??99)||String(a.date).localeCompare(String(b.date))||a.shiftLabel.localeCompare(b.shiftLabel));
 const sum=key=>rows.reduce((total,row)=>total+(row[key]||0),0);
 const locked=new Set(rows.map(row=>row.siteKey));
 return {day,sample:Boolean(sample),rows,noBatch:SITES.filter(s=>!locked.has(s.key)).map(s=>displaySiteName(s.site)),
  totals:{batches:rows.length,late:rows.filter(row=>row.late).length,cards:sum('cards'),trips:sum('trips'),ot:sum('ot'),late30:sum('late30'),gap30:sum('gap30')}};
}
export const dailySummaryCaption=d=>`<b>${SHIFT_DAILY_TITLE}${d.sample?' (SAMPLE)':''}</b>\n📅 Batches locked on ${escapeHtml(ddmmyy(d.day))}: <b>${d.totals.batches}</b>${d.totals.late?` · 🔴 ${d.totals.late} locked late`:''}`;
const cell=value=>value===null||value===undefined?'—':String(value);
export function dailySummaryMessage(d){
 return [dailySummaryCaption(d),'',
  ...d.rows.map(r=>`${r.late?'🔴':'🟢'} <b>${escapeHtml(r.site)}</b> · ${escapeHtml(ddmmyy(r.date)+' '+r.shiftLabel)}${r.relocked?' · re-locked':''}: ${r.lockHours===null?'lock time not known':Math.round(r.lockHours)+' h after shift'} · trips ${cell(r.trips)} · OT ${cell(r.ot)} · 30+ min ${cell(r.late30)}`),
  d.rows.length?`\nTotal: trips ${d.totals.trips} · OT drivers ${d.totals.ot} · 30+ min trips ${d.totals.late30} · 30+ min gaps ${d.totals.gap30}`:'No batch was locked on this day.',
  d.noBatch.length&&d.rows.length?`No batch locked: ${escapeHtml(d.noBatch.join(', '))}`:''].filter(line=>line!=='').join('\n').slice(0,3900);
}
export {ddmmyy as shiftReportDate};

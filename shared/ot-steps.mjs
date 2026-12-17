// The steps of OT & Multiple Duties, worked out from the OT answer (Stage 2b of "every report ready at 4 a.m.", 4 Dec 2026).
// Until then the browser downloaded the whole answer (about 143 MB on live for a month of every site) and worked every step
// out itself in otOverview / otShiftOverview (src/manpower-reports.jsx). The server now keeps the joined answer
// (server/services/ot-steps-engine.mjs) and answers each press with these functions; the screen only draws the rows.
// The arithmetic is the screen's, moved line for line: the same filters, counts, percentages and orders. Nothing here
// draws or sets anything; the month and year counts of a driver stay on the screen (they are read apart, per site).
import {otDutyUnits,otUnitsLine,otShiftCode,otShiftWord} from '../src/ot-duty-units.mjs';
import {shiftChoiceLabel} from './report-filter-options.mjs';
import {canonicalSiteName} from './site-location.mjs';

export const EVERY='*';
export const OT_MODES=['dates','shift'];
export const OT_LOG_BOOKS=['','VLB','ELB','LMV','DLB'];
export const noOtPick={siteKey:'',filter:'',scope:false,date:'',shift:'',equipment:'',flag:''};
export const noOsPick={siteKey:'',shift:'',flag:'',equipment:'',driver:'',duty:''};
// What the steps read of the joined OT answer, and what an answer sends besides. The attendance lists of the other Manpower
// views (attendanceEquipment, attendanceShifts, hrChanges) are not among them: the step thread lets them go at once
// (server/services/ot-steps-engine.mjs), and the reading a browser downloads to work the steps out itself leaves them out
// (GET /api/reports/manpower?view=ot&parts=steps; owner, 6 Dec 2026: the old way).
export const OT_STEP_FIELDS=['filters','otDuties','ot','otSites','attendanceSites','exceptions','notes','options','generatedAt'];
const FLAG_IDS=['red','orange','yellow','lightyellow','review'];
const FLAG_ORDER={red:0,orange:1,yellow:2,lightyellow:3,review:4,normal:5};
const OT_LEVELS=['red','orange','review'],TWO_SITES=['yellow','lightyellow'];
const isOt=flag=>OT_LEVELS.includes(flag);
const percent=(part,whole)=>whole?Math.round(part*1000/whole)/10+'%':'—';
const nextDay=date=>new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const shortDate=date=>date.slice(8,10)+'-'+date.slice(5,7)+'-'+date.slice(2,4);
const otShiftName=code=>otShiftCode(code)?otShiftWord(code):shiftChoiceLabel(code)||code;
// The site that is open: the only site when there is one, else the one picked (or every site).
export const openSite=(sites,picked)=>sites.length===1?sites[0].siteKey:picked===EVERY||sites.some(s=>s.siteKey===picked)?picked:'';
// The sites of the screen: every site of the answer, or the one the Site selection names.
export function otSiteList(report,siteFilter=''){
 const key=canonicalSiteName(siteFilter),list=(report?.otSites||[]).map(s=>({site:s.site,siteKey:s.siteKey}));
 return key?list.filter(s=>s.siteKey===key):list;
}
// The Manpower Data Review list of the OT tab: every card's issue, LMV too, narrowed by the Site selection.
export function otExceptions(report,siteFilter=''){
 const key=canonicalSiteName(siteFilter),list=report?.exceptions||[];
 return key?list.filter(e=>e.siteKey===key):list;
}
const dayNumber=date=>Date.parse(String(date)+'T00:00:00Z')/86400000;
// The duties linked to a REVIEW row: the same driver, a day either side, every colour (normal ones too).
export function linkedDuties(row,lines){
 return (lines||[]).filter(line=>line.employeeKey===row.employeeKey&&Math.abs(dayNumber(line.date)-dayNumber(row.date))<=1)
  .sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.shift).localeCompare(String(b.shift)));
}
export const linkedBooks=duties=>[...new Set(duties.flatMap(line=>String(line.books||'').split(/;\s*/)).map(book=>book.trim()).filter(Boolean))];
const resolvedMap=resolved=>resolved instanceof Map?resolved:new Map(Array.isArray(resolved)?resolved:[]);

// Date by shift: Step 1 every site, Step 2 one site date by shift, Step 3 a date and shift by equipment category, Step 4
// the drivers of a category, then each case behind them. Cases are counted on the site lines; from the date table down
// every number is a duty (one driver, one shift, one date) and a duty carries the colour of the case it is part of.
function dateLines(report,{logBook='',resolved}){
 // A duty saved in two log books belongs to both, so it is counted under each.
 const inBook=r=>!logBook||(r.logBooks||[]).includes(logBook);
 // A REVIEW row checked and resolved, its cards unchanged since (R6), carries its resolution.
 const done=resolvedMap(resolved),resolvedOf=r=>r.flag==='review'&&done.get(r.id);
 const cases=(report.ot||[]).filter(inBook),lines=(report.otDuties||[]).filter(inBook).map(r=>resolvedOf(r)?{...r,reviewResolved:resolvedOf(r)}:r);
 return {cases,lines};
}
const groups=list=>{const out=new Map();for(const r of list){if(!out.has(r.equipment))out.set(r.equipment,[]);out.get(r.equipment).push(r);}return [...out].map(([equipment,held])=>({equipment,list:held})).sort((a,b)=>b.list.length-a.list.length||String(a.equipment).localeCompare(String(b.equipment)));};
// Step 2's lines of the open site: every equipment category, or the one picked on the strip above the table.
function dateGrid({lines},{from,to,pick,sites}){
 const worked=site=>lines.filter(r=>site===EVERY||r.siteKey===site);
 const siteKey=openSite(sites,pick.siteKey),inSite=siteKey?worked(siteKey):[];
 const strip=groups(inSite),filter=strip.some(g=>g.equipment===pick.filter)?pick.filter:'',shown=filter?inSite.filter(r=>r.equipment===filter):inSite;
 const span=[];for(let day=from;day<=to&&span.length<32;day=nextDay(day))span.push(day);
 const gridDates=[...new Set([...span,...shown.map(r=>r.date)])].sort(),gridShifts=[...new Set(['S1','S2','S3',...inSite.map(r=>r.shift).filter(Boolean)])].sort();
 return {worked,siteKey,inSite,strip,filter,shown,gridDates,gridShifts};
}
export function otDateSteps(report,{from,to,logBook='',pick=noOtPick,sites=[],resolved}={}){
 pick={...noOtPick,...pick};
 const {cases,lines}=dateLines(report,{logBook,resolved});
 const of=(site,level)=>cases.filter(r=>(site===EVERY||r.siteKey===site)&&(!level||r.severity===level));
 // No colour asked: the OT duties (red, orange, brown). Yellow is never OT.
 const flagged=(list,level)=>list.filter(r=>level?r.flag===level:isOt(r.flag)).length;
 const driversIn=list=>new Set(list.map(r=>r.employeeKey+'|'+r.siteKey)).size;
 const otCases=list=>list.filter(r=>isOt(r.severity)),twoSiteCases=list=>list.filter(r=>TWO_SITES.includes(r.severity));
 const {worked,siteKey,inSite,strip,filter,shown,gridDates,gridShifts}=dateGrid({lines},{from,to,pick,sites});
 // Step 3: a date and shift (or a whole day, or every date) by equipment category.
 const scope=Boolean(siteKey&&pick.scope),date=scope&&gridDates.includes(pick.date)?pick.date:'',shift=scope&&gridShifts.includes(pick.shift)?pick.shift:'';
 const at=(day,code)=>shown.filter(r=>(!day||r.date===day)&&(!code||r.shift===code)),scoped=scope?at(date,shift):[];
 // People: distinct Employee IDs by the rule the Trip Timing report counts drivers by (a dummy ID is not a person).
 const tallyOf=list=>({people:otDutyUnits(list).people,duties:list.length,machines:new Set(list.flatMap(r=>String(r.doors||'').split('; ').filter(Boolean))).size,red:flagged(list,'red'),orange:flagged(list,'orange'),yellow:flagged(list,'yellow'),lightyellow:flagged(list,'lightyellow'),review:flagged(list,'review'),ot:flagged(list,'')});
 const withShare=t=>({...t,redPct:percent(t.red,t.duties),orangePct:percent(t.orange,t.duties),otPct:percent(t.ot,t.duties)});
 const categories=groups(scoped).map(g=>({id:g.equipment,equipment:g.equipment,...withShare(tallyOf(g.list))})),everyCategory={id:EVERY,equipment:'All categories',...withShare(tallyOf(scoped))};
 // Step 4: the drivers of one category (or of all), OT duties first.
 const open=scope&&(pick.equipment===EVERY||categories.some(c=>c.equipment===pick.equipment))?pick.equipment:'',flag=open?pick.flag:'';
 const listed=(open?scoped.filter(r=>(open===EVERY||r.equipment===open)&&(!flag||r.flag===flag)):[]).map(r=>({...r,driverId:r.employeeKey+'|'+r.siteKey}))
  .sort((a,b)=>FLAG_ORDER[a.flag]-FLAG_ORDER[b.flag]||a.date.localeCompare(b.date)||String(a.shift).localeCompare(String(b.shift))||String(a.employeeName).localeCompare(String(b.employeeName)));
 // The cases behind the listed OT duties: a case names every duty in it as "date shift".
 const held=new Set(listed.filter(r=>r.flag!=='normal').map(r=>r.employeeKey+'|'+r.siteKey+'|'+r.date+' '+r.shift));
 const listedCases=open?of(siteKey,'').filter(c=>String(c.shifts||'').split('; ').some(part=>held.has(c.employeeKey+'|'+c.siteKey+'|'+part))):[];
 // Step 1: one line per site. Drivers with OT: red, orange or brown cases. Drivers at two sites: dark or light yellow cases (not OT).
 const siteTally=(site,name)=>{const all=worked(site);return {id:site,siteKey:site,site:name,duties:all.length,red:of(site,'red').length,orange:of(site,'orange').length,yellow:of(site,'yellow').length,lightyellow:of(site,'lightyellow').length,review:of(site,'review').length,redPct:percent(flagged(all,'red'),all.length),orangePct:percent(flagged(all,'orange'),all.length),drivers:driversIn(otCases(of(site,''))),twoSites:driversIn(twoSiteCases(of(site,'')))};};
 // Sites run from the highest Red OT % to the lowest; equal percentages by more red cases, then by name. A site with no duty comes last.
 const redShare=s=>{const all=worked(s.siteKey);return all.length?flagged(all,'red')/all.length:-1;};
 const byRedShare=sites.map(s=>({s,share:redShare(s)})).sort((a,b)=>b.share-a.share||of(b.s.siteKey,'red').length-of(a.s.siteKey,'red').length||a.s.site.localeCompare(b.s.site)).map(x=>x.s);
 const siteRows=[...byRedShare.map(s=>siteTally(s.siteKey,s.site)),...(sites.length>1?[siteTally(EVERY,'All sites')]:[])];
 // E3 (owner, 1 Dec 2026): duty rows, distinct people and REVIEW rows are separate figures. People are distinct Employee
 // IDs (a dummy ID is not a person), so the All dates line is not the sum of the dates; REVIEW (brown) rows are duty rows
 // and OT duties, but outside confirmed OT until resolved. Each shift's box reads its counts from its date's line.
 const oneDate=gridDates.length===1;
 const dayTally=(day,name)=>{const all=at(day,''),units=otDutyUnits(all),row={id:day||'all',day,date:name,duties:all.length,people:units.people,ot:flagged(all,''),review:units.review,redPct:percent(flagged(all,'red'),all.length),orangePct:percent(flagged(all,'orange'),all.length)};
  for(const code of gridShifts){const here=at(day,code);row[code+'_duties']=here.length;for(const id of FLAG_IDS)row[code+'_'+id]=flagged(here,id);}return row;};
 const dateRows=siteKey?[...gridDates.map(day=>dayTally(day,shortDate(day))),...(oneDate?[]:[dayTally('','All dates')])]:[];
 return {mode:'dates',siteKey,filter,strip:strip.map(g=>({equipment:g.equipment,n:g.list.length})),inSite:inSite.length,gridDates,gridShifts,oneDate,dateRows,
  scope,date,shift,categories,everyCategory,open,flag,listed,listedCases,siteRows,
  notice:{otCases:otCases(cases).length,drivers:driversIn(otCases(cases)),rows:lines.length,unitsLine:otUnitsLine(otDutyUnits(lines)),twoSiteCases:twoSiteCases(cases).length}};
}
// Dhruv-1 / Dhruv-2 of Step 2 (owner, 3 Dec 2026): every duty of the open site's dates, or of the category picked.
export function otDayFile(report,{from,to,logBook='',pick=noOtPick,sites=[],resolved}={}){
 const {shown,gridDates}=dateGrid(dateLines(report,{logBook,resolved}),{from,to,pick:{...noOtPick,...pick},sites});
 return {lines:shown,dates:gridDates};
}

// Shift-wise OT drivers (owner, 28 Nov 2026): Step 1 every site; Step 2 one site shift by shift over the selected dates;
// Step 3 the drivers with a red, orange or brown duty in that shift, every colour on the driver's own line; Step 4 one
// driver's OT duties in that shift, date by date; Step 5 the case behind one duty; Step 6 every shift of that case with
// its saved cards.
export function otShiftSteps(report,{from,to,logBook='',pick=noOsPick,sites=[]}={}){
 pick={...noOsPick,...pick};
 const inBook=r=>!logBook||(r.logBooks||[]).includes(logBook);
 const cases=(report.ot||[]).filter(inBook),lines=(report.otDuties||[]).filter(inBook);
 const driverOf=r=>r.employeeKey+'|'+r.siteKey,people=list=>new Set(list.map(driverOf)).size;
 const worked=site=>lines.filter(r=>site===EVERY||r.siteKey===site);
 // No colour asked: the OT duties (red, orange, brown). coloured: any colour, the two-site yellows too.
 const flagged=(list,level)=>list.filter(r=>level?r.flag===level:isOt(r.flag)),coloured=list=>list.filter(r=>r.flag!=='normal');
 const siteKey=openSite(sites,pick.siteKey),inSite=siteKey?worked(siteKey):[];
 // Every shift of the Shift Master is shown, with nothing worked or not (owner, 16 Nov 2026: "even if zero, plz show").
 const shifts=[...new Set(['S1','S2','S3',...inSite.map(r=>r.shift).filter(Boolean)])].sort();
 const shift=siteKey&&(pick.shift===EVERY||shifts.includes(pick.shift))?pick.shift:'';
 const inShift=shift?inSite.filter(r=>shift===EVERY||r.shift===shift):[],otInShift=coloured(inShift);
 const flag=shift&&FLAG_IDS.includes(pick.flag)?pick.flag:'';
 // Step 3: the drivers of the shift with any colour, narrowed by the category strip and by the colour pressed in Step 2.
 const strip=[...otInShift.reduce((out,r)=>out.set(r.equipment,[...(out.get(r.equipment)||[]),r]),new Map())].map(([equipment,list])=>({equipment,drivers:people(list)})).sort((a,b)=>b.drivers-a.drivers||String(a.equipment).localeCompare(String(b.equipment)));
 const equipment=strip.some(g=>g.equipment===pick.equipment)?pick.equipment:'';
 const byDriver=new Map();for(const r of otInShift.filter(r=>!equipment||r.equipment===equipment))byDriver.set(driverOf(r),[...(byDriver.get(driverOf(r))||[]),r]);
 // Step 3 doors (Vinod, Jayant OC, 28 Nov 2026: "both shifts and both door numbers for all OT together"): every case of the
 // driver's coloured duties in this shift, one pair per case. The first shift of the case is the normal shift (blue), the
 // later shifts are the OT shifts (red), each with its door; a two-site case names the other site. One case is one pair.
 const allLines=report.otDuties||[],lineById=new Map(allLines.map(r=>[r.id,r]));
 const manyDates=from!==to;
 const caseLine=(d,home)=>[manyDates?shortDate(d.date).slice(0,5):'',otShiftName(d.shift),d.doors||'door not on card',d.siteKey!==home?d.site:''].filter(Boolean).join(' · ');
 const pairsOf=list=>{
  const seen=new Set(),pairs=[];
  for(const x of [...list].sort((a,b)=>a.date.localeCompare(b.date)||String(a.shift).localeCompare(String(b.shift)))){
   for(const c of cases.filter(c=>c.employeeKey===x.employeeKey&&c.siteKey===x.siteKey&&String(c.shifts||'').split('; ').includes(x.date+' '+x.shift))){
    if(seen.has(c.id))continue;seen.add(c.id);
    const duties=c.dutyKeys?.length?c.dutyKeys.map(k=>lineById.get(k)).filter(Boolean)
     :String(c.shifts||'').split('; ').filter(Boolean).map(s=>{const [date,code]=s.split(' ');return allLines.find(r=>driverOf(r)===driverOf(x)&&r.date===date&&r.shift===code);}).filter(Boolean);
    if(!duties.length)continue;
    pairs.push({normal:caseLine(duties[0],x.siteKey),ot:duties.slice(1).map(d=>caseLine(d,x.siteKey)).join(' + ')||'—',severity:c.severity});
   }
  }
  return pairs;
 };
 const drivers=[...byDriver].map(([id,list])=>{const r=list[0],n=level=>flagged(list,level).length,all=inShift.filter(x=>driverOf(x)===id);
  return {id,driverId:id,employeeKey:r.employeeKey,siteKey:r.siteKey,site:r.site,employeeId:r.employeeId,caliberCode:r.caliberCode,employeeName:r.employeeName,category:r.category,
   equipment:[...new Set(list.map(x=>x.equipment))].join('; '),shifts:[...new Set(list.map(x=>otShiftName(x.shift)))].join(', '),red:n('red'),orange:n('orange'),yellow:n('yellow'),lightyellow:n('lightyellow'),review:n('review'),ot:flagged(list,'').length,duties:all.length,
   dates:[...new Set(list.map(x=>x.date))].sort().map(shortDate).join(', '),flag:['red','orange','yellow','lightyellow','review'].find(level=>n(level))||'normal',pairs:pairsOf(list)};})
  .filter(d=>!flag||d[flag]>0).sort((a,b)=>b.ot-a.ot||b.red-a.red||b.orange-a.orange||b.yellow-a.yellow||b.lightyellow-a.lightyellow||String(a.employeeName).localeCompare(String(b.employeeName)));
 // Step 4: every OT duty of the opened driver in the shift, whatever its category or colour; Step 5 / 6: the case of one duty.
 const driver=drivers.find(d=>d.id===pick.driver);
 const otDays=driver?otInShift.filter(r=>driverOf(r)===driver.id).sort((a,b)=>a.date.localeCompare(b.date)||String(a.shift).localeCompare(String(b.shift))):[];
 const duty=otDays.find(r=>r.id===pick.duty);
 const caseRows=duty?cases.filter(c=>c.employeeKey===duty.employeeKey&&c.siteKey===duty.siteKey&&String(c.shifts||'').split('; ').includes(duty.date+' '+duty.shift)):[];
 const together=new Set(caseRows.flatMap(c=>String(c.shifts||'').split('; ').filter(Boolean)));
 // A two-site case names its duties (dutyKeys), so the other site's shift and cards are listed with it.
 const otherSite=new Set(caseRows.flatMap(c=>c.dutyKeys||[]));
 const caseDuties=duty?allLines.filter(r=>otherSite.has(r.id)||driverOf(r)===driverOf(duty)&&(together.has(r.date+' '+r.shift)||r.id===duty.id)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.shift).localeCompare(String(b.shift))):[];
 // Step 1: one line per site, the drivers with each colour over the selected dates. Sites by the share of red duties, as on Date by shift.
 const siteTally=(site,name)=>{const all=worked(site);return {id:site,siteKey:site,site:name,duties:all.length,drivers:people(flagged(all,'')),red:people(flagged(all,'red')),orange:people(flagged(all,'orange')),yellow:people(flagged(all,'yellow')),lightyellow:people(flagged(all,'lightyellow')),review:people(flagged(all,'review')),ot:flagged(all,'').length,redPct:percent(flagged(all,'red').length,all.length),orangePct:percent(flagged(all,'orange').length,all.length)};};
 const redShare=s=>{const all=worked(s.siteKey);return all.length?flagged(all,'red').length/all.length:-1;};
 const siteRows=[...sites.map(s=>({s,share:redShare(s)})).sort((a,b)=>b.share-a.share||a.s.site.localeCompare(b.s.site)).map(({s})=>siteTally(s.siteKey,s.site)),...(sites.length>1?[siteTally(EVERY,'All sites')]:[])];
 // Step 2: one line per shift of the open site, then All shifts.
 const label=code=>code===EVERY?'All shifts':otShiftName(code);
 const shiftTally=code=>{const all=inSite.filter(r=>code===EVERY||r.shift===code);return {id:code,code,shift:label(code),duties:all.length,drivers:people(flagged(all,'')),red:people(flagged(all,'red')),orange:people(flagged(all,'orange')),yellow:people(flagged(all,'yellow')),lightyellow:people(flagged(all,'lightyellow')),review:people(flagged(all,'review')),ot:flagged(all,'').length,redPct:percent(flagged(all,'red').length,all.length),orangePct:percent(flagged(all,'orange').length,all.length)};};
 const shiftRows=siteKey?[...shifts.map(shiftTally),shiftTally(EVERY)]:[];
 return {mode:'shift',siteKey,shifts,shift,flag,strip,stripAll:people(otInShift),equipment,siteRows,shiftRows,drivers,driver:driver?.id||'',otDays,duty:duty?.id||'',caseRows,caseDuties};
}

// One press of the screen. press: {mode, from, to, site (the Site selection), logBook, pick, resolved ([[dutyKey, row]]),
// exceptions, dayFile, linked (a duty id)}. The extras come only when asked: the list for the MIS team when it is opened,
// the Dhruv lines when a Dhruv file is made, a REVIEW row's linked duties when its dialog opens.
export function otStepsAnswer(report,press={}){
 const mode=press.mode==='shift'?'shift':'dates',logBook=OT_LOG_BOOKS.includes(press.logBook)?press.logBook:'';
 const from=press.from||report.filters?.from||'',to=press.to||report.filters?.to||from,sites=otSiteList(report,press.site);
 const pick=press.pick&&typeof press.pick==='object'&&!Array.isArray(press.pick)?press.pick:{};
 const resolved=mode==='dates'?resolvedMap(press.resolved):new Map();
 const view=mode==='shift'?otShiftSteps(report,{from,to,logBook,pick,sites}):otDateSteps(report,{from,to,logBook,pick,sites,resolved});
 const exceptions=otExceptions(report,press.site);
 const out={mode,sites,view,exceptionCount:exceptions.length};
 if(press.exceptions)out.exceptions=exceptions;
 if(press.dayFile)out.dayFile=otDayFile(report,{from,to,logBook,pick,sites,resolved});
 if(press.linked){const row=(report.otDuties||[]).find(r=>r.id===press.linked);out.linked=row?linkedDuties(row,report.otDuties):[];}
 return out;
}

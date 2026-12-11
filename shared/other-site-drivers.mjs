// Drivers from Other Sites (owner, 10 Dec 2026, Dashboard Sr 9): "Dudhichua East took 5 drivers from Dudhichua West. So it
// should show in Dudhichua East 5 driver names ... these 5 have come from which site".
//
// A driver or operator of one site works at another site under two entries, and only under these:
//  - "Working here on this date only (OTP)" at the Fetch box of a card (owner, 9 Dec 2026): one line of one date in
//    mis_employee_day_works (server/routes/employee-site-move.mjs);
//  - HR Pulse's "Working at another site" entry with its dates (owner, 8 Dec 2026; shared/hr-deputations.mjs).
// His own site does not change under either. A person transferred permanently belongs to the new site from that date,
// so he is not listed here (Employee Master › Site moves approved by OTP lists those).
//
// One duty day = one person at one work site on one date. A date held by both entries is counted once, as the OTP's.
import {canonicalSiteName} from './site-location.mjs';
import {displaySiteName} from './region-scope.mjs';

const text=value=>String(value??'').trim();
const isDay=value=>/^\d{4}-\d{2}-\d{2}$/.test(String(value??''));
const siteLabel=site=>displaySiteName(site)||text(site);
const nextDay=day=>{const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);};
const byName=(a,b)=>a.localeCompare(b,'en',{numeric:true});

export const OTHER_SITE_HOW=Object.freeze({day:'This date only (OTP)',hr:'HR Pulse entry'});
export const dmy=day=>isDay(day)?day.slice(8)+'-'+day.slice(5,7)+'-'+day.slice(0,4):text(day);

/**
 * The duty days of the dates asked.
 * dayWorks: lines of mis_employee_day_works. deputations: HR Pulse's entries as cleanDeputations gives them.
 * allowed(site): may this login see that site? A duty day is kept when its work site or the person's own site is allowed.
 */
export function otherSiteDutyDays({dayWorks=[],deputations=[],from,to,allowed=()=>true}){
 if(!isDay(from)||!isDay(to)||from>to)return [];
 const days=new Map();
 const add=line=>{
  if(!line.number||!line.homeKey||!line.workKey||line.homeKey===line.workKey||!isDay(line.date)||line.date<from||line.date>to)return;
  if(!(allowed(line.workSite)||allowed(line.homeSite)))return;
  const key=line.number+'|'+line.workKey+'|'+line.date;
  if(!days.has(key))days.set(key,{...line,id:key});
 };
 for(const row of Array.isArray(dayWorks)?dayWorks:[]){
  const card=row?.card&&typeof row.card==='object'?row.card:{};
  add({how:'day',number:text(row?.employee_number)||text(row?.employee_ref),employeeId:text(row?.employee_ref)||text(row?.employee_number),name:text(row?.employee_name),designation:text(row?.designation),
   homeSite:siteLabel(row?.home_site),homeKey:canonicalSiteName(row?.home_site),workSite:siteLabel(row?.work_site),workKey:canonicalSiteName(row?.work_site),date:text(row?.work_date),
   askedBy:text(row?.requested_name)||text(row?.requested_by),approvedBy:(Array.isArray(row?.approved_by)?row.approved_by:[]).map(text).filter(Boolean).join(', '),approvedAt:row?.approved_at?new Date(row.approved_at).toISOString():'',
   door:text(card.door),cardNo:text(card.cardNo),book:text(card.book),entry:''});
 }
 for(const d of Array.isArray(deputations)?deputations:[]){
  if(!isDay(d?.from)||!isDay(d?.to)||d.oneDay)continue;
  const first=d.from>from?d.from:from,last=d.to<to?d.to:to;
  for(let day=first;day<=last;day=nextDay(day))add({how:'hr',number:text(d.number),employeeId:text(d.employeeCode)||text(d.number),name:text(d.name),designation:'',
   homeSite:siteLabel(d.homeSite),homeKey:canonicalSiteName(d.homeSite),workSite:siteLabel(d.workSite),workKey:canonicalSiteName(d.workSite),date:day,
   askedBy:'',approvedBy:'',approvedAt:'',door:'',cardNo:'',book:'',entry:dmy(d.from)+' to '+dmy(d.to)});
 }
 return [...days.values()].sort((a,b)=>a.date.localeCompare(b.date)||byName(a.workSite,b.workSite)||byName(a.name,b.name));
}

const tally=(days,groupKey,siteOf)=>{
 const groups=new Map();
 for(const day of days){const key=groupKey(day);const g=groups.get(key)||groups.set(key,{site:siteOf(day),people:new Set()}).get(key);g.people.add(day.number);}
 return [...groups.values()].map(g=>({site:g.site,people:g.people.size})).sort((a,b)=>b.people-a.people||byName(a.site,b.site));
};
export const siteCounts=list=>list.map(item=>item.site+' '+item.people).join(' · ');

/**
 * Step 1: one line per site. came = people of other sites who worked here, cameDays = their duty days, cameFrom = from
 * which sites; went = this site's people who worked at another site, wentTo = at which sites.
 * A site the login may not see has no line (its people still show under the site they came to or went from).
 */
export function otherSiteSummary(days,allowed=()=>true){
 const sites=new Map();
 const line=(key,site)=>sites.get(key)||sites.set(key,{key,site,in:[],out:[]}).get(key);
 for(const day of days){
  if(allowed(day.workSite))line(day.workKey,day.workSite).in.push(day);
  if(allowed(day.homeSite))line(day.homeKey,day.homeSite).out.push(day);
 }
 const rows=[...sites.values()].map(s=>({id:'site-'+s.key,key:s.key,site:s.site,
  came:new Set(s.in.map(d=>d.number)).size,cameDays:s.in.length,cameFrom:tally(s.in,d=>d.homeKey,d=>d.homeSite),
  went:new Set(s.out.map(d=>d.number)).size,wentDays:s.out.length,wentTo:tally(s.out,d=>d.workKey,d=>d.workSite)}))
  .sort((a,b)=>b.came-a.came||b.went-a.went||byName(a.site,b.site));
 const total={id:'site-total',key:'',site:'All sites',total:true,came:rows.reduce((n,r)=>n+r.came,0),cameDays:rows.reduce((n,r)=>n+r.cameDays,0),cameFrom:[],went:rows.reduce((n,r)=>n+r.went,0),wentDays:rows.reduce((n,r)=>n+r.wentDays,0),wentTo:[]};
 return {rows,total};
}

/**
 * Step 2: the people of one site's line. First those who came here (one line per person and site he came from), then
 * this site's own people who went to another site (one line per person and site he went to).
 */
export function otherSitePeople(days,siteKey){
 const groups=new Map();
 const put=(direction,day,other,otherKey)=>{
  const key=direction+'|'+day.number+'|'+otherKey;
  const g=groups.get(key)||groups.set(key,{id:key,direction,number:day.number,employeeId:day.employeeId,name:day.name,designation:day.designation,otherSite:other,otherKey,days:[]}).get(key);
  if(!g.name&&day.name)g.name=day.name;if(!g.designation&&day.designation)g.designation=day.designation;
  g.days.push(day);
 };
 for(const day of days){
  if(day.workKey===siteKey)put('came',day,day.homeSite,day.homeKey);
  if(day.homeKey===siteKey)put('went',day,day.workSite,day.workKey);
 }
 return [...groups.values()].map(g=>({...g,count:g.days.length,dates:g.days.map(d=>dmy(d.date)).join(', '),
  how:[...new Set(g.days.map(d=>OTHER_SITE_HOW[d.how]))].join(' + '),approvedBy:[...new Set(g.days.map(d=>d.approvedBy).filter(Boolean))].join('; ')}))
  .sort((a,b)=>(a.direction===b.direction?0:a.direction==='came'?-1:1)||byName(a.otherSite,b.otherSite)||byName(a.name,b.name)||byName(a.employeeId,b.employeeId));
}

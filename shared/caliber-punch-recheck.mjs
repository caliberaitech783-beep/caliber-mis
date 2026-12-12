// Caliber Punch Re-check (owner, 24 Nov 2026: "caliber punch recheck mis me hi, caliber id recheck ke niche"): the
// people who punched on the biometric machine but get no attendance from a trip card, because a VLB, ELB or LMV card
// of their site and date carries an error (the Caliber ID Re-check reasons: a wrong or unknown ID, no driver, Employee
// ID and Caliber ID that differ, no shift or two). Each such person is set beside the cards with an error at that site
// on that date, their own card first, and the card is put right from the same line (Submit puts the person on the
// card, Save shift writes the shift), through the Caliber ID Re-check routes.
//
// The server (GET /api/caliber-recheck/punches, server/routes/caliber-recheck.mjs) reads the punches and the cards;
// this file only matches them, so it runs in a test without a database.
import {idLabel} from './trial-id.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {employeeNumber} from './hr-employee-master.mjs';
import {drivesOrOperates,employeeDesignation,EMPLOYEE_LISTS} from './caliber-id-check.mjs';

const text=value=>String(value??'').replace(/\s+/g,' ').trim();
const siteOfRecord=record=>canonicalSiteName(text(record?.currentLocation||record?.site||record?.location));
const leftRecord=record=>record?.hrLeft===true||/^(left|resigned|inactive)$/i.test(text(record?.status));
export const recordNumberOf=record=>employeeNumber(record?.caliberId)||employeeNumber(record?.caliberCode)||employeeNumber(record?.employeeId)||employeeNumber(record?.empId);

// number -> the master lines of that number (Employee Master and the old lists).
export function peopleByNumber(masters){
 const byNumber=new Map();
 for(const row of masters||[]){
  if(!EMPLOYEE_LISTS.includes(row.master_name))continue;
  const number=recordNumberOf(row.record_data);
  if(number)(byNumber.get(number)||byNumber.set(number,[]).get(number)).push(row);
 }
 return byNumber;
}
// The line of a number to show and to put on a card: the working line at the site first, then any working line.
export function personAt(byNumber,number,siteKey){
 const rows=byNumber.get(number)||[];
 const working=rows.filter(row=>!leftRecord(row.record_data));
 const row=working.find(one=>siteOfRecord(one.record_data)===siteKey)||working[0]||rows[0];
 if(!row)return null;
 const record=row.record_data||{};
 return {rowId:String(row.id),number,caliberId:text(record.caliberCode||record.caliberId)||idLabel('CMLL',number),name:text(record.name||record.employee),designation:employeeDesignation(record),left:leftRecord(record)};
}

// days:     the punch days (shared/trip-biometric-check.mjs mergeBiometricDays): {caliberCode, date, site, inTime, outTime, source}
// standing: Map 'number|date' -> the cards that count that person on that date (its driver stands, or it was confirmed
//           right): {id, book, bookNo, door, site, shift}. A Set of the keys is read too (no cards then).
// listed:   the cards with an error (the rows GET /api/caliber-recheck lists): {id, date, siteKey, site, shift, savedId, ...}
// masters:  the master lines (Employee Master, ERP and C-Dir lists)
// allowed:  site -> true when the login holds that site
// Returns {lines, sites}: one line per driver or operator and date that punched, with its status: 'counted' (a card
// gives attendance; countedCards), 'toFix' (no counted card, but a card with an error at the site of the punch on that
// date; cards, own card first) or 'noCard' (no card at all); and per site the counts of each.
// cardSites: [{key, site}] every site with a card in these dates; each gets a line in Step 1, punched or not (owner,
// 24 Nov 2026: "not able to see all sites"), so a site whose machine sends no punch shows as 0.
export function punchRecheck({days=[],standing=new Set(),listed=[],masters=[],allowed=()=>true,siteLabel=site=>site,cardSites=[]}){
 const byNumber=peopleByNumber(masters),bySiteDate=new Map(),sites=new Map(),lines=[];
 // What was received, before the driver filter (owner, 24 Nov 2026: a column to prove which sites send punches):
 // per site every punch day, those whose number is in no employee list, and those of other designations; and the
 // punch days that name no site and whose number is unknown, so no site can be given to them.
 let unplaced=0;
 for(const one of cardSites)if(one?.key&&!sites.has(one.key))sites.set(one.key,{key:one.key,site:one.site||siteLabel(one.key),punched:0,counted:0,toFix:0,noCard:0,received:0,unknown:0,notDriver:0});
 for(const card of listed){const key=card.siteKey+'|'+card.date;(bySiteDate.get(key)||bySiteDate.set(key,[]).get(key)).push(card);}
 for(const day of days){
  const number=employeeNumber(day.caliberCode);
  if(!number||!day.date)continue;
  const home=(byNumber.get(number)||[]).map(row=>siteOfRecord(row.record_data)).find(Boolean)||'';
  const siteKey=canonicalSiteName(text(day.site))||home;
  if(!siteKey){unplaced++;continue;}
  const person=personAt(byNumber,number,siteKey);
  const cardsHere=bySiteDate.get(siteKey+'|'+day.date)||[];
  const label=sites.get(siteKey)?.site||cardsHere[0]?.site||siteLabel(text(day.site)||siteKey)||text(day.site)||siteKey;
  if(!allowed(label))continue;
  if(!sites.has(siteKey))sites.set(siteKey,{key:siteKey,site:label,punched:0,counted:0,toFix:0,noCard:0,received:0,unknown:0,notDriver:0});
  const site=sites.get(siteKey);site.received++;
  if(!person){site.unknown++;continue;}
  // Drivers and operators only: helpers, mechanics and staff keep no trip card.
  if(!drivesOrOperates({designation:person.designation})){site.notDriver++;continue;}
  site.punched++;
  const line={id:number+'|'+day.date+'|'+siteKey,number,rowId:person.rowId,caliberId:person.caliberId,name:person.name,designation:person.designation,
   date:day.date,siteKey,site:label,inTime:text(day.inTime),outTime:text(day.outTime),source:text(day.source),shift:'—',ownCard:false,cards:[],countedCards:[]};
  // Every punched person has a line (owner, 24 Nov 2026: "make it drill down for all"): counted, to fix or no card.
  const counted=standing instanceof Map?standing.get(number+'|'+day.date):standing.has(number+'|'+day.date)?[]:null;
  if(counted){
   site.counted++;
   const shifts=[...new Set(counted.map(card=>card.shift||'—'))];
   lines.push({...line,status:'counted',countedCards:counted,shift:shifts.length===1?shifts[0]:'—'});
   continue;
  }
  if(!cardsHere.length){site.noCard++;lines.push({...line,status:'noCard'});continue;}
  site.toFix++;
  const own=cardsHere.filter(card=>employeeNumber(card.savedId)===number);
  const cards=[...own,...cardsHere.filter(card=>!own.includes(card))].map(card=>({...card,own:own.includes(card)}));
  const shifts=[...new Set((own.length?own:cardsHere).map(card=>card.shift||'—'))];
  lines.push({...line,status:'toFix',shift:shifts.length===1?shifts[0]:'—',ownCard:own.length>0,cards});
 }
 lines.sort((a,b)=>a.date.localeCompare(b.date)||a.site.localeCompare(b.site)||Number(b.ownCard)-Number(a.ownCard)||a.name.localeCompare(b.name));
 return {lines,unplaced,sites:[...sites.values()].sort((a,b)=>b.toFix-a.toFix||b.punched-a.punched||b.received-a.received||a.site.localeCompare(b.site))};
}

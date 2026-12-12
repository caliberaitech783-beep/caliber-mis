// C-Dir against HR Pulse (owner, 5 Dec 2026: "C-Dir should now be connected to employee master with HR only").
// Stage 1 of that work: a comparison that changes nothing. It tells how far C-Dir's own hand-kept people are from the
// people HR Pulse holds, before C-Dir is switched to read HR Pulse's people and its edit buttons are removed.
//
// The HR Pulse side is Employee Master as Pulse-II holds it: HR Pulse's lines are copied into it every minute
// (shared/hr-employee-changes.mjs): name, site, department, designation, category, reports-to and mobile. A person
// counts as held by HR Pulse when the line is on HR's list (hrListed true) and not marked LEFT. Nothing here reads the
// old ERP lists.
//
// A person is found by the number of the Employee ID (CMPL123 = CMLL123 = 123).
//   matched      on HR Pulse's list, every compared field the same
//   different    on HR Pulse's list, at least one field differs; a field HR Pulse holds blank is listed apart ("HR blank"),
//                because after the switch HR Pulse's value is shown
//   onlyCdir     a working person of C-Dir that HR Pulse does not hold, with why
//   onlyHr       a working person of HR Pulse that C-Dir has no line for
//   vacant       C-Dir's empty posts (HR Pulse has no record of a post)
//   resigned     C-Dir lines marked RESIGNED; one whom HR Pulse still holds as working is listed under different (Status)
// Server: server/routes/cdir-hr-compare.mjs. Screen: src/cdir-hr-compare.jsx (Masters › Employee Master).
import {idLabel} from './trial-id.mjs';
import {employeeNumber,recordNumber} from './hr-employee-master.mjs';
import {canonicalSiteName} from './site-location.mjs';
import {CDIR_MASTERS} from './cdir-masters.mjs';

export const CDIR_HR_FIELDS=Object.freeze([['name','Name'],['site','Site'],['department','Department'],['designation','Designation'],['category','Category'],['reportingTo','Reports to'],['mobile','Mobile']]);
export const CDIR_HR_GROUPS=Object.freeze([['matched','Same in both'],['different','Different'],['onlyCdir','Only in C-Dir'],['onlyHr','Only in HR Pulse'],['vacant','Vacant posts'],['resigned','Resigned in C-Dir']]);
export const ONLY_CDIR_REASONS=Object.freeze({noId:'No Emp ID in C-Dir',notInMaster:'Not in Employee Master',left:'HR Pulse marks LEFT',notListed:'Not on HR Pulse list'});

const text=value=>value===null||value===undefined?'':String(value).trim();
const caps=value=>text(value).replace(/\s+/g,' ').toUpperCase();
const letters=value=>caps(value).replace(/[^A-Z0-9]+/g,' ').trim();
const phone=value=>text(value).replace(/\D/g,'').slice(-10);
const site=value=>canonicalSiteName(value)||letters(value).toLowerCase();
const same={name:(a,b)=>letters(a)===letters(b),site:(a,b)=>site(a)===site(b),department:(a,b)=>letters(a)===letters(b),designation:(a,b)=>letters(a)===letters(b),
 category:(a,b)=>letters(a)===letters(b),reportingTo:(a,b)=>letters(a)===letters(b),mobile:(a,b)=>phone(a)===phone(b)};

// What HR Pulse holds for a person, read from the Employee Master line.
export const hrSide=(record={})=>({name:text(record.name||record.employee),site:text(record.site||record.currentLocation||record.location),
 department:text(record.currentDepartmentName||record.departmentName),designation:text(record.currentDesignationName||record.designationName),
 category:text(record.hrCategory),reportingTo:text(record.hrReportingTo),mobile:text(record.hrContact)});
export const hrWorking=record=>record?.hrListed===true&&record?.hrLeft!==true;
const statusOf=line=>caps(line?.status)||'ACTIVE';

// employees, contacts: the records of the C-Dir Employee and Contact masters. master: the Employee Master records.
// → {summary,fields,sites,matched,different,onlyCdir,onlyHr}
export function compareCdirWithHr({employees=[],contacts=[],master=[]}={}){
 const byNumber=new Map();
 for(const record of master){const number=recordNumber(record);if(!number)continue;(byNumber.get(number)||byNumber.set(number,[]).get(number)).push(record);}
 const contactById=new Map(),contactByName=new Map();
 for(const contact of contacts){const number=employeeNumber(contact?.empId);if(number)contactById.set(number,contact);if(letters(contact?.name))contactByName.set(letters(contact.name),contact);}
 const fields=Object.fromEntries(CDIR_HR_FIELDS.map(([key])=>[key,{different:0,hrBlank:0}]));
 const sites=new Map(),count=(name,group)=>{const key=text(name)||'(no site)';const line=sites.get(key)||sites.set(key,{site:key,matched:0,different:0,onlyCdir:0,onlyHr:0,vacant:0,resigned:0}).get(key);line[group]++;};
 const matched=[],different=[],onlyCdir=[],onlyHr=[],seen=new Set(),ids=new Map();
 let vacant=0,resigned=0;
 for(const line of employees){
  const status=statusOf(line),number=employeeNumber(line?.empId),held=number?(byNumber.get(number)||[]):[];
  if(status==='VACANT'){vacant++;count(line.site,'vacant');continue;}
  if(number){seen.add(number);ids.set(number,(ids.get(number)||0)+1);}
  const working=held.find(hrWorking);
  const person={empId:text(line.empId),name:text(line.name),site:text(line.site),department:text(line.department),designation:text(line.designation),category:text(line.category)};
  if(status==='RESIGNED'){
   resigned++;count(line.site,'resigned');
   if(working){different.push({...person,differences:[{field:'status',label:'Status',cdir:'RESIGNED',hr:'Working',hrBlank:false}]});count(line.site,'different');}
   continue;
  }
  if(!working){
   const why=!number?ONLY_CDIR_REASONS.noId:!held.length?ONLY_CDIR_REASONS.notInMaster:held.some(record=>record.hrLeft===true)?ONLY_CDIR_REASONS.left:ONLY_CDIR_REASONS.notListed;
   onlyCdir.push({...person,why});count(line.site,'onlyCdir');continue;
  }
  const contact=contactById.get(number)||contactByName.get(letters(line.name))||{};
  const cdir={...person,reportingTo:text(line.reportingTo),mobile:text(contact.contact)},hr=hrSide(working),differences=[];
  for(const [key,label] of CDIR_HR_FIELDS){
   if(same[key](cdir[key],hr[key]))continue;
   const hrBlank=!text(hr[key]);
   fields[key][hrBlank?'hrBlank':'different']++;
   differences.push({field:key,label,cdir:cdir[key],hr:hr[key],hrBlank});
  }
  if(differences.length){different.push({...person,differences});count(line.site,'different');}
  else{matched.push(person);count(line.site,'matched');}
 }
 for(const [number,records] of byNumber){
  if(seen.has(number))continue;
  const working=records.find(hrWorking);
  if(!working)continue;
  const hr=hrSide(working);
  onlyHr.push({empId:text(working.caliberId||working.employeeId)||idLabel('CMPL',number),name:hr.name,site:hr.site,department:hr.department,designation:hr.designation,category:hr.category});
  count(hr.site,'onlyHr');
 }
 const byCategory={};
 for(const person of onlyHr){const key=person.category||'(no category)';byCategory[key]=(byCategory[key]||0)+1;}
 return {
  summary:{cdirLines:employees.length,cdirPeople:employees.length-vacant-resigned,hrPeople:[...byNumber.values()].filter(records=>records.some(hrWorking)).length,
   matched:matched.length,different:different.length,onlyCdir:onlyCdir.length,onlyHr:onlyHr.length,vacant,resigned,
   repeatedIds:[...ids.values()].filter(times=>times>1).length,
   onlyCdirWhy:Object.fromEntries(Object.values(ONLY_CDIR_REASONS).map(why=>[why,onlyCdir.filter(person=>person.why===why).length])),onlyHrByCategory:byCategory},
  fields,sites:[...sites.values()].sort((a,b)=>a.site.localeCompare(b.site,'en-IN')),matched,different,onlyCdir,onlyHr};
}
// The second C-Dir sub-tab (owner, 5 Dec 2026: one sub-tab with C-Dir's own category A, B … people, one with every
// working person HR Pulse holds). A person is one Employee ID number. A site HR Pulse spells several ways (JAYANT OB,
// Jayant OB, Jayant OC) is one site, named as C-Dir names it when C-Dir has that site, else by its most used spelling.
// "Reports to" in HR Pulse is an Employee ID: the name is put before it when that person is in Employee Master.
// master: Employee Master records. siteLabels: C-Dir's site names. → {people,sites,categories}
export function cdirHrPeople({master=[],siteLabels=[]}={}){
 const names=new Map(),byNumber=new Map();
 for(const record of master){
  const number=recordNumber(record);if(!number)continue;
  if(!names.has(number)&&text(record.name||record.employee))names.set(number,text(record.name||record.employee));
  if(hrWorking(record)&&!byNumber.has(number))byNumber.set(number,record);
 }
 const cdirLabel=new Map(siteLabels.map(label=>[site(label),text(label)]).filter(([key])=>key));
 const spellings=new Map(),people=[];
 for(const [number,record] of byNumber){
  const hr=hrSide(record),siteKey=site(hr.site)||'(no site)',boss=employeeNumber(hr.reportingTo);
  const counts=spellings.get(siteKey)||spellings.set(siteKey,new Map()).get(siteKey);
  counts.set(hr.site,(counts.get(hr.site)||0)+1);
  people.push({empId:text(record.caliberId||record.employeeId)||'CMPL'+number,name:hr.name,siteKey,department:hr.department,designation:hr.designation,
   category:caps(hr.category),reportingTo:boss&&names.has(boss)?`${names.get(boss)} (${hr.reportingTo})`:hr.reportingTo,mobile:hr.mobile});
 }
 const label=key=>cdirLabel.get(key)||[...(spellings.get(key)||[])].sort((a,b)=>b[1]-a[1])[0]?.[0]||key;
 const sites=[...spellings.keys()].map(key=>({key,label:label(key),people:0}));
 const siteByKey=new Map(sites.map(line=>[line.key,line]));
 const categories=new Map();
 for(const person of people){
  const line=siteByKey.get(person.siteKey);line.people++;person.site=line.label;
  const category=person.category||'(no category)';categories.set(category,(categories.get(category)||0)+1);
 }
 people.sort((a,b)=>a.site.localeCompare(b.site,'en-IN')||a.name.localeCompare(b.name,'en-IN'));
 return {people,sites:sites.sort((a,b)=>a.label.localeCompare(b.label,'en-IN')),
  categories:[...categories].map(([category,count])=>({category,people:count})).sort((a,b)=>b.people-a.people||a.category.localeCompare(b.category))};
}
export const CDIR_COMPARE_MASTERS=Object.freeze([CDIR_MASTERS.employee,CDIR_MASTERS.contact]);

// The people a kept week of the attendance register depends on (owner, 6 Dec 2026: "make the month read faster also").
//
// Measured on live that day: a month of every site took 57 to 85 s whenever the Employee master had changed since its
// weeks were built, 41 s of it building the five weeks again. HR Pulse's minute copy changes a name, a designation or an
// ID of somebody several times an hour (four times in 40 minutes that morning), and the whole Employee master was part of
// every week's key, so each such edit threw away every kept week of every date and every site.
//
// A week reads the Employee master in one way only: it asks which person a card, a second operator or a zero-trip entry
// names (identityIndex in manpower-report.mjs), by the saved Employee ID and Caliber ID, and reads of the answer the
// error, or the Employee ID, name, Caliber code, designation and identity key. So a week built before an edit is the
// week a build would give now for as long as everybody it can ask for is answered the same. That is what is kept:
//  - the week's questions (weekPeople): the driver of every card, every second operator and every zero-trip entry of the
//    cards and entries the week is built from. They come from the cards and entries alone, never from the masters;
//  - the answers to them, as one mark (peopleDigest), which is part of the week's key.
// An edit that changes one of those answers (a name, a designation, an ID that a second line now holds too, so the card is
// "ambiguous") gives another key, and the week is built again. An edit of anybody else leaves the key as it was.
//
// The build gets only what the mark holds of a person (narrowPerson), so it cannot read anything the key does not cover,
// and a question it asks outside its list is noted (trace.outside): such a week is kept by the whole lists, as before.
import {createHash} from 'node:crypto';
import {identityIndex} from './manpower-report.mjs';

// What a build reads of the person a card names.
export const PERSON_FIELDS=['employeeId','name','caliberCode','designation','identityKey'];
// One question: the saved Employee ID as text (the index looks a line up by it as text) and the saved Caliber ID.
export const personQuestion=(employeeId,caliberId)=>JSON.stringify([String(employeeId),caliberId??null]);
const asked=question=>{const [employeeId,caliberId]=JSON.parse(question);return {employeeId,caliberId};};
export const narrowPerson=person=>person?.error?{error:person.error}:Object.fromEntries(PERSON_FIELDS.map(field=>[field,person?.[field]??null]));

// Every question a build of these cards and zero-trip entries can ask, once each, in one fixed order.
export function weekPeople(records=[],attendance=[]){
 const list=new Set();
 for(const record of records){
  const data=record?.data||{},split=data.operatorSplit;
  list.add(personQuestion(data.employeeId,data.caliberId));
  if(split?.secondOperatorId)list.add(personQuestion(split.secondOperatorId,split.secondOperatorCaliberId));
 }
 for(const entry of attendance)list.add(personQuestion(entry?.employee_id));
 return [...list].sort();
}
// The mark of the answers to the questions: each question with what the build would read of its answer.
export function peopleDigest(questions,resolve){
 const hash=createHash('sha256');
 for(const question of questions)hash.update(String(question)).update('\u0000').update(JSON.stringify(narrowPerson(resolve(asked(question))))).update('\u0000');
 return hash.digest('hex');
}
// The index a build of one week is given (buildManpowerReport identity). It fills trace: questions (the week's list),
// digest (the mark of their answers) and outside (true once the build asks a question that is not on the list).
export function tracedIdentity(trace,records,attendance,index=identityIndex){
 return employees=>{
  const resolve=index(employees),questions=weekPeople(records,attendance),known=new Set(questions);
  Object.assign(trace,{questions,digest:peopleDigest(questions,resolve),outside:false});
  return data=>{
   if(!known.has(personQuestion(data?.employeeId,data?.caliberId)))trace.outside=true;
   return narrowPerson(resolve(data));
  };
 };
}
// The marks of several weeks' questions against the masters as they are now (lists: each a week's questions).
export const peopleDigests=(employees,lists)=>{const resolve=identityIndex(employees||[]);return lists.map(questions=>peopleDigest(questions,resolve));};

// The index of the employee lists, kept between builds (29 Dec 2026). On live every people check and every week build made
// the index of every employee line again: 1.3 s each time, in a read that otherwise took its weeks from the kept ones.
// One index is kept per thread, for the masters text it was made from: the same text gives the same index. It is handed
// only to the two callers above, which read the answer through narrowPerson (a copy of the fields named in PERSON_FIELDS)
// and never hand the kept lines themselves to a build, so nothing a build does can change what the next one reads.
// mastersJson: the text the employees were unpacked from. Without it (masters handed over unpacked) nothing is kept.
const keptIndexStats={made:0,reused:0};
let keptIndex=null;
// Returns what a build takes as its index: employees => resolve. employees may be left out: the text is then unpacked
// here, and only when no index is kept for it.
export function keptIdentityIndex(mastersJson){
 if(typeof mastersJson!=='string'||!mastersJson)return identityIndex;
 return employees=>{
  if(keptIndex?.text===mastersJson){keptIndexStats.reused++;return keptIndex.resolve;}
  const resolve=identityIndex(employees??JSON.parse(mastersJson).employees??[]);
  keptIndex={text:mastersJson,resolve};keptIndexStats.made++;
  return resolve;
 };
}
export const keptIdentityIndexStats=()=>({...keptIndexStats});
export const dropKeptIdentityIndex=()=>{keptIndex=null;};

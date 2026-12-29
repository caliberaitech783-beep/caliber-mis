// Owner, 6 Dec 2026: "make the month read faster also". A kept week of the attendance register is keyed by the people it
// names (server/rules/attendance-week-people.mjs), not by the whole employee lists, so an edit of anybody else in
// Employee Master no longer has every week of every date built again. These tests hold the one thing that makes it safe:
// a kept week is used again only when a build now would give the same week, line for line.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildManpowerReport,identityIndex,manpowerFilters} from '../server/rules/manpower-report.mjs';
import {buildAttendanceWeek,attendanceWeekJson,attendancePeopleMarks,trimAttendanceWeek} from '../server/rules/attendance-read.mjs';
import {weekPeople,peopleDigest,tracedIdentity,narrowPerson,personQuestion,PERSON_FIELDS} from '../server/rules/attendance-week-people.mjs';
import {registerManpowerReports,createKeptMasters,MASTERS_MARK_SQL,MASTERS_KEY_SQL,REPORT_EMPLOYEE_FIELDS,REPORT_ASSET_FIELDS} from '../server/routes/manpower-report-api.mjs';
import {createTextCache} from '../server/services/attendance-answer-cache.mjs';
import {buildReportInWorker} from '../server/services/report-build-pool.mjs';
import {packJson} from '../server/rules/packed-json.mjs';
import {attendanceReadTimes} from '../server/services/attendance-read-times.mjs';

const site='Sasti OC';
const shifts=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']].map(([shiftCode,startTime,endTime],i)=>({id:String(31+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'}));
const assets=[{id:'1',door:'V1',site,category:'Vehicle',group:'Tipper',make:'Volvo',model:'FMX'},{id:'2',door:'E1',site,category:'Equipment',group:'Excavator',make:'Volvo',model:'EC'},{id:'3',door:'DR-1',site,category:'Equipment',group:'Drill Machine',make:'Atlas',model:'D'}];
// Employee master, with a line of the ERP list for one of the same people and people no card names.
const people=()=>[
 {id:'21',sourceMaster:'Employee master',caliberId:'101',caliberCode:'CMLL101',name:'Driver One',designation:'Dumper Operator'},
 {id:'22',sourceMaster:'Employee master',caliberId:'102',caliberCode:'CMLL102',name:'Operator Two',designation:'Excavator Operator'},
 {id:'23',sourceMaster:'Employee master',caliberId:'103',caliberCode:'CMLL103',name:'Helper Three',designation:'Dumper Operator'},
 {id:'24',sourceMaster:'Employee master',caliberId:'104',caliberCode:'CMLL104',name:'Driller Four',designation:'Drill Operator'},
 {id:'25',sourceMaster:'ERP Employee master',erpEmployeeCode:'E-101',employeeCode:'101',empId:'101',employee:'Driver One',designationName:'Dumper Operator'},
 {id:'41',sourceMaster:'Employee master',caliberId:'501',caliberCode:'CMLL501',name:'Clerk Five',designation:'Clerk'},
 {id:'42',sourceMaster:'Employee master',caliberId:'502',caliberCode:'CMLL502',name:'Clerk Six',designation:'Clerk'},
];
function card(id,day,shift,patch={},extra={}){
 const data={bookDate:day,location:site,assetId:1,employeeId:21,caliberId:'101',employeeName:'Driver One',shiftId:30+shift,shiftName:'Shift '+['A','B','C'][shift-1],bookShiftCode:'S'+shift,masterShiftStart:shifts[shift-1].startTime,door:'V1',openingHmr:100,closingHmr:108,openingKmr:1000,closingKmr:1100,totalTrips:5,trips:[],...patch};
 return {id,book_no:'CARD-'+id,book_type:'vehicle',book_date:data.bookDate,site:data.location,asset_id:data.assetId,data,batches:[],revision:1,...extra};
}
// A week with every way a build asks for a person: a card's driver, a card saved by Caliber ID alone, a second operator,
// a drill card, a card whose ID is in no list, and a zero-trip entry.
const weekCards=()=>[
 card(1,'2026-11-03',1),
 card(2,'2026-11-03',2,{employeeId:undefined,caliberId:'CMLL102',employeeName:'Operator Two',assetId:2,door:'E1',operatorSplit:{secondOperatorId:23,secondOperatorCaliberId:'103'}},{book_type:'equipment'}),
 card(3,'2026-11-04',1,{employeeId:24,caliberId:'104',rigNo:'DR-1',operatorName:'Driller Four',machineOpening:500,machineClosing:506,assetId:3,door:undefined,employeeName:undefined,openingHmr:undefined,closingHmr:undefined},{book_type:'dlb'}),
 card(4,'2026-11-05',1,{employeeId:undefined,caliberId:'CMLL777',employeeName:'Nobody Known'}),
];
const entries=()=>[{date:'2026-11-05',site:'sasti ob',shift:'S2',employee_id:23,asset_id:null,reason:'Rain',remarks:'',recorded_by:'site.hr'}];
// Every shift of the site locked from 1 to 17 Nov.
const lockedBatches=()=>Array.from({length:17},(_,i)=>'2026-11-'+String(i+1).padStart(2,'0')).flatMap(day=>['S1','S2','S3'].map(shift=>{const k=[site,day,shift].join('|');return {id:k,name:'BATCH '+k,site,report_date:day,shift,stage:'closed',closed_at:day+'T23:00:00Z'};}));
const weekInput=(employees,patch={})=>({cards:weekCards(),masters:{assets,employees,shifts},attendance:entries(),batches:lockedBatches(),filters:manpowerFilters({from:'2026-11-01',to:'2026-11-07'}),scope:{sites:null},now:Date.parse('2026-11-30T10:00:00+05:30'),...patch});
const weekText=input=>JSON.stringify(trimAttendanceWeek(buildAttendanceWeek(input)));

test('a week asks the Employee master only for the people of its cards and entries, and reads only what its mark holds',()=>{
 const employees=people(),input=weekInput(employees);
 const questions=weekPeople(input.cards,input.attendance);
 assert.deepEqual(questions,[personQuestion(21,'101'),personQuestion(undefined,'CMLL102'),personQuestion(23,'103'),personQuestion(24,'104'),personQuestion(undefined,'CMLL777'),personQuestion(23)].sort(),'the driver of every card, the second operator and the zero-trip entry, once each');
 // The build with the index that notes its questions gives the week the plain build gives.
 const trace={},traced=weekText({...input,trace});
 assert.equal(traced,weekText(input));
 assert.deepEqual(trace.questions,questions);assert.equal(trace.outside,false,'the build asked for nobody outside the list');
 assert.equal(trace.digest,peopleDigest(questions,identityIndex(employees)));
 const week=JSON.parse(traced);
 assert.ok(week.otDuties.some(d=>d.employeeName==='Driver One')&&week.otDuties.some(d=>d.employeeName==='Operator Two')&&week.otDuties.some(d=>d.logBook==='DLB'),'the fixture has a VLB, an ELB and a DLB duty');
 assert.ok(week.attendanceEquipment.some(p=>p.employeeName==='Helper Three'),'the second operator and the zero-trip entry are present');
 assert.ok(week.exceptions.some(e=>/cannot be resolved/.test(e.reason)),'and a card whose ID is in no list');
 // What the build is handed of a person is exactly what the mark holds.
 const one=identityIndex(employees)({employeeId:21,caliberId:'101'});
 assert.deepEqual(Object.keys(narrowPerson(one)),PERSON_FIELDS);assert.deepEqual(narrowPerson({error:'x',name:'y'}),{error:'x'});
 // A question the list does not hold is noted, and the worker build then hands back no people.
 const outside={},index=tracedIdentity(outside,[],[])(employees);index({employeeId:21,caliberId:'101'});assert.equal(outside.outside,true);
 // The HR feed's week is built the same with the noting index.
 assert.equal(weekText({...input,hr:true,trace:{}}),weekText({...input,hr:true}));
});

// Edits of the employee lists: some of people the week names, some of people it does not.
const EDITS={
 'another person renamed':list=>{list.find(e=>e.id==='41').name='Clerk Renamed';},
 'another person\'s designation':list=>{list.find(e=>e.id==='42').designation='Lathe Operator';},
 'a new joiner':list=>{list.push({id:'60',sourceMaster:'Employee master',caliberId:'900',caliberCode:'CMLL900',name:'New Joiner',designation:'Helper'});},
 'another person removed':list=>{list.splice(list.findIndex(e=>e.id==='42'),1);},
 'a field the reports do not read':list=>{for(const e of list)e.hrCopiedAt='2026-12-06T09:00:00Z';},
 'the driver renamed':list=>{list.find(e=>e.id==='21').name='Driver Renamed';},
 'the driver becomes normal staff':list=>{list.find(e=>e.id==='21').designation='Lathe Operator';},
 'the second operator renamed':list=>{list.find(e=>e.id==='23').name='Helper Renamed';},
 'the drill operator\'s Caliber code':list=>{list.find(e=>e.id==='24').caliberCode='CMPL104';},
 'the driver\'s ID given to a second line':list=>{list.push({id:'61',sourceMaster:'Employee master',caliberId:'101',caliberCode:'CMLL9101',name:'Other Man',designation:'Helper'});},
 'the unknown ID joins':list=>{list.push({id:'62',sourceMaster:'Employee master',caliberId:'777',caliberCode:'CMLL777',name:'Nobody Known',designation:'Dumper Operator'});},
 'the operator leaves the lists':list=>{list.splice(list.findIndex(e=>e.id==='22'),1);},
 'the ERP line of the driver renamed':list=>{list.find(e=>e.id==='25').employee='Driver 1';},
};
const NAMED=['the driver renamed','the driver becomes normal staff','the second operator renamed','the driver\'s ID given to a second line','the unknown ID joins','the operator leaves the lists'];
test('the mark of a week\'s people moves with every edit that changes the week, and stays for an edit of anybody else',()=>{
 const before=people(),input=weekInput(before),questions=weekPeople(input.cards,input.attendance);
 const mark=list=>peopleDigest(questions,identityIndex(list)),built=list=>weekText(weekInput(list));
 const was={mark:mark(before),week:built(before)},seen={same:0,moved:0};
 const check=(name,list)=>{
  const now={mark:mark(list),week:built(list)};
  // The rule itself: the same mark is always the same week. (A moved mark may still be the same week: that only builds.)
  if(now.mark===was.mark)assert.equal(now.week,was.week,name+': the mark stayed, so the kept week must be the week built now');
  if(now.week!==was.week)assert.notEqual(now.mark,was.mark,name+': the week changed, so its mark must move');
  seen[now.mark===was.mark?'same':'moved']++;return now;
 };
 for(const [name,edit] of Object.entries(EDITS)){
  const list=people();edit(list);const now=check(name,list);
  if(NAMED.includes(name)){assert.notEqual(now.week,was.week,name+' changes the week');assert.notEqual(now.mark,was.mark,name);}
  if(/another person|new joiner|do not read/.test(name)){assert.equal(now.mark,was.mark,name+' leaves the week kept');assert.equal(now.week,was.week,name);}
 }
 // Many edits at once, picked by a fixed sequence: the rule holds for every mix of them.
 let seed=7;const next=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
 const names=Object.keys(EDITS).filter(name=>!/removed|leaves/.test(name));
 for(let round=0;round<120;round++){
  const list=people(),picked=names.filter(()=>next()<0.2);
  for(const name of picked)EDITS[name](list);
  check(picked.join(' + ')||'no edit',list);
 }
 assert.ok(seen.same>20&&seen.moved>20,'both ways were met: '+JSON.stringify(seen));
});

test('the worker build hands back the week with its people, and the marks are worked out again from kept questions',async()=>{
 const employees=people(),{masters,...rest}=weekInput(employees),mastersJson=JSON.stringify(masters);
 const plain=await buildReportInWorker('attendance-week',{...rest,mastersJson});
 assert.equal(typeof plain,'string','without people the build hands back the text alone, as before');
 const built=await buildReportInWorker('attendance-week',{...rest,mastersJson,people:true});
 assert.equal(built.json,plain);assert.match(built.people.digest,/^[0-9a-f]{64}$/);
 assert.deepEqual(JSON.parse(built.people.questions),weekPeople(rest.cards,rest.attendance));
 // The questions as text, and packed as they come back from the database.
 const marks=await buildReportInWorker('attendance-people',{mastersJson,lists:[built.people.questions,packJson(built.people.questions)]});
 assert.deepEqual(marks,[built.people.digest,built.people.digest]);
 const renamed=people();renamed.find(e=>e.id==='21').name='Driver Renamed';
 assert.notEqual(attendancePeopleMarks({masters:{employees:renamed},lists:[built.people.questions]})[0],built.people.digest);
 assert.equal(attendanceWeekJson({...rest,masters}),plain);
});

test('the masters key comes in two parts: the employee lists, and the Equipment and Shift masters',async()=>{
 const md5=text=>createHash('md5').update(text).digest('hex');
 let lists={'Employee master':'e1','ERP Employee master':'r1','Equipment master':'q1','Shift Master':'s1'},mark=0,hashes=true;
 const client={async query(sql){
  if(sql===MASTERS_MARK_SQL)return {rows:[{n:7,mark:'m'+(++mark)}]};
  if(sql===MASTERS_KEY_SQL)return {rows:hashes?Object.entries(lists).map(([master_name,value])=>({master_name,hash:md5(value)})):[]};
  return {rows:[]};}};
 const keep=createKeptMasters({read:async()=>({shifts:[],mastersJson:JSON.stringify(lists)})});
 const first=await keep(client);
 assert.match(first.peopleKey,/^[0-9a-f]{64}$/);assert.match(first.restKey,/^[0-9a-f]{64}$/);assert.notEqual(first.peopleKey,first.restKey);
 lists={...lists,'Employee master':'e2'};const edited=await keep(client);
 assert.notEqual(edited.peopleKey,first.peopleKey,'an employee edit moves the people key');assert.equal(edited.restKey,first.restKey,'and not the other');assert.notEqual(edited.mastersKey,first.mastersKey);
 lists={...lists,'ERP Employee master':'r2'};assert.notEqual((await keep(client)).peopleKey,edited.peopleKey,'every employee list counts');
 const erp=await keep(client);lists={...lists,'Shift Master':'s2'};const shifted=await keep(client);
 assert.equal(shifted.peopleKey,erp.peopleKey);assert.notEqual(shifted.restKey,erp.restKey,'a Shift Master edit moves the other key');
 lists={...lists,'Equipment master':'q2'};assert.notEqual((await keep(client)).restKey,shifted.restKey);
 // A database that gives no list hashes: no part keys, so a week is keyed by the whole masters as before.
 hashes=false;const whole=await createKeptMasters({read:async()=>({shifts:[],mastersJson:'{}'})})(client);
 assert.equal(whole.peopleKey,undefined);assert.equal(whole.restKey,undefined);assert.match(whole.mastersKey,/^[0-9a-f]{64}$/);
});

// The register read against a made-up database that answers the masters' mark and list hashes as PostgreSQL does: the
// mark moves with any edit of a line, a list's hash only with an edit of a field the reports read.
const fieldHash=(list,fields)=>createHash('md5').update(list.map(line=>line.id+':'+fields.map(f=>JSON.stringify(line[f])??'').join('\u001f')).join('\n')).digest('hex');
function harness(world,{answerCache=createTextCache(),today='2026-11-30',scope={sites:null},more={}}={}){
 // failing: a task named here is refused once, as a worker that was lost. stalled: a task named here never answers, once.
 // hold(task): the next build of that task waits until the function given back is called.
 const handlers={},builds=[],failing=new Set(),stalled=new Set(),held=new Map();
 const hold=task=>{let release;held.set(task,new Promise(resolve=>{release=resolve;}));return release;};
 const slim=(c,fields)=>({...c,data:Object.fromEntries(Object.entries(c.data).filter(([k])=>fields.includes(k)))});
 const client={async query(sql,args){
  const cards=world.cards;
  if(sql===MASTERS_MARK_SQL)return {rows:[{n:world.employees.length+world.assets.length+shifts.length,mark:createHash('md5').update(JSON.stringify([world.employees,world.assets])).digest('hex')}]};
  if(sql===MASTERS_KEY_SQL){
   const by=new Map();for(const e of world.employees){if(!by.has(e.sourceMaster))by.set(e.sourceMaster,[]);by.get(e.sourceMaster).push(e);}
   return {rows:[...[...by].map(([master_name,list])=>({master_name,hash:fieldHash(list,REPORT_EMPLOYEE_FIELDS)})),{master_name:'Equipment master',hash:fieldHash(world.assets,REPORT_ASSET_FIELDS)},{master_name:'Shift Master',hash:fieldHash(shifts,Object.keys(shifts[0]))}]};
  }
  if(sql.includes('FROM mis_shift_attendance'))return {rows:world.entries.filter(r=>r.date>=args[0]&&r.date<=args[1])};
  if(sql.includes('GROUP BY c.site,c.book_date')){const out=new Map();for(const c of cards){if(!args[0].some((name,i)=>name===c.site&&args[1][i]===c.book_date))continue;const k=c.site+'|'+c.book_date;if(!out.has(k))out.set(k,{site:c.site,date:c.book_date,list:[]});out.get(k).list.push(slim(c,args[4]));}return {rows:[...out.values()].map(d=>({site:d.site,date:d.date,n:d.list.length,cards:JSON.stringify(d.list.sort((a,b)=>Number(a.id)-Number(b.id)))}))};}
  if(sql.startsWith('SELECT DISTINCT site'))return {rows:[{site}]};
  if(sql.includes('GROUP BY site,book_date')){const [from,to,sites]=args,out=new Map();for(const c of cards){if(c.book_date<from||c.book_date>to||sites&&!sites.includes(c.site))continue;const k=c.site+'|'+c.book_date,row=out.get(k)||{site:c.site,date:c.book_date,n:0,ids:0,revs:0};row.n++;row.ids+=Number(c.id);row.revs+=Number(c.revision||1);out.set(k,row);}return {rows:[...out.values()].map(r=>({...r,ids:String(r.ids),revs:String(r.revs)}))};}
  if(sql.includes('AS cards_json'))return {rows:[{card_count:cards.length,cards_json:JSON.stringify(cards.map(c=>slim(c,args[3])))}]};
  if(sql.includes('json_agg(c ORDER BY')){const day=cards.filter(c=>args[0].some((name,i)=>name===c.site&&args[1][i]===c.book_date));return {rows:[{n:day.length,cards:JSON.stringify(day)}]};}
  if(sql.startsWith("SELECT json_build_object('assets'"))return {rows:[{masters:JSON.stringify({assets:world.assets,employees:world.employees,shifts})}]};
  if(sql.startsWith('SELECT id,record_data FROM master_records'))return {rows:shifts.map(record_data=>({id:record_data.id,record_data}))};
  if(sql.includes('SELECT l.id')&&sql.includes('unnest('))return {rows:cards.filter(c=>args[0].some((name,i)=>name===c.site&&args[1][i]===c.book_date))};
  if(sql.includes('SELECT l.id'))return {rows:Array.isArray(args?.[3])?cards.map(c=>slim(c,args[3])):cards};
  if(sql.includes('FROM mis_vlb_batches'))return {rows:lockedBatches()};
  return {rows:[]};
 },release(){}};
 const api=registerManpowerReports({get(path,...steps){handlers[path]=steps.at(-1);}},{pool:{connect:async()=>client},protect:[],ensureBooks:async()=>{},today:()=>today,answerCache,keep:false,readPunches:async()=>[],...more,
  buildInWorker:(task,input)=>{
   builds.push(task);if(stalled.delete(task))return new Promise(()=>{});
   const gate=held.get(task);if(gate){held.delete(task);return gate.then(()=>buildReportInWorker(task,input));}
   return failing.delete(task)?Promise.reject(new Error('worker lost')):buildReportInWorker(task,input);}});
 const read=async(range={from:'2026-11-01',to:'2026-11-16'})=>{
  let result,status=200;
  await handlers['/api/reports/manpower/attendance']({query:range,logBookScope:scope},{set(){return this;},status(code){status=code;return this;},type(){return this;},send(text){result=JSON.parse(text);},json(value){result=value;}},error=>{throw error;});
  assert.equal(status,200,JSON.stringify(result));return {...result,generatedAt:''};
 };
 return {builds,read,api,failing,stalled,hold,since:from=>builds.slice(from)};
}
const world=()=>({employees:people(),assets:assets.map(a=>({...a})),entries:entries(),cards:[...weekCards(),card(5,'2026-11-10',1,{employeeId:22,caliberId:'102',employeeName:'Operator Two'}),card(6,'2026-11-16',2)]});
// The same world read by a server that keeps nothing.
const freshRead=state=>harness(state,{answerCache:null}).read();

test('an edit of somebody the weeks do not name builds no week; an edit of a named person builds only the weeks that name them',async()=>{
 const state=world(),h=harness(state);
 const first=await h.read();
 assert.deepEqual(h.builds,['attendance-week','attendance-week','attendance-week','attendance-answer'],'the first read builds its three weeks');
 assert.ok(first.otDuties.some(d=>d.employeeName==='Driver One'&&d.date==='2026-11-16'));
 assert.deepEqual(await h.read(),first);assert.equal(h.builds.length,4,'a repeat is the kept answer');
 // HR Pulse's minute copy touches a clerk, adds a joiner and stamps every line: nobody a card names.
 let at=h.builds.length;
 state.employees.find(e=>e.id==='41').name='Clerk Renamed';state.employees.push({id:'60',sourceMaster:'Employee master',caliberId:'900',caliberCode:'CMLL900',name:'New Joiner',designation:'Helper'});
 for(const e of state.employees)e.hrCopiedAt='2026-12-06T09:00:00Z';
 const unrelated=await h.read();
 assert.deepEqual(h.since(at),['attendance-people'],'the marks are worked out once against the new lists; no week and no answer is built');
 assert.deepEqual(unrelated,first);assert.deepEqual(unrelated,await freshRead(state),'the same as a read with nothing kept');
 assert.deepEqual(h.api.kept.people(),{checked:3,same:3,moved:0,outside:0,failed:0});
 at=h.builds.length;assert.deepEqual(await h.read(),first);assert.deepEqual(h.since(at),[],'the marks are remembered while the lists stay the same');
 // The operator of 3 and 10 Nov is renamed: those two weeks are built again, the week of 15-16 Nov is not.
 at=h.builds.length;state.employees.find(e=>e.id==='22').name='Operator Renamed';
 const renamed=await h.read();
 assert.deepEqual(h.since(at),['attendance-people','attendance-week','attendance-week','attendance-answer']);
 assert.ok(renamed.otDuties.some(d=>d.employeeName==='Operator Renamed'&&d.date==='2026-11-10')&&!JSON.stringify(renamed).includes('Operator Two'),'the new name shows');
 assert.deepEqual(renamed,await freshRead(state));
 // The driver's ID is given to a second line: his cards are ambiguous now, in every week that holds one.
 at=h.builds.length;state.employees.push({id:'61',sourceMaster:'Employee master',caliberId:'101',caliberCode:'CMLL9101',name:'Other Man',designation:'Helper'});
 const ambiguous=await h.read();
 assert.deepEqual(h.since(at),['attendance-people','attendance-week','attendance-week','attendance-answer'],'1-7 and 15-16 Nov name him; 8-14 Nov does not');
 assert.ok(ambiguous.exceptions.some(e=>/ambiguous/.test(e.reason)));assert.deepEqual(ambiguous,await freshRead(state));
 // The zero-trip entry's person becomes normal staff: only the week of the entry.
 at=h.builds.length;state.employees.find(e=>e.id==='23').designation='Lathe Operator';
 const staff=await h.read();
 assert.deepEqual(h.since(at),['attendance-people','attendance-week','attendance-answer']);assert.deepEqual(staff,await freshRead(state));
 // An Equipment master edit is not about people: every week is built again, as before.
 at=h.builds.length;state.assets[0].group='Water Tanker';
 const machine=await h.read();
 assert.deepEqual(h.since(at),['attendance-week','attendance-week','attendance-week','attendance-answer']);assert.deepEqual(machine,await freshRead(state));
 // A card saved for somebody new to the week: the week's questions change with its cards, so it is built again.
 at=h.builds.length;state.cards.push(card(7,'2026-11-11',2,{employeeId:24,caliberId:'104',employeeName:'Driller Four'}));
 const added=await h.read();
 assert.deepEqual(h.since(at),['attendance-week','attendance-answer']);assert.deepEqual(added,await freshRead(state));
 at=h.builds.length;state.employees.find(e=>e.id==='24').name='Driller Renamed';
 const driller=await h.read();
 assert.deepEqual(h.since(at),['attendance-people','attendance-week','attendance-week','attendance-answer'],'his drill card of 4 Nov and the new card of 11 Nov');
 assert.deepEqual(driller,await freshRead(state));
});

test('a people check that fails never fails the read: its weeks are built, and the next check works again',async()=>{
 const state=world(),h=harness(state);
 const first=await h.read();let at=h.builds.length;
 state.employees.find(e=>e.id==='41').name='Clerk Renamed';h.failing.add('attendance-people');
 assert.deepEqual(await h.read(),first,'the read is answered, and right');
 assert.deepEqual(h.since(at),['attendance-people','attendance-week','attendance-week','attendance-week','attendance-answer'],'the weeks are built as weeks with no list kept');
 assert.deepEqual(h.api.kept.people(),{checked:0,same:0,moved:0,outside:0,failed:3});
 at=h.builds.length;state.employees.find(e=>e.id==='41').name='Clerk Renamed Again';
 assert.deepEqual(await h.read(),first);assert.deepEqual(h.since(at),['attendance-people'],'the lists kept again are checked, and nothing is built');
 assert.deepEqual(h.api.kept.people(),{checked:3,same:3,moved:0,outside:0,failed:3});
});

test('a login of one site, the Site Sheet read and a database without list hashes',async()=>{
 // A site login keeps its own weeks by its own people.
 const state=world(),mine=harness(state,{scope:{sites:['sasti ob']}});
 const first=await mine.read();let at=mine.builds.length;
 state.employees.find(e=>e.id==='42').designation='Supervisor';
 assert.deepEqual(await mine.read(),first);assert.deepEqual(mine.since(at),['attendance-people']);
 // Site Sheet vs Trip Card reads the same weeks: after an edit of somebody else only its own answer is put together.
 const sheet={site,from:'2026-11-01',to:'2026-11-16',ids:['101','102']};
 const duties=async h=>{let out;await h.api.sheetDuties({body:sheet,logBookScope:{sites:null}},{set(){return this;},status(){return this;},type(){return this;},send(text){out=JSON.parse(text);},json(value){out=value;}},error=>{throw error;});return {...out,generatedAt:''};};
 const all=harness(state);await all.read();at=all.builds.length;
 state.employees.find(e=>e.id==='41').designation='Storekeeper';
 const cut=await duties(all);
 assert.deepEqual(all.since(at),['attendance-people','attendance-answer'],'the month\'s weeks are not built again for the sheet');
 assert.deepEqual(cut,await duties(harness(state,{answerCache:null})));
 // Without list hashes (or with REPORT_PREBUILD=0) a week is keyed by the whole masters: any edit builds every week, as before.
 for(const more of [{prebuild:false},{keptMasters:createKeptMasters({narrow:false})}]){
  const plainState=world(),plain=harness(plainState,{more});
  const before=await plain.read();at=plain.builds.length;
  plainState.employees.find(e=>e.id==='41').name='Clerk Renamed';
  assert.deepEqual(await plain.read(),before);
  assert.deepEqual(plain.since(at),['attendance-week','attendance-week','attendance-week','attendance-answer']);
 }
});

// 6 Dec 2026 (owner: "Same read asked twice is built once", "Yes, build all"). The lane shares one read between identical
// requests; two different requests that need the same weeks at the same moment each built them (seen on live: two month
// reads side by side, each building the same weeks, 8 to 17 seconds a week).
test('two reads that need the same week at the same moment build it once, and each gets its own answer',async()=>{
 const state=world(),h=harness(state),long={from:'2026-11-01',to:'2026-11-16'},short={from:'2026-11-01',to:'2026-11-14'};
 const [a,b]=await Promise.all([h.read(long),h.read(short)]);
 assert.equal(h.builds.filter(task=>task==='attendance-week').length,3,'1-7 and 8-14 Nov once for both, 15-16 Nov for the read that asked it');
 assert.equal(h.builds.filter(task=>task==='attendance-answer').length,2,'each read writes its own answer');
 assert.deepEqual(h.api.kept.flights(),{shared:2,failed:0,building:0,waiting:0});
 assert.deepEqual(a,await harness(state,{answerCache:null}).read(long),'the same as a read with nothing kept or shared');
 assert.deepEqual(b,await harness(state,{answerCache:null}).read(short));
 assert.ok(a.otDuties.some(d=>d.date==='2026-11-16')&&!b.otDuties.some(d=>d.date>'2026-11-14'));
 // The weeks were kept by the read that built them: a third read builds nothing.
 const at=h.builds.length;await h.read(short);assert.deepEqual(h.since(at),[]);
});

test('a read made against other employee lists does not take the week another read is building',async()=>{
 const state=world(),h=harness(state),range={from:'2026-11-01',to:'2026-11-07'};
 // The first read is at its build when the driver is renamed; the second read starts then. Both build the same dates at
 // the same moment, but not the same week: each builds its own.
 const release=h.hold('attendance-week'),first=h.read(range);
 while(!h.builds.includes('attendance-week'))await new Promise(resolve=>setImmediate(resolve));
 state.employees.find(e=>e.id==='21').name='Driver Renamed';
 const second=h.read(range);
 while(h.builds.filter(task=>task==='attendance-week').length<2)await new Promise(resolve=>setImmediate(resolve));
 release();
 const [a,b]=await Promise.all([first,second]);
 assert.deepEqual(h.api.kept.flights(),{shared:0,failed:0,building:0,waiting:0});
 assert.ok(b.otDuties.some(d=>d.employeeName==='Driver Renamed'));assert.ok(!a.otDuties.some(d=>d.employeeName==='Driver Renamed'));
 assert.deepEqual(b,await harness(state,{answerCache:null}).read(range));
});

test('a week whose build fails or hangs in another read is built by the read that waited for it',async()=>{
 const state=world(),long={from:'2026-11-01',to:'2026-11-16'},short={from:'2026-11-01',to:'2026-11-14'},ranges=[long,short];
 const fresh=range=>harness(state,{answerCache:null}).read(range);
 // The worker of the read that took the week on is lost: that read fails, the read waiting for the week builds it itself.
 const h=harness(state);h.failing.add('attendance-week');
 const settled=await Promise.allSettled(ranges.map(range=>h.read(range))),lost=settled.findIndex(r=>r.status==='rejected'),waited=1-lost;
 assert.equal(settled.filter(r=>r.status==='rejected').length,1,'only the read whose own build failed fails');
 assert.match(String(settled[lost].reason?.message),/worker lost/);
 assert.deepEqual(settled[waited].value,await fresh(ranges[waited]));
 assert.ok(h.api.kept.flights().failed>=1);assert.equal(h.api.kept.flights().shared,0);assert.equal(h.api.kept.flights().building,0);
 // A build that never ends: the waiting read gives up after weekWaitMs, forgets that build and builds the week itself.
 const slow=harness(state,{more:{weekWaitMs:40}});slow.stalled.add('attendance-week');
 const began=Date.now(),[which,late]=await Promise.race(ranges.map((range,i)=>slow.read(range).then(answer=>[i,answer])));
 assert.ok(Date.now()-began>=35,'it waited for the other build first');
 assert.deepEqual(late,await fresh(ranges[which]));
 assert.ok(slow.api.kept.flights().failed>=1);assert.equal(slow.api.kept.flights().building,0,'the build that never ended is forgotten: no later read waits for it');
});

// 6 Dec 2026 (owner: "Site Sheet vs Trip Card builds only its own site", "Yes, build all"). A week the register does not
// keep is built for the sheet's site and people only, and kept apart: the register and the HR feed never take it.
const sheetAsk={site,from:'2026-11-01',to:'2026-11-16',ids:['101','102']};
const sheetRead=async(h,ask=sheetAsk)=>{let out,status=200;await h.api.sheetDuties({body:ask,logBookScope:{sites:null}},{set(){return this;},status(code){status=code;return this;},type(){return this;},send(text){out=JSON.parse(text);},json(value){out=value;}},error=>{throw error;});assert.equal(status,200,JSON.stringify(out));return {...out,generatedAt:''};};
const lastRead=()=>attendanceReadTimes.stats().latest[0];

test('a Site Sheet read builds the weeks the register does not keep for its own site, with the register’s answer',async()=>{
 const state=world();
 // The answer cut from the register's own weeks (kept by a register read first).
 const register=harness(state);await register.read();let at=register.builds.length;
 const fromRegister=await sheetRead(register);
 assert.deepEqual(register.since(at),['attendance-answer'],'the register’s weeks are used as they are');
 // Nothing kept: the sheet's own weeks.
 const h=harness(state);
 const own=await sheetRead(h);
 assert.deepEqual(h.builds,['attendance-week','attendance-week','attendance-week','attendance-answer']);
 assert.equal(lastRead().sheetWeeks,3);
 assert.deepEqual(own,fromRegister,'the same answer, line for line');
 // Kept for the sheet: another range of the same sheet builds no week.
 at=h.builds.length;
 assert.deepEqual(await sheetRead(h,{...sheetAsk,to:'2026-11-14'}),await sheetRead(harness(state,{answerCache:null}),{...sheetAsk,to:'2026-11-14'}));
 assert.deepEqual(h.since(at),['attendance-answer']);
 // The register never takes a sheet's week: it builds its own, and its answer is the whole register.
 at=h.builds.length;
 const whole=await h.read();
 assert.deepEqual(h.since(at),['attendance-week','attendance-week','attendance-week','attendance-answer']);
 assert.deepEqual(whole,await harness(state,{answerCache:null}).read());
 // Another sheet of the same site does not take this sheet's weeks either.
 const other=harness(state);await sheetRead(other);at=other.builds.length;
 const otherAsk={...sheetAsk,ids:['101']};
 assert.deepEqual(await sheetRead(other,otherAsk),await sheetRead(harness(state,{answerCache:null}),otherAsk));
 assert.deepEqual(other.since(at),['attendance-week','attendance-week','attendance-week','attendance-answer']);
});

test('a Site Sheet read takes the week the register is building at that moment; the register never takes a sheet’s',async()=>{
 const state=world(),expected=await sheetRead(harness(state,{answerCache:null})),wholeExpected=await harness(state,{answerCache:null}).read();
 // The register read starts first and is held at its first build; the sheet read starts then.
 const h=harness(state),release=h.hold('attendance-week'),whole=h.read();
 while(h.builds.filter(task=>task==='attendance-week').length<1)await new Promise(resolve=>setImmediate(resolve));
 // Released only once the sheet read waits for the register's week (not after a fixed time: under load it can come late).
 const sheet=sheetRead(h);
 while(h.api.kept.flights().waiting<1)await new Promise(resolve=>setTimeout(resolve,5));
 release();
 assert.deepEqual(await sheet,expected);assert.deepEqual(await whole,wholeExpected);
 const flights=h.api.kept.flights();
 assert.ok(flights.shared>=1,'the sheet waited for the register’s week rather than build it');
 assert.equal(h.builds.filter(task=>task==='attendance-week').length,6-flights.shared,'every week shared was built once');
 // The other way round: the sheet read first, the register after it builds every week itself.
 const g=harness(state),hold=g.hold('attendance-week'),first=sheetRead(g);
 while(g.builds.filter(task=>task==='attendance-week').length<1)await new Promise(resolve=>setImmediate(resolve));
 // The register builds its three weeks while the sheet's first build is held: it never waits for a sheet's build.
 const after=g.read();
 while(g.builds.filter(task=>task==='attendance-week').length<4)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(g.api.kept.flights().waiting,0);
 hold();
 // The register's answer is the whole register (a sheet's week given to it would be refused). The sheet, once its first
 // week is let go, may still take the register's weeks 2 and 3 while they are being built: that is allowed.
 assert.deepEqual(await first,expected);assert.deepEqual(await after,wholeExpected);
 const later=g.api.kept.flights();
 assert.ok(later.shared<=2);assert.equal(g.builds.filter(task=>task==='attendance-week').length,6-later.shared,'the register built its three weeks itself');
});

// 29 Dec 2026 (owner: "fix the attendance register read"): on live each people check and each week build made the index
// of every employee line again, 1.3 s each time.
test('the index of the employee lists is made once for a masters text, again when the text changes, and gives the same marks and weeks',async()=>{
 const {keptIdentityIndexStats,dropKeptIdentityIndex,keptIdentityIndex}=await import('../server/rules/attendance-week-people.mjs');
 dropKeptIdentityIndex();
 const masters={assets,employees:people(),shifts},mastersJson=JSON.stringify(masters);
 const lists=[JSON.stringify([personQuestion('21','101'),personQuestion('22','102')]),JSON.stringify([personQuestion('23','103')])];
 const plain=attendancePeopleMarks({masters,lists}),start=keptIdentityIndexStats();
 assert.deepEqual(attendancePeopleMarks({mastersJson,lists}),plain,'the same marks as with the masters handed over');
 assert.deepEqual(attendancePeopleMarks({mastersJson,lists}),plain);
 let now=keptIdentityIndexStats();
 assert.equal(now.made-start.made,1,'one index for the two checks');
 assert.equal(now.reused-start.reused,1);
 // An edit of a named person: another text, another index, another mark.
 const edited={...masters,employees:people().map(p=>p.id==='21'?{...p,name:'Driver One Renamed'}:p)},editedJson=JSON.stringify(edited);
 const after=attendancePeopleMarks({mastersJson:editedJson,lists});
 assert.deepEqual(after,attendancePeopleMarks({masters:edited,lists}));
 assert.notEqual(after[0],plain[0]);assert.equal(after[1],plain[1]);
 assert.equal(keptIdentityIndexStats().made-now.made,1);
 // Back to the first text: the index is made again (one is kept), and the marks are the first ones.
 assert.deepEqual(attendancePeopleMarks({mastersJson,lists}),plain);
 // What a build is handed is a copy: changing it changes nothing the next build reads.
 const resolve=keptIdentityIndex(mastersJson)(),one=narrowPerson(resolve({employeeId:'21',caliberId:'101'}));
 one.name='changed by a build';
 assert.equal(narrowPerson(resolve({employeeId:'21',caliberId:'101'})).name,'Driver One');
 assert.equal(keptIdentityIndex('')===identityIndex,true,'without a text nothing is kept');
});

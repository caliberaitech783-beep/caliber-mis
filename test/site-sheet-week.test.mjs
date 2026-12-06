// Site Sheet vs Trip Card builds a week for its own site (owner, 6 Dec 2026: "Site Sheet vs Trip Card builds only its
// own site", "Yes, build all"). The check's answer must come out the same, line for line, as from the weeks of every
// site. Here many made-up weeks are built both ways and the answers compared as text: people who work at two sites, back
// to back shifts, two people on one machine with overlapping HMR, a card saved twice, second operators, IDs that cannot
// be matched (with and without a punch), normal staff, zero-trip, training and OD entries, and duties HR Pulse marked
// absent. Every ID and name is made up.
import assert from 'node:assert/strict';
import test from 'node:test';
import {buildAttendanceWeek,trimAttendanceWeek,attendanceAnswer,attendanceWeekJson} from '../server/rules/attendance-read.mjs';
import {manpowerFilters,attendanceWindows,lockedSiteDays} from '../server/rules/manpower-report.mjs';
import {sheetWeekScope,sheetWeekMark} from '../server/rules/site-sheet-week.mjs';
import {sheetCut,cutAnswerToSheet} from '../shared/site-sheet-cut.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {employeeNumber} from '../shared/hr-employee-master.mjs';

const random=seed=>()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return ((t^(t>>>14))>>>0)/4294967296;};
const SITES=['Sasti OC','Majri OC','Jayant OC','Dhoptala OC (2nd)'],SPELLINGS={'Sasti OC':['Sasti OC','Sasti OB','sasti oc'],'Majri OC':['Majri OC','Majri OB'],'Jayant OC':['Jayant OC','Jayant OB'],'Dhoptala OC (2nd)':['Dhoptala OC (2nd)','Dhoptala OB 2nd']};
const SHIFT_TIMES=[['A','05:00','13:00'],['B','13:00','21:00'],['C','21:00','05:00']];
const day=n=>'2026-11-'+String(n).padStart(2,'0');
const shifts=SITES.flatMap((site,s)=>SHIFT_TIMES.map(([shiftCode,startTime,endTime],i)=>({id:String(100+s*10+i),site,shiftCode,shiftName:'Shift '+shiftCode,startTime,endTime,status:'Active'})));
const assets=SITES.flatMap((site,s)=>Array.from({length:6},(_,i)=>({id:String(s*100+i+1),door:(i<3?'V':i<5?'E':'L')+(s*100+i),site,currentLocation:site,category:i<3?'Vehicle':i<5?'Equipment':'LMV',group:i<3?'Tipper':i<5?'Excavator':'Bolero',make:'Make'+(i%2),model:'M'+i})));
const DESIGNATIONS=['Tipper Driver','Dozer Operator','Excavator Operator','Volvo Driver Trainer','Tipper Driver','Lathe Operator','Tipper Driver','Dozer Operator'];
// 48 people, 12 a site. Written as CMPL or CMLL; a few have an ERP line too, and two IDs are held by two lines (ambiguous).
function people(){
 const list=[];
 for(let i=0;i<48;i++){
  const number=9000+i,prefix=i%3?'CMPL':'CMLL';
  list.push({id:String(500+i),sourceMaster:'Employee master',caliberId:prefix+number,caliberCode:prefix+number,name:'Person '+i,designation:DESIGNATIONS[i%DESIGNATIONS.length],site:SITES[i%4]});
  if(i%5===0)list.push({id:String(700+i),sourceMaster:'ERP Employee master',erpEmployeeCode:'E-'+number,employeeCode:String(number),empId:String(number),employee:'Person '+i,designationName:'Tipper Driver'});
 }
 list.push({id:'690',sourceMaster:'Employee master',caliberId:'CMPL9007',caliberCode:'CMLL7777',name:'Other Holder',designation:'Helper'});
 list.push({id:'691',sourceMaster:'Employee master',caliberId:'CMLL9021',caliberCode:'CMLL9021',name:'Second Line',designation:'Helper'});
 return list;
}
// One made-up fortnight (1 to 16 Nov), by its seed.
function world(seed){
 const r=random(seed),pick=list=>list[Math.floor(r()*list.length)],chance=p=>r()<p,employees=people(),cards=[],batches=[],entries=[],punched=[],hrChanges=[];
 let id=1;
 SITES.forEach((site,s)=>{for(let d=1;d<=16;d++){
  // One site-day in twelve has a shift still open: nothing of it is counted.
  const open=chance(1/12);
  for(let sh=1;sh<=3;sh++){
   const batch={id:'b'+s+'-'+d+'-'+sh,name:'BATCH '+site+' '+d+' '+'ABC'[sh-1],site,report_date:day(d),shift:'S'+sh,closed_at:open&&sh===2?null:day(d)+'T23:00:00Z'};
   batches.push(batch);
   const count=1+Math.floor(r()*4);
   for(let n=0;n<count;n++){
    const home=chance(0.7),person=home?48>0&&(Math.floor(r()*12)*4+s):Math.floor(r()*48),unknown=chance(0.08),asset=assets[s*6+Math.floor(r()*6)],kind=asset.category==='Vehicle'?'vehicle':asset.category==='LMV'?'lmv':'equipment';
    const line=employees.find(e=>e.id===String(500+person)),opening=100+Math.floor(r()*6),hours=1+Math.floor(r()*9),trips=Math.floor(r()*6);
    const data={bookDate:day(d),location:pick(SPELLINGS[site]),assetId:Number(asset.id),employeeId:unknown?999000+id:Number(line.id),caliberId:unknown?(chance(0.5)?'CMPL'+(9000+Math.floor(r()*48)):'CMPL88'+id):chance(0.9)?line.caliberId:String(9000+person),employeeName:unknown?'Unknown '+id:line.name,
     shiftId:Number(shifts[s*3+sh-1].id),shiftName:'Shift '+'ABC'[sh-1],bookShiftCode:'S'+sh,masterShiftStart:SHIFT_TIMES[sh-1][1],door:asset.door,openingHmr:opening,closingHmr:opening+hours,
     ...(kind==='vehicle'?{openingKmr:5000,closingKmr:5000+trips*12,totalTrips:trips,completedTrips:trips,trips:trips?[{equipmentId:s*100+4,equipmentName:'E'+(s*100+3),tripCount:trips,loadingTime:'',unloadingTime:''}]:[]}:{trips:[]}),
     ...(kind==='lmv'&&chance(0.5)?{manualShift:sh===3?'Night':'Day',shiftHours:12}:{}),...(kind!=='lmv'&&chance(0.06)?{shiftHours:12}:{}),
     ...(kind==='equipment'&&chance(0.25)?{operatorSplit:(()=>{const other=String(500+Math.floor(r()*48)),second=employees.find(e=>e.id===other);return {secondOperatorId:Number(second.id),secondOperatorCaliberId:second.caliberId,handoverHmr:opening+1};})()}:{}),
     ...(chance(0.3)?{scanCardId:'scan-'+id}:{})};
    const card={id:id++,book_no:'CAL/'+kind.slice(0,1).toUpperCase()+'/'+id,book_type:kind,book_date:day(d),site:pick(SPELLINGS[site]),asset_id:Number(asset.id),data,batches:[{id:batch.id,name:batch.name,closed_at:batch.closed_at}],revision:1};
    cards.push(card);
    // The same card saved twice: the same scan, or the same figures under another number.
    if(chance(0.07))cards.push({...card,id:id++,book_no:card.book_no+'-R',data:{...data,...(data.scanCardId&&chance(0.5)?{closingHmr:data.closingHmr+1}:{})}});
    if(unknown&&chance(0.6)){const number=employeeNumber(data.caliberId);if(number)punched.push(number+'|'+(chance(0.7)?canonicalSiteName(site):'')+'|'+day(d));}
    if(!unknown&&chance(0.04))hrChanges.push({id:'h'+id,mark:'absent',person:employeeNumber(line.caliberId),siteKey:canonicalSiteName(site),date:day(d),shift:'S'+sh,by:'hr.user',reason:'Not on duty',at:day(d)});
   }
  }
  const extra=Math.floor(r()*3);
  for(let n=0;n<extra;n++){
   const person=chance(0.6)?Math.floor(r()*12)*4+s:Math.floor(r()*48),reason=pick(['Rain','No work','VTC Training','On Duty (OD)','Marked present in HR Pulse','VTC Training']);
   entries.push({date:day(d),site:chance(0.5)?canonicalSiteName(site):site.toLowerCase(),shift:reason==='VTC Training'||reason==='On Duty (OD)'?'S1':'S'+(1+Math.floor(r()*3)),employee_id:500+person,asset_id:chance(0.5)?Number(assets[s*6+Math.floor(r()*6)].id):null,reason,remarks:reason==='Marked present in HR Pulse'?'by hr.user':'',recorded_by:'site.hr'});
  }
 }});
 return {employees,cards,batches,entries,punched:[...new Set(punched)].sort(),hrChanges,r};
}
const now=Date.parse('2026-11-30T10:00:00+05:30'),scope={sites:null};
const copy=value=>JSON.parse(JSON.stringify(value));
// One week as the worker builds it: text, then read again by the answer.
function week(state,window,sheet){
 const range=manpowerFilters(window),near=date=>date>=range.contextFrom&&date<=range.contextTo;
 const json=attendanceWeekJson({cards:copy(state.cards.filter(c=>near(c.book_date))),masters:{assets,employees:state.employees,shifts},attendance:state.entries.filter(e=>e.date>=window.from&&e.date<=window.to),batches:state.batches,filters:range,scope,
  punched:state.punched.filter(k=>near(k.slice(k.lastIndexOf('|')+1))),hrChanges:state.hrChanges.filter(c=>near(c.date)),now,...(sheet?{sheet}:{})});
 return {window,report:JSON.parse(json),bytes:json.length};
}
const answerOf=(state,parts,sheet,range)=>JSON.stringify(attendanceAnswer({parts,filters:manpowerFilters(range),scope,locked:lockedSiteDays(shifts,state.batches),sheet,generatedAt:'T'}));
// A sheet of a site: some of its own people, some people of other sites, and a number nobody has.
function sheetOf(state,site){
 const r=state.r,ids=[];
 for(const e of state.employees.filter(e=>e.sourceMaster==='Employee master'))if(e.site===site?r()<0.6:r()<0.15)ids.push(r()<0.5?e.caliberId:employeeNumber(e.caliberId));
 ids.push('CMPL123456');
 return sheetCut(site,ids);
}

test('a week built for one sheet\'s site gives that check the same answer, line for line, as the week of every site',()=>{
 const range={from:day(1),to:day(16)},windows=attendanceWindows(range.from,range.to);
 let lines=0,elsewhere=0,items=0,smaller=0,whole=0;
 for(let seed=1;seed<=30;seed++){
  const state=world(seed),full=windows.map(window=>week(state,window));
  for(const site of SITES){
   const sheet=sheetOf(state,site),own=windows.map(window=>week(state,window,sheet));
   const expected=answerOf(state,full,sheet,range),got=answerOf(state,own,sheet,range);
   assert.equal(got,expected,'seed '+seed+', '+site);
   // Weeks of both kinds in one answer (a week kept from the register beside a week built for the sheet).
   assert.equal(answerOf(state,[full[0],own[1],own[2]],sheet,range),expected,'seed '+seed+', '+site+': mixed weeks');
   assert.equal(answerOf(state,[own[0],full[1],own[2]],sheet,range),expected);
   // Each week on its own, so a difference that the join would hide is seen too.
   windows.forEach((window,i)=>assert.equal(answerOf(state,[own[i]],sheet,window),answerOf(state,[full[i]],sheet,window),'seed '+seed+', '+site+', week of '+window.from));
   const answer=JSON.parse(expected),siteKey=canonicalSiteName(site);
   lines+=answer.otDuties.length+answer.attendanceEquipment.length;items+=answer.exceptions.length;
   elsewhere+=answer.otDuties.filter(l=>l.siteKey!==siteKey).length;
   smaller+=own.reduce((n,w)=>n+w.bytes,0);whole+=full.reduce((n,w)=>n+w.bytes,0);
   for(const w of own){assert.equal(w.report.sheetWeek.site,siteKey);assert.equal(w.report.sheetWeek.mark,sheetWeekMark(sheet));assert.deepEqual(w.report.attendanceShifts,[]);}
  }
 }
 // The made-up weeks do hold what the rule is about, and the week built for a sheet is the smaller one.
 assert.ok(lines>10000,'lines compared: '+lines);assert.ok(elsewhere>500,'lines of sheet people at another site: '+elsewhere);assert.ok(items>2000,'review items compared: '+items);
 assert.ok(smaller<whole/2,'a week for a sheet is under half the week of every site: '+smaller+' of '+whole);
});

test('the made-up weeks hold every case the rule names',()=>{
 const state=world(7),window={from:day(1),to:day(7)},report=buildAttendanceWeek({cards:copy(state.cards),masters:{assets,employees:state.employees,shifts},attendance:state.entries.filter(e=>e.date<=day(7)),batches:state.batches,filters:manpowerFilters(window),scope,punched:state.punched,hrChanges:state.hrChanges,now});
 const reasons=report.exceptions.map(e=>e.reason).join('\n'),flags=new Set(report.otDuties.map(d=>d.flag));
 for(const words of [/Overlapping HMR intervals/,/Possible repeated scan\/card/,/Conflicting saved copies/,/Counted by bio-punch/,/cannot be resolved|ambiguous|conflicts/,/marked absent in HR Pulse/,/is normal staff/])assert.match(reasons,words);
 for(const flag of ['red','yellow','normal'])assert.ok(flags.has(flag),'a '+flag+' duty');
 assert.ok(report.otDuties.some(d=>/Also worked .* at /.test(d.others||''))||report.attendanceEquipment.some(l=>/ at /.test(l.note||'')),'a person at two sites');
 assert.ok(report.attendanceEquipment.some(l=>/Second operator on/.test(l.note||'')),'a second operator');
 assert.ok(report.attendanceEquipment.some(l=>l.flag==='training')&&report.attendanceEquipment.some(l=>l.flag==='zero'),'training and zero-trip entries');
});

test('the rule takes a person whole or not at all, and never less than the cut keeps',()=>{
 const row=(id,site,employeeKey,o={})=>({id,site,employeeKey,employeeId:employeeKey?'CMPL'+employeeKey:'',caliberCode:employeeKey?'CMPL'+employeeKey:'',savedEmployeeId:'CMPL'+(o.saved||employeeKey||''),date:day(1),shift:'S1',assetKey:o.asset||'',data:{},...o});
 const rows=[row(1,'Sasti OC','11'),row(2,'Majri OC','11'),row(3,'Majri OC','12',{asset:'majri ob|V1'}),row(4,'Majri OC','13',{asset:'majri ob|V1'}),row(5,'Majri OC','14'),row(6,'Jayant OC','',{saved:'15'}),row(7,'Jayant OC','16',{second:'17'}),row(8,'Majri OC','17')];
 const entries=[{site:'sasti ob',employee_id:'18'},{site:'majri ob',employee_id:'18'},{site:'majri ob',employee_id:'14'}];
 const person=number=>({identityKey:String(number),employeeId:'CMPL'+number,caliberCode:'CMPL'+number});
 const scopeOf=numbers=>sheetWeekScope({sheet:sheetCut('Sasti OC',numbers),rows,entries,secondOf:r=>r.second?person(r.second):null,entryPerson:e=>person(e.employee_id),groupOf:r=>r.assetKey?r.date+'|'+r.assetKey:''});
 const kept=s=>rows.filter(s.row).map(r=>r.id),held=s=>entries.map(s.entry);
 // Nobody named: the site's own card, its person's card at the other site, and the entries of the person who has one here.
 const none=scopeOf([]);
 assert.deepEqual(kept(none),[1,2]);assert.deepEqual(held(none),[true,true,false]);assert.deepEqual([...none.people].sort(),['11','18']);
 // 12 named: his card, and the other card of that machine and shift (13's), whose lines are not kept.
 const twelve=scopeOf(['CMPL12']);
 assert.deepEqual(kept(twelve),[1,2,3,4]);assert.ok(twelve.line({siteKey:'majri ob',employeeKey:'12'}));assert.ok(!twelve.line({siteKey:'majri ob',employeeKey:'13'}));assert.ok(twelve.line({siteKey:'sasti ob',employeeKey:'13'}));
 // 15 is only the ID saved on a card nobody could be matched to; 17 is a second operator on 16's card and has a card of his own.
 assert.deepEqual(kept(scopeOf(['15'])),[1,2,6]);
 const seventeen=scopeOf(['CMLL17']);
 assert.deepEqual(kept(seventeen),[1,2,7,8]);assert.ok(!seventeen.people.has('16'),'the first operator of that card is not taken whole');
 // A review item is kept by the cut's own test.
 assert.ok(none.exception({siteKey:'sasti ob',employeeId:'X'}));assert.ok(!none.exception({siteKey:'majri ob',employeeId:'CMPL15'}));assert.ok(scopeOf(['15']).exception({site:'Jayant OC',employeeId:'CMPL15'}));
 assert.notEqual(sheetWeekMark(sheetCut('Sasti OC',['1'])),sheetWeekMark(sheetCut('Sasti OC',['2'])));assert.notEqual(sheetWeekMark(sheetCut('Sasti OC',['1'])),sheetWeekMark(sheetCut('Majri OC',['1'])));
});

test('a week built for one sheet answers that sheet\'s check and nothing else',()=>{
 const state=world(3),window={from:day(1),to:day(7)},sheet=sheetOf(state,'Majri OC'),other=sheetCut('Majri OC',['CMPL9001']),own=week(state,window,sheet);
 const ask=more=>()=>attendanceAnswer({parts:[own],filters:manpowerFilters(window),scope,locked:[],generatedAt:'T',...more});
 assert.throws(ask({}),/built for one attendance sheet/,'the register');
 assert.throws(ask({sheet:other}),/built for one attendance sheet/,'another sheet');
 assert.throws(ask({sheet,hr:true}),/built for one attendance sheet/,'the HR feed');
 assert.throws(ask({sheet,otPay:true}),/built for one attendance sheet/);
 assert.doesNotThrow(ask({sheet}));
 // The HR feed never builds one, whatever it is handed.
 const hrWeek=trimAttendanceWeek(buildAttendanceWeek({cards:copy(state.cards),masters:{assets,employees:state.employees,shifts},attendance:[],batches:state.batches,filters:manpowerFilters(window),hr:true,scope,now,sheet}));
 assert.equal(hrWeek.sheetWeek,undefined);
 assert.deepEqual(cutAnswerToSheet({otDuties:[],attendanceEquipment:[],exceptions:[],lockedDays:[]},sheet).sheetCut,{site:'majri ob',people:sheet.numbers.length});
});

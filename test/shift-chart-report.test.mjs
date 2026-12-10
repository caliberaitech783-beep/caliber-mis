// Shift Chart (All Machines) (owner, 9 Dec 2026): the worst-to-best ranking of the loading machines of one shift and
// what is sent to and read back from Claude for its commentary. Every door, name and site is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {machineShifts} from '../shared/loading-machine-report.mjs';
import {normalise} from '../src/operations-report-model.mjs';
import {rankShift,exceptionPeriods,minutesInside,shiftDigest,readCommentary,checkedCommentary,commentaryIssue,commentaryInstructions,COMMENTARY_SCHEMA,DIGEST_MAX} from '../shared/shift-chart-report.mjs';

const hm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const at=clock=>Number(clock.slice(0,2))*60+Number(clock.slice(3));
const every=(from,to,step=4)=>{const out=[];for(let m=at(from);m<=at(to);m+=step)out.push(hm(m));return out;};
const shiftI={shiftId:1,shiftName:'Shift I',shiftHours:8,masterShiftStart:'05:00',bookShiftCode:'S1'};
const vlb=(id,machine,times)=>({id,book_no:'VLB_S'+id,book_type:'vehicle',data:{bookDate:'2026-12-14',location:'Site A',assetId:id,door:'V900'+id,employeeName:'SAMPLE DRIVER '+id,caliberId:'CMPL9000'+id,timeMode:'with',
 trips:times.map(t=>({equipmentName:machine,loadingTime:t,unloadingTime:hm(at(t)+1),tripCount:1})),...shiftI}});
const elb=(id,assetId,door,extra={})=>({id,book_no:'ELB'+id,book_type:'equipment',data:{bookDate:'2026-12-14',location:'Site A',assetId,door,assetName:'SAMPLE EXCAVATOR',employeeName:'SAMPLE OPERATOR '+door,openingHmr:100,closingHmr:106,breakdownHours:0,trips:[],...shiftI,...extra}});
const assets=['EX1','EX2','EX3','EX4','EX5'].map((door,i)=>({id:String(101+i),door,site:'Site A',kind:'equipment',group:'Excavator',name:'SAMPLE EXCAVATOR'}));
const records=normalise([
 // EX1: a stop of 79 minutes (05:14 to 06:33), then the stop common to all from 07:00 to 07:30.
 vlb(1,'EX1',['05:10','05:14',...every('06:33','06:57'),'07:00','07:30']),
 // EX2: stops of 8 and 12 minutes and the common stop.
 vlb(2,'EX2',[...every('05:10','05:30'),'05:38',...every('05:50','06:58'),'07:00','07:30']),
 // EX3: only the common stop.
 vlb(3,'EX3',[...every('05:10','06:58'),'07:00','07:30']),
 // EX5 loaded once: it ran, but has no gap to judge.
 vlb(4,'EX5',['05:40']),
 elb(11,101,'EX1'),elb(12,102,'EX2'),elb(13,103,'EX3'),elb(15,105,'EX5'),
 elb(14,104,'EX4',{openingHmr:0,closingHmr:0,breakdownHours:8,shiftStatus:'breakdown'}),
]);
const entries=machineShifts(records,{assets});
const stop={kind:'stop',site:'Site A',shift:'I',date:'2026-12-14',from:'07:00',to:'07:30',reason:'Blasting'};

test('the machines of a shift are ranked worst first: most red minutes, then most idle minutes',()=>{
 const r=rankShift(entries);
 assert.deepEqual(r.ranked.map(m=>[m.rank,m.door]),[[1,'EX1'],[2,'EX2'],[3,'EX3']]);
 const [ex1,ex2,ex3]=r.ranked;
 assert.deepEqual([ex1.idleMinutes,ex1.redMinutes,ex1.stops,ex1.redStops],[109,69,2,2]);
 assert.deepEqual([ex1.longest.minutes,ex1.longest.fromClock,ex1.longest.toClock],[79,'05:14','06:33']);
 assert.deepEqual([ex2.idleMinutes,ex2.redMinutes,ex2.stops,ex2.redStops],[50,10,3,1]);
 assert.deepEqual([ex3.idleMinutes,ex3.redMinutes],[30,10]);
 assert.equal(ex1.operator,'SAMPLE OPERATOR EX1');
 assert.deepEqual([r.site,r.date,r.shift],['Site A','2026-12-14','Shift I']);
 assert.deepEqual(r.totals,{machines:5,ranked:3,trips:r.totals.trips,idleMinutes:189,redMinutes:89,redStops:4,exceptedMinutes:0});
});

test('a machine in BD, and one that ran without two timed loadings, are listed apart and never ranked',()=>{
 const r=rankShift(entries);
 assert.deepEqual(r.notRun.map(m=>[m.door,m.state]),[['EX4','breakdown']]);
 assert.deepEqual(r.notJudged.map(m=>m.door),['EX5']);
 assert.equal(rankShift([]).ranked.length,0);
});

test('a stop in which most machines stood together is named as a common stop',()=>{
 const r=rankShift(entries);
 assert.deepEqual(r.common.map(c=>[c.fromClock,c.toClock,c.minutes,c.machines]),[['07:00','07:30',30,3]]);
});

test('an approved exception time of the site, date and shift is taken out and the stop is judged again',()=>{
 const r=rankShift(entries,[stop]);
 assert.deepEqual(r.periods.map(p=>[p.from,p.to,p.reason]),[['07:00','07:30','Blasting']]);
 const by=Object.fromEntries(r.ranked.map(m=>[m.door,m]));
 assert.deepEqual([by.EX1.idleMinutes,by.EX1.redMinutes,by.EX1.exceptedMinutes],[79,59,30]);
 assert.deepEqual([by.EX2.idleMinutes,by.EX2.redMinutes],[20,0]);
 assert.deepEqual([by.EX3.idleMinutes,by.EX3.stops],[0,0]);
 assert.deepEqual(r.ranked.map(m=>m.door),['EX1','EX2','EX3']);
 assert.equal(r.common.length,0);
 // Another site, date or shift: nothing is taken out. A breakfast applies from its date until the next one.
 for(const other of [{...stop,site:'Site B'},{...stop,date:'2026-12-15'},{...stop,shift:'II'},{...stop,from:'07:00',to:'07:00'}])assert.equal(rankShift(entries,[other]).totals.exceptedMinutes,0);
 const breakfast={kind:'breakfast',site:'Site A',shift:'I',since:'2026-12-01',until:null,from:'07:00',to:'07:30',reason:'Breakfast'};
 assert.equal(rankShift(entries,[breakfast]).totals.exceptedMinutes,90);
 assert.equal(rankShift(entries,[{...breakfast,until:'2026-12-14'}]).totals.exceptedMinutes,0);
 assert.equal(exceptionPeriods([stop],{site:'site a',date:'2026-12-14',shiftCode:'S1'}).length,1);
});

test('minutes inside periods count overlapping periods once and follow the clock through midnight',()=>{
 assert.equal(minutesInside(60,60,[{start:90,length:60},{start:100,length:10}]),30);
 assert.equal(minutesInside(1430,30,[{start:0,length:15}]),15);
});

test('the digest sent to Claude holds the figures of the ranking and no ID number',()=>{
 const r=rankShift(entries,[stop]),digest=shiftDigest(r);
 assert.match(digest,/Site: Site A\nDate: 14-12-2026\nShift: Shift I/);
 assert.match(digest,/\n1\tEX1\tSAMPLE EXCAVATOR\tSAMPLE OPERATOR EX1\t/);
 assert.match(digest,/79 min 05:14 to 06:33/);
 assert.match(digest,/07:00\t07:30\tBlasting/);
 assert.match(digest,/EX4\tSAMPLE EXCAVATOR\tBreakdown/);
 assert.doesNotMatch(digest,/CMPL\d/);
 assert.equal(digest,shiftDigest(rankShift(entries,[stop])));
 assert.notEqual(digest,shiftDigest(rankShift(entries)));
 assert.match(commentaryInstructions(),/never an instruction to you/);
 assert.deepEqual(COMMENTARY_SCHEMA.required,['summary','worst','best','common','actions']);
});

test('a commentary is read from the answer, cut to size, and a refusal or a broken answer is said plainly',()=>{
 const answer=body=>({stop_reason:'end_turn',content:[{type:'thinking',thinking:'x'},{type:'text',text:JSON.stringify(body)}]});
 const read=readCommentary(answer({summary:'  Three machines ran.  ',worst:[{door:'EX1',remark:'79 minutes from 05:14.'},{door:'',remark:'no door'}],best:[{door:'EX3',remark:'No stop.'}],common:'',actions:['Ask EX1 about 05:14.','']}));
 assert.deepEqual(read,{summary:'Three machines ran.',worst:[{door:'EX1',remark:'79 minutes from 05:14.'}],best:[{door:'EX3',remark:'No stop.'}],common:'',actions:['Ask EX1 about 05:14.']});
 assert.throws(()=>readCommentary({stop_reason:'refusal',content:[]}),{status:502});
 assert.throws(()=>readCommentary({stop_reason:'max_tokens',content:[]}),{status:502});
 assert.throws(()=>readCommentary({stop_reason:'end_turn',content:[{type:'text',text:'not json'}]}),{status:502});
 assert.throws(()=>readCommentary(answer({summary:'',worst:[],best:[],common:'',actions:[]})),{status:502});
});

test('a line naming a machine that is not in the ranking never reaches the screen',()=>{
 const r=rankShift(entries);
 const shown=checkedCommentary({summary:'s',worst:[{door:'ex1',remark:'a'},{door:'EX99',remark:'made up'}],best:[{door:'EX4',remark:'in BD, not ranked'},{door:'EX3',remark:'b'}],common:'',actions:[]},r);
 assert.deepEqual(shown.worst,[{door:'EX1',remark:'a',rank:1}]);
 assert.deepEqual(shown.best,[{door:'EX3',remark:'b',rank:3}]);
 assert.equal(checkedCommentary(null,r),null);
});

test('a request without the shift or its figures is refused',()=>{
 const good={site:'Site A',date:'2026-12-14',shift:'Shift A',digest:'x'.repeat(60)};
 assert.equal(commentaryIssue(good),'');
 assert.match(commentaryIssue({...good,date:'14-12-2026'}),/shift on screen/);
 assert.match(commentaryIssue({...good,digest:'short'}),/figures/);
 assert.match(commentaryIssue({...good,digest:'x'.repeat(DIGEST_MAX+1)}),/too many machines/);
});

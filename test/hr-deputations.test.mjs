// Working at another site (HR Pulse, owner 8 Dec 2026): shared/hr-deputations.mjs, the card check and the minute read.
import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanDeputations,setHrDeputations,hrDeputations,deputedAt,dutySiteRule,withDeputations} from '../shared/hr-deputations.mjs';
import {employeeAtLocation} from '../shared/log-book-access.mjs';
import {createHrDeputationWatch} from '../server/services/hr-deputations.mjs';

const RAM={number:'12345',employeeCode:'CMLL12345',name:'RAM',homeSite:'Dudhichua OB East',workSite:'Jayant OB',from:'2026-11-01',to:'2026-11-10'};
const ramRecord={caliberId:'CMLL12345',name:'RAM',site:'Dudhichua East OC'};

test('only whole entries are kept: a number, two different sites, a date range',()=>{
 const list=cleanDeputations([RAM,{...RAM,number:'',employeeCode:''},{...RAM,workSite:'Dudhichua East OC'},{...RAM,from:'2026-11-11'},{...RAM,to:'10-11-2026'},null]);
 assert.equal(list.length,1);
 assert.deepEqual([list[0].homeKey,list[0].workKey],['dudhichua east ob','jayant ob']);
 assert.deepEqual(cleanDeputations('nonsense'),[]);
});

test('a card at the work site takes him on the dates of the entry, with no site move; nothing else changes',t=>{
 t.after(()=>setHrDeputations([]));
 assert.equal(employeeAtLocation(ramRecord,'Jayant OC','2026-11-05'),false,'with no entry he is not at Jayant');
 setHrDeputations([RAM]);
 assert.equal(hrDeputations().length,1);
 assert.equal(employeeAtLocation(ramRecord,'Jayant OC','2026-11-05'),true);
 assert.equal(employeeAtLocation(ramRecord,'Jayant OC','2026-11-11'),false,'after the To date he is not');
 assert.equal(employeeAtLocation(ramRecord,'Jayant OC'),false,'a list with no date is not changed');
 assert.equal(employeeAtLocation(ramRecord,'Dudhichua East OC','2026-11-05'),true,'still at his own site');
 assert.equal(employeeAtLocation(ramRecord,'Majri OC','2026-11-05'),false);
 assert.equal(employeeAtLocation({caliberId:'CMLL999',site:'Dudhichua East OC'},'Jayant OC','2026-11-05'),false,'another person is not');
 assert.equal(employeeAtLocation({...ramRecord,hrLeft:true},'Jayant OC','2026-11-05'),false,'a person who left is on no list');
 assert.equal(deputedAt({caliberId:'CMPL012345'},'jayant ob','2026-11-10')?.workSite,'Jayant OB','CMPL = CMLL = leading zeros');
});

test('the roster rule: home takes his work-site lines inside the entry, the work site leaves them out',()=>{
 const list=cleanDeputations([RAM]);
 const read={number:l=>l.n,site:l=>l.site,date:l=>l.date};
 const line=(n,site,date)=>({n,site,date});
 const home=dutySiteRule('dudhichua east ob',list,read),work=dutySiteRule('jayant ob',list,read);
 assert.deepEqual(home.workSites,['jayant ob']);
 assert.deepEqual(work.workSites,[]);
 assert.equal(home.here(line('12345','Jayant OC','2026-11-05')),true);
 assert.equal(home.here(line('12345','Jayant OC','2026-11-12')),false,'outside the entry it stays at Jayant');
 assert.equal(home.here(line('777','Jayant OC','2026-11-05')),false,'another person at Jayant is not ours');
 assert.equal(home.here(line('12345','Dudhichua East OC','2026-11-12')),true,'his own site lines as before');
 assert.equal(work.here(line('12345','Jayant OC','2026-11-05')),false);
 assert.equal(work.here(line('12345','Jayant OC','2026-11-12')),true);
 assert.equal(work.here(line('777','Jayant OC','2026-11-05')),true);
 assert.equal(work.here(line('777','Majri OC','2026-11-05')),false);
});

test('the minute read: HR Pulse list held; a failed read keeps the list held before; not set up = empty',async t=>{
 t.after(()=>setHrDeputations([]));
 let clock=0,answer={deputations:[RAM]},asked=0;
 const hr={configured:()=>true,deputations:async()=>{asked++;if(answer instanceof Error)throw answer;return answer;}};
 const watch=createHrDeputationWatch({hr,now:()=>clock});
 assert.equal((await watch.current()).length,1);
 assert.equal(watch.status().read,true);
 await watch.current();assert.equal(asked,1,'read at most once a minute');
 clock+=61_000;answer=new Error('HR did not answer.');
 assert.equal((await watch.current()).length,1,'a failed read keeps the list held');
 assert.deepEqual([watch.status().read,watch.status().error],[false,'HR did not answer.']);
 answer={nothing:true};clock+=61_000;
 assert.equal((await watch.current()).length,1,'an answer with no list changes nothing');
 answer={deputations:[]};clock+=61_000;
 assert.equal((await watch.current()).length,0,'an entry ended in HR Pulse leaves');
 setHrDeputations([RAM]);
 assert.equal((await createHrDeputationWatch({hr:{configured:()=>false}}).refresh()).length,1,'not set up: nothing is read, nothing changes');
});

test('the card screens list him at the work site on his dates: his line carries his entries, the browser holds no list',()=>{
 const shyam={id:'2',caliberId:'CMLL777',name:'SHYAM',site:'Jayant OC'};
 const list=cleanDeputations([RAM]);
 const visiting=withDeputations([ramRecord,shyam],list);
 assert.deepEqual([...visiting.keys()],[ramRecord],'only the person with an entry');
 const line=visiting.get(ramRecord);
 assert.equal(line.deputations.length,1);
 assert.equal(hrDeputations().length,0,'as in the browser: no list held');
 assert.equal(employeeAtLocation(line,'Jayant OC','2026-11-05'),true);
 assert.equal(employeeAtLocation(line,'Jayant OC','2026-11-11'),false);
 assert.equal(employeeAtLocation(ramRecord,'Jayant OC','2026-11-05'),false,'his line without the entries is not offered');
 assert.equal(employeeAtLocation({...shyam,deputations:list},'Majri OC','2026-11-05'),false,'an entry of another person does nothing');
 assert.equal(withDeputations([ramRecord],[]).size,0);
});

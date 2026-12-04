// Stage 2b (4 Dec 2026): the step thread of OT & Multiple Duties keeps the joined OT reading of the dates and answers each
// press with the steps on screen (server/services/ot-steps-engine.mjs), as the Trip Timing step thread does.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createOtStepsEngine,createOtStepsRunner,otStepsLimits,otWorkerOptions} from '../server/services/ot-steps-engine.mjs';
import {otStepsAnswer,noOtPick} from '../shared/ot-steps.mjs';
import {packJson} from '../server/rules/packed-json.mjs';

const duty=(key,date,shift,flag,site='Jayant OC',siteKey='jayant ob')=>({id:key+date+shift,date,shift,site,siteKey,employeeKey:key,employeeId:key,caliberCode:'C'+key,employeeName:'Driver '+key,category:'Volvo Driver',equipment:'Tipper',doors:'V'+key,makeModel:'Volvo FMX',logBooks:['VLB'],logBook:'VLB',flag,flagLabel:flag,others:'',hours:8,trips:5,books:'CARD-'+key+date+shift,batches:'B'});
// What a join gives: the OT answer of the dates, every field the old answer sent.
const answer=(extra={})=>({filters:{from:'2026-11-01',to:'2026-11-02'},otDuties:[duty('E1','2026-11-01','S1','red'),duty('E1','2026-11-01','S2','red'),duty('N1','2026-11-02','S1','normal','Sasti OC','sasti ob')],
 ot:[{id:'c1',employeeKey:'E1',siteKey:'jayant ob',site:'Jayant OC',severity:'red',logBooks:['VLB'],shifts:'2026-11-01 S1; 2026-11-01 S2'}],
 attendanceEquipment:[{id:'ae1',note:'x'.repeat(50)}],attendanceShifts:[{siteKey:'jayant ob',date:'2026-11-01',shift:'S1'}],hrChanges:[{id:'h1'}],exceptions:[{id:'x1',siteKey:'jayant ob'}],
 otSites:[{site:'Jayant OC',siteKey:'jayant ob',red:1},{site:'Sasti OC',siteKey:'sasti ob'}],attendanceSites:[{site:'Jayant OC',siteKey:'jayant ob'}],notes:['rule'],options:{sites:['Jayant OC'],shifts:['S1'],assets:[],employees:[],batches:[]},generatedAt:'2026-12-04T22:00:00.000Z',...extra});
const days=(text='{}')=>[{date:'2026-11-01',json:packJson(text)},{date:'2026-11-02',json:text}];
const press=(extra={})=>({key:'k1',mode:'dates',from:'2026-11-01',to:'2026-11-02',site:'',logBook:'',pick:{...noOtPick,siteKey:'jayant ob'},...extra});
const bodyOf=result=>JSON.parse(new TextDecoder().decode(result.body));
function engine(extra={}){
 const joins=[];let clock=Date.parse('2026-12-04T22:00:00Z');
 const made=createOtStepsEngine({now:()=>clock,join:input=>{joins.push(input);return extra.answer?extra.answer(input):answer();},...extra});
 return {engine:made,joins,tick:ms=>{clock+=ms;}};
}

test('a press on a reading not held says missing; loadAnswer joins, keeps and answers in one step',()=>{
 const {engine:e,joins}=engine();
 assert.deepEqual(e.respond(press()),{missing:true});
 const got=e.loadAnswer({key:'k1',slot:'s1',seq:1,days:days(),filters:{from:'2026-11-01',to:'2026-11-02'},scope:{sites:null},press:press()});
 assert.ok(got.body instanceof Uint8Array,'the answer leaves as bytes');
 assert.equal(joins.length,1);
 assert.deepEqual(joins[0].days.map(d=>[d.date,d.json]),[['2026-11-01','{}'],['2026-11-02','{}']],'each date is unpacked once and joined as text');
 const body=bodyOf(got),{mode,sites,view,exceptionCount}=otStepsAnswer(answer(),press());
 assert.deepEqual({mode:body.mode,sites:body.sites,view:body.view,exceptionCount:body.exceptionCount},{mode,sites,view,exceptionCount},'the steps of the joined answer');
 assert.equal(body.generatedAt,'2026-12-04T22:00:00.000Z');assert.deepEqual(body.notes,['rule']);assert.ok(!('options' in body),'the filter lists only when asked');
 assert.equal(got.meta.readySince,'2026-12-04T22:00:00.000Z');assert.equal(got.meta.thread,0);
 const again=e.respond(press({options:true}));
 assert.deepEqual(bodyOf(again).options,answer().options);
 assert.equal(joins.length,1,'the held reading answers the next press');
});

test('the same key is joined once: a second loadAnswer and every respond use the held reading',()=>{
 const {engine:e,joins}=engine();
 const input={key:'k1',slot:'s1',seq:1,days:days(),filters:{},scope:{sites:null},press:press()};
 e.loadAnswer(input);e.loadAnswer({...input,seq:2});
 for(const pick of [{siteKey:''},{siteKey:'jayant ob',scope:true}])e.respond(press({pick}));
 assert.equal(joins.length,1);
 assert.equal(e.stats().joins,1);assert.equal(e.held(),1);
});

test('the answer holds no field of attendanceEquipment, attendanceShifts or hrChanges, and the reading keeps none of them',()=>{
 const {engine:e}=engine();
 const got=e.loadAnswer({key:'k1',slot:'s1',seq:1,days:days(),filters:{},scope:{sites:null},press:press({exceptions:true,dayFile:true,linked:'E12026-11-01S1',options:true})});
 const text=new TextDecoder().decode(got.body),body=JSON.parse(text);
 for(const field of ['attendanceEquipment','attendanceShifts','hrChanges'])assert.ok(!(field in body),field);
 assert.doesNotMatch(text,/"ae1"|"h1"/);
 assert.deepEqual(body.exceptions.map(x=>x.id),['x1']);assert.equal(body.dayFile.lines.length,2);assert.deepEqual(body.linked.map(r=>r.id),['E12026-11-01S1','E12026-11-01S2']);
 assert.deepEqual(Object.keys(e.reading('k1')).sort(),['exceptions','filters','generatedAt','notes','options','ot','otDuties','otSites','attendanceSites'].sort());
});

test('a newer reading of the same slot replaces the older one, and an older seq never replaces a newer',()=>{
 const {engine:e}=engine({answer:input=>answer({notes:[input.days[0].json]})});
 const load=(key,seq,text)=>e.loadAnswer({key,slot:'s1',seq,days:days(text),filters:{},scope:{sites:null},press:press({key})});
 load('old',1,'"one"');load('new',3,'"three"');
 assert.deepEqual(e.respond(press({key:'old'})),{missing:true},'the newer reading of the slot replaced the older');
 assert.deepEqual(bodyOf(load('older',2,'"two"')).notes,['"two"'],'an older read still answers its own press');
 assert.deepEqual(e.respond(press({key:'older'})),{missing:true},'but is not kept');
 assert.deepEqual(bodyOf(e.respond(press({key:'new'}))).notes,['"three"']);
});

test('readings are let go oldest-unused first beyond 3 or beyond the bytes allowed, and after 4 hours unused',()=>{
 const {engine:e,tick}=engine({limits:{readingBytes:100}});
 const load=(key,text='{}')=>e.loadAnswer({key,slot:key,seq:1,days:days(text),filters:{},scope:{sites:null},press:press({key})});
 load('a');load('b');load('c');e.respond(press({key:'a'}));load('d');
 assert.deepEqual(['a','b','c','d'].map(k=>!e.respond(press({key:k})).missing),[true,false,true,true],'four readings: the oldest-unused (b) goes');
 load('big','x'.repeat(60));
 assert.equal(e.held(),1,'two dates of 60 bytes fill the 100 bytes allowed: only the newest stays');
 tick(4*3600000+1);e.prune();
 assert.equal(e.held(),0,'unused for four hours');
 assert.deepEqual(otStepsLimits({}),{readingBytes:300e6,readingIdleMs:4*3600000});
 assert.equal(otStepsLimits({OT_STEPS_READINGS_MB:'500'}).readingBytes,500e6);
 assert.equal(otWorkerOptions({}).resourceLimits.maxOldGenerationSizeMb,1536);
 assert.equal(otWorkerOptions({OT_STEPS_WORKER_MB:'2048'}).resourceLimits.maxOldGenerationSizeMb,2048);
});

test('a step press that stays is answered from the reading of its slot; without stay, or for another slot, it is missing',()=>{
 const {engine:e}=engine();
 e.load({key:'k1',slot:'s1',seq:1,days:days(),filters:{},scope:{sites:null}});
 assert.deepEqual(e.respond(press({key:'k2',slot:'s1'})),{missing:true},'a new key without stay');
 assert.equal(bodyOf(e.respond(press({key:'k2',slot:'s1',stay:true}))).view.siteKey,'jayant ob','stays on the reading of slot s1');
 assert.deepEqual(e.respond(press({key:'k2',slot:'s2',stay:true})),{missing:true},'another slot');
 assert.deepEqual(e.respond(press({key:'k2',stay:true})),{missing:true},'no slot');
});

test('load keeps a reading without answering (the 4 a.m. run), and the reading answers the first press',()=>{
 const {engine:e,joins}=engine();
 assert.deepEqual(e.load({key:'k1',slot:'s1',seq:1,days:days(),filters:{},scope:{sites:null}}),{loaded:true,thread:0,held:1});
 assert.equal(bodyOf(e.respond(press())).view.siteKey,'jayant ob');
 assert.equal(joins.length,1);
});

test('the runner fails presses with 503 when the OT worker stops, and with the memory words when it runs out of memory',async()=>{
 const made=[];
 const fake=()=>{const handlers={};const w={on:(event,fn)=>{handlers[event]=fn;return w;},unref(){},ref(){},postMessage(){},terminate:async()=>{},emit:(event,value)=>handlers[event]?.(value)};made.push(w);return w;};
 const logged=[],runner=createOtStepsRunner({createWorker:async()=>fake(),log:{error:(...args)=>logged.push(args.join(' '))}});
 const first=runner.run('respond',press());await new Promise(r=>setImmediate(r));
 made[0].emit('exit',1);
 await assert.rejects(first,error=>error.status===503&&/Press Refresh/.test(error.message));
 assert.match(logged[0],/^OT step worker stopped/);
 const second=runner.run('respond',press());await new Promise(r=>setImmediate(r));
 assert.equal(made.length,2,'the next press starts a new worker');
 made[1].emit('error',Object.assign(new Error('heap'),{code:'ERR_WORKER_OUT_OF_MEMORY'}));
 await assert.rejects(second,error=>error.status===503&&/fewer dates/.test(error.message));
});

test('with OT_STEPS_WORKER=0 (no worker) the OT engine runs on this thread',async()=>{
 const here=createOtStepsRunner({useWorker:false});
 assert.deepEqual(await here.run('respond',press({key:'none'})),{missing:true});
 assert.equal(here.status().worker,false);
});

// A real worker joining real pieces: test/ot-day-pieces.test.mjs.
test('the OT worker thread starts on the first press and holds no reading at first',async t=>{
 const worker=createOtStepsRunner();t.after(()=>worker.close());
 assert.deepEqual(await worker.run('respond',press({key:'none'})),{missing:true});
 assert.equal(worker.status().worker,true);
});

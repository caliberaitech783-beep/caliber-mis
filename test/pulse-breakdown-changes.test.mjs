import test from 'node:test';
import assert from 'node:assert/strict';
import {createPulseBreakdownMirror,applyBreakdownChanges,PULSE_MIRROR_STORE_MS,PULSE_MIRROR_WHOLE_MS} from '../server/services/pulse-breakdown-mirror.mjs';

const fakePool=()=>{
 const state={row:null,writes:0,touches:0};
 return {state,async query(sql,args=[]){
  if(/^CREATE TABLE/.test(sql))return {rows:[]};
  if(/^SELECT rows/.test(sql))return {rows:state.row?[state.row]:[]};
  if(/^INSERT INTO pulse_breakdown_mirror/.test(sql)){state.writes++;state.row={rows:JSON.parse(args[0]),content_hash:args[2],read_at:args[3]};return {rows:[]};}
  if(/^UPDATE pulse_breakdown_mirror SET read_at/.test(sql)){state.touches++;return {rows:[]};}
  throw new Error('unexpected SQL '+sql);
 }};
};
const row=(ref,createdAt,extra={})=>({ref,createdAt,status:'Open',...extra});
const quiet={warn(){},error(){}};

// A stand-in for Pulse: its list, and the changes read answered the way Pulse answers it.
function pulse(list){
 const state={list:[...list],version:100,calls:[],changed:new Map(),removed:[],wholeListReads:0,fail:null,unsupported:false};
 return {state,
  change(item){state.version++;state.list=[item,...state.list.filter(other=>other.ref!==item.ref)].sort((a,b)=>a.createdAt<b.createdAt?1:-1);state.changed.set(item.ref,state.version);},
  archive(ref){state.version++;state.list=state.list.filter(other=>other.ref!==ref);state.removed.push({ref,version:state.version});},
  remove(ref){state.list=state.list.filter(other=>other.ref!==ref);},
  readChanges:async({since})=>{
   state.calls.push(since);
   if(state.fail)throw new Error(state.fail);
   if(state.unsupported)return null;
   const cursor=String(state.version);
   if(since==null)return {cursor,total:state.list.length,full:true,removed:[],rows:state.list.map(item=>({...item}))};
   const from=Number(since);
   return {cursor,total:state.list.length,full:false,
    rows:state.list.filter(item=>(state.changed.get(item.ref)||0)>from).map(item=>({...item})),
    removed:state.removed.filter(item=>item.version>from).map(item=>item.ref)};
  },
  readFeed:async()=>{state.wholeListReads++;return state.list.map(item=>({...item}));},
 };
}

test('changed rows are replaced where they stand, new rows added, removed rows dropped, newest first',()=>{
 const rows=[row('BD3','2026-12-03 10:00:00'),row('BD2','2026-12-02 10:00:00'),row('BD1','2026-12-01 10:00:00')];
 const next=applyBreakdownChanges(rows,{rows:[row('BD2','2026-12-02 10:00:00',{status:'Closed'}),row('BD4','2026-12-04 09:00:00')],removed:['BD1']});
 assert.deepEqual(next.map(item=>item.ref),['BD4','BD3','BD2']);
 assert.equal(next[2].status,'Closed');
 assert.equal(rows.length,3,'the list handed in is not changed');assert.equal(rows[1].status,'Open');
});

test('after the first whole read the copy asks Pulse only for changes and stays the same list as Pulse holds',async()=>{
 let time=Date.parse('2026-12-29T06:00:00Z');const pool=fakePool();
 const source=pulse([row('BD2','2026-12-02 10:00:00'),row('BD1','2026-12-01 10:00:00')]);
 const mirror=createPulseBreakdownMirror({pool,readFeed:source.readFeed,readChanges:source.readChanges,now:()=>time,log:quiet});
 await mirror.refresh();
 assert.deepEqual(source.state.calls,[null],'the first read is the whole list');
 assert.deepEqual(await mirror.read(),source.state.list);
 assert.equal(pool.state.writes,1);

 time+=60_000;await mirror.refresh();
 assert.deepEqual(source.state.calls,[null,'100']);
 assert.equal(pool.state.writes,1,'nothing changed, nothing written');assert.equal(pool.state.touches,1);
 const before=await mirror.read();

 source.change(row('BD3','2026-12-03 08:00:00'));
 source.change(row('BD1','2026-12-01 10:00:00',{status:'Closed'}));
 source.archive('BD2');
 time+=60_000;await mirror.refresh();
 const after=await mirror.read();
 assert.deepEqual(after,source.state.list);
 assert.deepEqual(after.map(item=>item.ref),['BD3','BD1']);
 assert.notEqual(after,before,'a changed list is a new list: a reader holding the old one is not changed under its hands');
 assert.equal(before.length,2);
 assert.equal(source.state.wholeListReads,0,'the old whole-list read is never used');
 assert.equal(pool.state.writes,1,'a changed list is stored at most every 30 minutes');
 assert.equal(PULSE_MIRROR_STORE_MS,30*60_000);
 time+=PULSE_MIRROR_STORE_MS;source.change(row('BD4','2026-12-04 08:00:00'));await mirror.refresh();
 assert.equal(pool.state.writes,2);
 assert.deepEqual(pool.state.row.rows,source.state.list,'what is stored is the list as it stands');
 assert.equal(mirror.status().changes.inUse,true);
});

test('a breakdown deleted in Pulse is caught by the count and the whole list is read again',async()=>{
 let time=Date.parse('2026-12-29T06:00:00Z');
 const source=pulse([row('BD2','2026-12-02 10:00:00'),row('BD1','2026-12-01 10:00:00')]);
 const mirror=createPulseBreakdownMirror({pool:fakePool(),readFeed:source.readFeed,readChanges:source.readChanges,now:()=>time,log:quiet});
 await mirror.refresh();
 source.remove('BD1');
 time+=60_000;await mirror.refresh();
 assert.deepEqual(source.state.calls,[null,'100',null]);
 assert.deepEqual((await mirror.read()).map(item=>item.ref),['BD2']);
});

test('the whole list is read again every 30 minutes as a safeguard',async()=>{
 let time=Date.parse('2026-12-29T06:00:00Z');
 const source=pulse([row('BD1','2026-12-01 10:00:00')]);
 const mirror=createPulseBreakdownMirror({pool:fakePool(),readFeed:source.readFeed,readChanges:source.readChanges,now:()=>time,log:quiet});
 await mirror.refresh();
 time+=PULSE_MIRROR_WHOLE_MS-1;await mirror.refresh();
 time+=1;await mirror.refresh();
 assert.deepEqual(source.state.calls,[null,'100',null]);
});

test('a Pulse that does not answer the changes read is read the old way, and asked again ten minutes later',async()=>{
 let time=Date.parse('2026-12-29T06:00:00Z');
 const source=pulse([row('BD1','2026-12-01 10:00:00')]);source.state.unsupported=true;
 const mirror=createPulseBreakdownMirror({pool:fakePool(),readFeed:source.readFeed,readChanges:source.readChanges,now:()=>time,log:quiet});
 await mirror.refresh();
 assert.equal(source.state.wholeListReads,1);assert.deepEqual(await mirror.read(),source.state.list);
 time+=60_000;await mirror.refresh();
 assert.equal(source.state.calls.length,1,'not asked again within ten minutes');assert.equal(source.state.wholeListReads,2);
 source.state.unsupported=false;source.change(row('BD2','2026-12-02 10:00:00'));
 time+=10*60_000;await mirror.refresh();
 assert.deepEqual(source.state.calls,[null,null],'once Pulse knows the read, it starts with the whole list');
 assert.deepEqual(await mirror.read(),source.state.list);
 time+=60_000;await mirror.refresh();
 assert.equal(source.state.calls.at(-1),'101');assert.equal(source.state.wholeListReads,2);

 // A changes read that fails in the middle of the day: the old read carries on, the cursor is dropped.
 source.state.fail='Pulse request failed (500).';source.change(row('BD3','2026-12-03 10:00:00'));
 time+=60_000;await mirror.refresh();
 assert.equal(source.state.wholeListReads,3);assert.deepEqual(await mirror.read(),source.state.list);
 assert.match(mirror.status().changes.lastError,/500/);assert.equal(mirror.status().changes.inUse,false);
});

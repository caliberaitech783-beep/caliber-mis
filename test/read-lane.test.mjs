// Read lane (server/services/read-lane.mjs, 12 Dec 2026). Rules held here:
// 1. Only the four batch page reads the screens repeat are in the lane; saves, closes, sub-pages and every other
//    route pass straight through, even while the lane is full.
// 2. At most `max` page reads run at once; the rest run in arrival order, each answered exactly as it would be alone.
// 3. A page read whose browser left while it waited is never run.
// 4. A page read that waited runs with its own request context (login and site scope), not the one that freed it.
// 5. MIS_READ_LANE_MAX=off lets every page read run at once, as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createReadLane,readLaneMax,inReadLane} from '../server/services/read-lane.mjs';

const ID='3f2a9c1e-5b7d-4e8a-9c21-7d4e5f6a8b90';
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

test('only the four repeated batch page reads are in the lane',()=>{
 const inLane=(method,path)=>inReadLane({method,path});
 assert.equal(inLane('GET','/api/vlb-batches/'+ID),true);
 assert.equal(inLane('GET','/api/vlb-batches'),true);
 assert.equal(inLane('GET','/api/scan-batches/'+ID),true);
 assert.equal(inLane('GET','/api/scan-batches'),true);
 for(const [method,path] of [
  ['POST','/api/scan-cards/'+ID+'/auto-save'],['POST','/api/vlb-batches/'+ID+'/close'],['POST','/api/vlb-batches'],
  ['GET','/api/vlb-batches/'+ID+'/card-counts'],['GET','/api/vlb-batches/'+ID+'/fleet'],['GET','/api/vlb-batches/approvals'],
  ['GET','/api/vlb-batches/preview'],['GET','/api/scan-batches/'+ID+'/report'],['GET','/api/scan-batches/equipment-assignment-check'],
  ['PUT','/api/scan-cards/'+ID],['GET','/api/log-books/options'],['GET','/api/health'],
 ])assert.equal(inLane(method,path),false,method+' '+path);
});

test('the lane size: the pool less 4, at least 2, or what MIS_READ_LANE_MAX says',()=>{
 assert.equal(readLaneMax({},10),6);
 assert.equal(readLaneMax({},20),16);
 assert.equal(readLaneMax({},6),2);
 assert.equal(readLaneMax({},3),2);
 assert.equal(readLaneMax({MIS_READ_LANE_MAX:'3'},10),3);
 for(const off of ['off','0','false','no','OFF'])assert.equal(readLaneMax({MIS_READ_LANE_MAX:off},10),0,off);
 assert.equal(readLaneMax({MIS_READ_LANE_MAX:'lots'},10),6,'a value it cannot read keeps the default');
 assert.equal(readLaneMax({MIS_READ_LANE_MAX:'500'},10),6);
});

async function harness(t,{max,holdMs=60}={}){
 const context=new AsyncLocalStorage();
 const lane=createReadLane({max});
 let running=0,most=0;const order=[];
 const app=express();
 app.use((req,res,next)=>context.run({login:req.get('x-login')||'?'},next));
 app.use(lane);
 const page=async(req,res)=>{
  running++;most=Math.max(most,running);order.push(req.query.n);
  await pause(Number(req.query.hold||holdMs));
  running--;
  res.json({n:req.query.n,login:context.getStore()?.login,path:req.path});
 };
 app.get('/api/vlb-batches/:id',page);
 app.get('/api/scan-batches',page);
 app.post('/api/scan-cards/:id/auto-save',(req,res)=>res.json({saved:true,running}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const base='http://127.0.0.1:'+server.address().port;
 const get=(n,{login='alice',hold}={})=>fetch(base+'/api/vlb-batches/'+ID+'?n='+n+(hold?'&hold='+hold:''),{headers:{'x-login':login}}).then(r=>r.json());
 return {base,get,lane,order,stats:()=>({running,most})};
}

test('at most max page reads at once, the rest in arrival order, each answered as alone',async t=>{
 const h=await harness(t,{max:2});
 const answers=await Promise.all(['1','2','3','4','5','6'].map(n=>h.get(n,{login:'user'+n})));
 assert.equal(h.stats().most,2,'never more than two page reads at once');
 assert.deepEqual(answers.map(a=>a.n),['1','2','3','4','5','6'],'every read answered');
 assert.deepEqual(h.order.slice(2),['3','4','5','6'],'the waiting reads ran in arrival order');
 for(const a of answers)assert.equal(a.login,'user'+a.n,'read '+a.n+' kept its own login while it waited');
 const status=h.lane.status();
 assert.equal(status.running,0);assert.equal(status.waiting,0);assert.equal(status.passed,6);assert.equal(status.waited,4);
});

test('a save passes straight through while the lane is full',async t=>{
 const h=await harness(t,{max:1,holdMs:300});
 const reads=Promise.all([h.get('1'),h.get('2'),h.get('3')]);
 await pause(50);
 const started=Date.now();
 const save=await fetch(h.base+'/api/scan-cards/'+ID+'/auto-save',{method:'POST'}).then(r=>r.json());
 assert.equal(save.saved,true);
 assert.ok(Date.now()-started<200,'the save did not wait for the page reads ('+(Date.now()-started)+' ms)');
 await reads;
});

test('a page read whose browser left while it waited is never run',async t=>{
 const h=await harness(t,{max:1,holdMs:200});
 const first=h.get('1');
 await pause(30);
 // Second read: the browser gives up while it waits in the lane.
 const url=new URL(h.base+'/api/vlb-batches/'+ID+'?n=gone');
 await new Promise(resolve=>{
  const request=http.get({host:url.hostname,port:url.port,path:url.pathname+url.search},()=>{});
  request.on('error',()=>resolve());
  setTimeout(()=>{request.destroy();resolve();},40);
 });
 const third=h.get('3');
 await Promise.all([first,third]);
 await pause(20);
 assert.deepEqual(h.order,['1','3'],'the abandoned read never ran');
 assert.equal(h.lane.status().passed,3,'the abandoned read did reach the lane');
 assert.equal(h.lane.status().running,0,'its place was given back');
 assert.equal(h.lane.status().waiting,0);
});

test('MIS_READ_LANE_MAX=off: every page read runs at once, as before',async t=>{
 const h=await harness(t,{max:readLaneMax({MIS_READ_LANE_MAX:'off'},10)});
 await Promise.all(['1','2','3','4','5'].map(n=>h.get(n)));
 assert.equal(h.stats().most,5);
 assert.equal(h.lane.status().passed,0,'nothing entered the lane');
});

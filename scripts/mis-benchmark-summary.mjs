// node scripts/mis-benchmark-summary.mjs before.json after.json [--enforce]
// Each file is the output of MIS_LOCAL_BENCH=1 node test/speed-gate.test.mjs.
import {readFileSync} from 'node:fs';
import {operationLimits} from '../shared/mis-workflow-targets.mjs';
import assert from 'node:assert/strict';

const [beforePath,afterPath,mode]=process.argv.slice(2);
const read=file=>JSON.parse(readFileSync(file,'utf8').trim().split('\n').at(-1));
const before=read(beforePath),after=read(afterPath);
const names={List:'Batch list',Scan:'Open scan batch',Open:'Open batch',Report:'View report',
 'Cold report':'View report',Save:'Card auto-save',Retry:'Card auto-save',Refresh:'Scan progress',
 Close:'Close batch',Reopen:'Reopen batch',Preview:'Card preview',Lock:'Lock batch',Correction:'Request correction'};
const failures=[];
const namesOf=rows=>[...new Set(rows.map(r=>r.name))];
assert.deepEqual(namesOf(before),namesOf(after));
assert.ok(before.length);
const percentile=(rows,p,field='ms')=>rows.map(r=>r[field]).sort((a,b)=>a-b)[Math.ceil(rows.length*p)-1];
console.log('| Local operation | Runs | Before ms | After ms | Change | SQL before / after | Bytes before / after |');
console.log('|---|---:|---:|---:|---:|---:|---:|');
for(const name of namesOf(before)){
 const [a,b]=[before,after].map(rows=>rows.filter(r=>r.name===name));
 assert.deepEqual(a.map(r=>r.round),b.map(r=>r.round));
 for(const r of [...a,...b])assert.ok(Number.isFinite(r.ms)&&r.ms>0);
 const old=percentile(a,.5),current=percentile(b,.5);
 const pair=field=>[a,b].map(rows=>percentile(rows,.5,field)).join(' / ');
 console.log('| '+[name,b.length,Math.round(old),Math.round(current),Math.round(100*(current/old-1))+'%',pair('queries'),name!=='Preview'&&b[0].bytes?pair('bytes'):'—'].join(' | ')+' |');
 const target=operationLimits[names[name]];
 if(mode==='--enforce'&&target){
  if(b.length<100)failures.push(name+' needs 100 samples');
  else if(percentile(b,.95)>target)failures.push(name+' p95 exceeded '+target+' ms');
 }
}
if(mode==='--enforce'){
 for(const name of ['List','Scan','Open','Report','Save','Retry','Refresh','Close']){
  if(!namesOf(after).includes(name))failures.push(name+' missing');
 }
 assert.deepEqual(failures,[]);
}

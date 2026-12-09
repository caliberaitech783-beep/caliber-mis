// Owner, 7 Dec 2026: a vehicle or machine in the wrong category is moved to VLB, ELB, LMV or DLB on Machine Roster,
// after an OTP. The move is kept in the MIS only, and Pulse's copy of the machine does not undo it.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {registerCategoryTransfer} from '../server/routes/category-transfer.mjs';
import {applyPulseSnapshot} from '../server/routes/pulse-master-sync.mjs';
import {TRANSFER_CATEGORIES,transferRequestIssue} from '../shared/category-transfer.mjs';
import {assetBookKind,bookCategoryIssue,isDrillByItself,isLmv,isNoTripVehicle,masterCategory} from '../shared/equipment-kind.mjs';
import {logBookAssets} from '../src/log-book-asset-options.mjs';
import {searchSiteDoors} from '../src/door-search.mjs';
import {isDrillMachine} from '../shared/drill-log-book.mjs';
import {siteRoster} from '../shared/batch-fleet-coverage.mjs';
import {machineRoster} from '../shared/machine-roster.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
import {automationForEventKey} from '../server/services/automation-switches.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {categoryTransferMobile,categoryTransferRecipient} from '../server/rules/category-transfer-otp-routing.mjs';

const SASTI='Sasti OC',MAJRI='Majri OC';

test('the four categories and their hours',()=>{
 assert.deepEqual(TRANSFER_CATEGORIES.map(one=>[one.code,one.hours]),[['VLB',8],['ELB',8],['LMV',12],['DLB',12]]);
 assert.equal(transferRequestIssue({assetIds:['1'],to:'lmv',reason:'Wrong category in master'}),'');
 assert.match(transferRequestIssue({assetIds:[],to:'lmv',reason:'Other'}),/Select/);
 assert.match(transferRequestIssue({assetIds:['1'],to:'bus',reason:'Other'}),/category/);
 assert.match(transferRequestIssue({assetIds:['1'],to:'lmv',reason:'Other',remark:''}),/remark/);
});

test('a transferred machine belongs to its new book only',()=>{
 const bolero={door:'B1',category:'VEHICLE',group:'Bolero',currentLocation:SASTI,misCategory:'lmv'};
 assert.equal(isLmv(bolero),true);assert.equal(isNoTripVehicle(bolero),true);
 assert.equal(bookCategoryIssue(bolero,'lmv'),'');
 assert.match(bookCategoryIssue(bolero,'vehicle'),/B1 was transferred to LMV in the MIS/);
 const rig={door:'DR1',category:'EQUIPMENT',group:'Drill',currentLocation:SASTI,misCategory:'dlb'};
 assert.equal(isDrillMachine(rig),true);assert.equal(assetBookKind(rig),'dlb');
 for(const kind of ['vehicle','equipment','lmv'])assert.match(bookCategoryIssue(rig,kind),/transferred to DLB/);
 assert.equal(isDrillMachine({group:'Drill',misCategory:'equipment'}),false);
 const was={door:'L9',category:'LMV',lmv:true,group:'Camper',currentLocation:SASTI,misCategory:'vehicle'};
 assert.equal(isLmv(was),false);assert.equal(isNoTripVehicle(was),false);
 const coverage=siteRoster([{id:'1',...bolero},{id:'2',...rig},{id:'3',...was}],SASTI);
 assert.deepEqual([coverage.vehicle.map(m=>m.door),coverage.equipment.length,coverage.lmv.map(m=>m.door)],[['L9'],0,['B1']]);
 const roster=machineRoster([['1',bolero],['2',rig],['3',was]]);
 assert.deepEqual([roster.total.vlb,roster.total.elb,roster.total.lmv,roster.total.dlb],[1,0,1,1]);
 assert.equal(roster.machines.every(m=>m.transferred),true);
});

// 9 Dec 2026: "Remove all drill machines from the ELB section" (drill entries are made in DLB).
test('a drill belongs to DLB by itself, with no transfer, and is out of ELB everywhere',()=>{
 const drill={door:'LDM-28',category:'Equipment',group:'Drill Machine',currentLocation:SASTI};
 const excavator={door:'EX-1',category:'Equipment',group:'Excavator',currentLocation:SASTI};
 assert.equal(isDrillByItself(drill),true);assert.equal(assetBookKind(drill),'dlb');assert.equal(masterCategory(drill),'dlb');
 assert.match(bookCategoryIssue(drill,'equipment'),/LDM-28 is a drill machine, so it cannot be on an ELB card\. Enter it in the Drill Log Book/);
 assert.match(bookCategoryIssue(drill,'vehicle'),/drill machine/);
 assert.equal(bookCategoryIssue(excavator,'equipment'),'');
 // A drill with no category in the master was guessed Equipment by its group; it is DLB too.
 assert.equal(assetBookKind({door:'D2',group:'DRILL',currentLocation:SASTI}),'dlb');
 // The ELB door list and door search, on the options as the server sends them to the forms.
 const options={assets:[{id:'1',door:'LDM-28',name:'Drill Machine',group:'Drill Machine',category:'Equipment',kind:assetBookKind(drill),site:SASTI},
  {id:'2',door:'EX-1',name:'Excavator',group:'Excavator',category:'Equipment',kind:'equipment',site:SASTI},
  {id:'3',door:'LDM-33',name:'D75K',group:'',category:'Equipment',kind:'dlb',site:SASTI}]};
 assert.deepEqual(logBookAssets(options,'equipment',SASTI).map(a=>a.door),['EX-1']);
 assert.deepEqual(searchSiteDoors(options.assets,'equipment',SASTI,'LDM'),[]);
 // Batch close asks no ELB answer for it, and Machine Roster counts it under DLB, not transferred.
 const coverage=siteRoster([{id:'1',...drill},{id:'2',...excavator}],SASTI);
 assert.deepEqual(coverage.equipment.map(m=>m.door),['EX-1']);
 const roster=machineRoster([['1',drill],['2',excavator]]);
 assert.deepEqual([roster.total.elb,roster.total.dlb],[1,1]);
 assert.equal(roster.machines.find(m=>m.door==='LDM-28').transferred,false);
 // An LDM door is a drill even when nothing in its record says drill (Jayant, 9 Dec 2026).
 for(const ldm of [{door:'LDM11',equipmentName:'LDM11- CLG922ELC0423397',category:'Equipment',group:'Excavator',currentLocation:SASTI},
  {equipmentName:'LDM18 - 123543',category:'Equipment',currentLocation:SASTI},{door:'LDM-28',category:'Equipment',currentLocation:SASTI},
  {id:'9',door:'LDM16',name:'CLG922ELC1023489',category:'Equipment',kind:'equipment',site:SASTI}]){
  assert.equal(isDrillMachine(ldm),true);assert.equal(assetBookKind(ldm),'dlb');assert.match(bookCategoryIssue(ldm,'equipment'),/drill machine/);
 }
 assert.equal(isDrillMachine({door:'LD-5',equipmentName:'Loader LDMX',category:'Equipment'}),false);
 assert.deepEqual(searchSiteDoors([{id:'9',door:'LDM16',name:'CLG922ELC1023489',category:'Equipment',kind:'equipment',site:SASTI}],'equipment',SASTI,'LDM'),[]);
 // A transfer on Machine Roster still wins: a machine taken for a drill by its name is moved back to ELB.
 const back={...drill,misCategory:'equipment'};
 assert.equal(isDrillByItself(back),false);assert.equal(bookCategoryIssue(back,'equipment'),'');assert.equal(assetBookKind(back),'equipment');
 // A drill Pulse keeps as Vehicle or LMV stays in that book.
 const van={door:'V7',category:'Vehicle',group:'Drill Service Van',currentLocation:SASTI};
 assert.equal(isDrillByItself(van),false);assert.equal(assetBookKind(van),'vehicle');assert.equal(bookCategoryIssue(van,'vehicle'),'');
 assert.equal(isDrillByItself({door:'L1',category:'LMV',group:'Drill crew camper'}),false);
});

test('each site of the owner\'s list has its own OTP number; any other site has none',()=>{
 assert.deepEqual(['Majri OC','Sasti OC','Dhoptala OC (2nd)','Dudhichua East OC','Dudhichua OC','Jayant OC','Gauri Pauni OC (2nd)'].map(categoryTransferMobile),
  ['9370551983','7397934224','9392864944','8999764370','9170731344','9936297751','7463036212']);
 assert.equal(categoryTransferMobile('Lalpeth OC'),'');
 assert.equal(categoryTransferRecipient(['Sasti OC','Sasti OB']),'7397934224');
 assert.throws(()=>categoryTransferRecipient(['Sasti OC','Majri OC']),/one site at a time/);
 assert.throws(()=>categoryTransferRecipient(['Sasti OC','Lalpeth OC']),/one site at a time/);
});

async function setup({linked=true,whatsappWorks=true,site=SASTI}={}){
 const db=new PGlite();
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT NOT NULL,record_data JSONB NOT NULL)');
 const add=async record=>String((await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Equipment master',$1::jsonb) RETURNING id",[JSON.stringify(record)])).rows[0].id);
 const bolero=await add({door:'B1',category:'VEHICLE',group:'Bolero',currentLocation:site});
 const tipper=await add({door:'T2',category:'VEHICLE',group:'Tipper',currentLocation:site});
 // The Sasti OTP number is registered to one MIS login, written with the country code.
 await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1::jsonb)",[JSON.stringify({login:'Approver',mobile:'+91 73979 34224'})]);
 const away=await add({door:'T40',category:'VEHICLE',group:'Tipper',currentLocation:MAJRI});
 const client={query:(sql,params)=>params?db.query(sql,params):db.exec(sql).then(results=>results.at(-1)),release(){}};
 const pool={query:client.query,connect:async()=>client};
 const sent=[],audits=[],texted=[];
 const app=express();app.use(express.json());app.use(enforceContentDeletionPolicy);
 registerCategoryTransfer(app,{pool,requireSession:(req,res,next)=>{req.session={login:req.get('x-login')||'sasti.mis',name:'Sasti MIS'};next();},
  getSiteScope:async()=>({sites:(site===SASTI?[SASTI]:[site,MAJRI]).map(canonicalSiteName)}),approver:()=>'default.approver',
  whatsapp:{send:async(to,otp)=>{if(!whatsappWorks)throw new Error('WhatsApp delivery is paused');texted.push({to,otp});return true;}},
  telegram:{send:async(login,message,key)=>{if(!linked)return false;sent.push({login,message,key});return true;}},
  audit:(req,line)=>audits.push(line)});
 const server=app.listen(0),base='http://127.0.0.1:'+server.address().port+'/api/caliber-recheck/category-transfers';
 const call=async(path='',body,headers={})=>{const response=await fetch(base+path,body?{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)}:{headers});return {status:response.status,...await response.json()};};
 const record=async id=>(await db.query('SELECT record_data FROM master_records WHERE id=$1',[id])).rows[0].record_data;
 const otp=()=>sent.at(-1).message.match(/OTP: (\d{6})/)[1];
 return {db,pool,ids:{bolero,tipper,away},sent,audits,texted,call,record,otp,close:async()=>{server.close();await db.close();}};
}
const ask=(ids,to='lmv')=>({assetIds:ids,to,reason:'LMV entered as Vehicle'});

test('nothing moves before the right OTP; the right one moves every ticked machine and keeps the history',async()=>{
 const s=await setup();
 try{
  const first=await s.call('/otp',ask([s.ids.bolero,s.ids.tipper]));
  assert.equal(first.status,200);assert.equal(first.message,'OTP sent.');
  assert.equal(JSON.stringify(first).match(/nitish|approver/i),null,'the answer names nobody');
  assert.deepEqual([s.sent[0].login,automationForEventKey(s.sent[0].key)],['approver','category-transfer-otp']);
  assert.equal(s.texted.length,0,'Telegram reached the number\'s login, so no WhatsApp');
  assert.match(s.sent[0].message,/Move to LMV \(12 Hrs\)[\s\S]*B1[\s\S]*T2[\s\S]*Asked by: Sasti MIS/);
  assert.equal((await s.record(s.ids.bolero)).misCategory,undefined);
  const wrong=await s.call('/verify',{requestId:first.requestId,otp:s.otp()==='000000'?'111111':'000000'});
  assert.equal(wrong.status,409);assert.match(wrong.error,/4 attempts left/);
  assert.equal((await s.record(s.ids.bolero)).misCategory,undefined);
  const other=await s.call('/verify',{requestId:first.requestId,otp:s.otp()},{'x-login':'someone.else'});
  assert.equal(other.status,409,'only the login that asked enters its OTP');
  const done=await s.call('/verify',{requestId:first.requestId,otp:s.otp()});
  assert.deepEqual([done.status,done.transferred],[200,2]);
  const moved=await s.record(s.ids.bolero);
  assert.deepEqual([moved.misCategory,moved.category],['lmv','VEHICLE'],'Pulse\'s own category is not changed');
  const register=await s.call('');
  assert.deepEqual(register.transfers.map(line=>[line.door,line.from,line.to]).sort(),[['B1','vehicle','lmv'],['T2','vehicle','lmv']]);
  assert.equal((await s.call('/verify',{requestId:first.requestId,otp:s.otp()})).status,409,'single use');
  assert.deepEqual(s.audits.map(line=>line.action),['Category transfer OTP sent','Category transfer']);
  // A rewrite of the record that knows nothing of the MIS keeps the transfer.
  await s.db.query("UPDATE master_records SET record_data=$2::jsonb WHERE id=$1",[s.ids.bolero,JSON.stringify({door:'B1',category:'VEHICLE',group:'Bolero',currentLocation:SASTI})]);
  assert.equal((await s.record(s.ids.bolero)).misCategory,'lmv');
 }finally{await s.close();}
});

test('refused: another site, already there, a second OTP within a minute, an approver with no Telegram, five wrong tries',async()=>{
 const s=await setup();
 try{
  assert.equal((await s.call('/otp',ask([s.ids.away]))).status,403);
  assert.match((await s.call('/otp',ask([s.ids.bolero],'vehicle'))).error,/already in VLB/);
  assert.equal(s.sent.length,0);
  const first=await s.call('/otp',ask([s.ids.bolero]));
  assert.equal((await s.call('/otp',ask([s.ids.bolero]))).status,429);
  const bad=s.otp()==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)await s.call('/verify',{requestId:first.requestId,otp:bad});
  assert.equal((await s.call('/verify',{requestId:first.requestId,otp:s.otp()})).status,409,'the right code is dead after five wrong ones');
  assert.equal((await s.record(s.ids.bolero)).misCategory,undefined);
 }finally{await s.close();}
 const unlinked=await setup({linked:false,whatsappWorks:false});
 try{
  const refused=await unlinked.call('/otp',ask([unlinked.ids.bolero]));
  assert.equal(refused.status,409);assert.match(refused.error,/has not connected Telegram/);
  assert.equal((await unlinked.db.query('SELECT 1 FROM mis_category_transfer_requests')).rows.length,0);
 }finally{await unlinked.close();}
});

test('a number with no Telegram gets the OTP on WhatsApp; a site off the list keeps the one approver',async()=>{
 const s=await setup({linked:false});
 try{
  const asked=await s.call('/otp',ask([s.ids.bolero]));
  assert.equal(asked.status,200);
  assert.equal(s.texted[0].to,'7397934224');
  assert.equal((await s.db.query('SELECT sent_to FROM mis_category_transfer_requests')).rows[0].sent_to,'WhatsApp, number ending 4224');
  assert.equal((await s.call('/verify',{requestId:asked.requestId,otp:s.texted[0].otp})).transferred,1);
 }finally{await s.close();}
 const other=await setup({site:'Lalpeth OC'});
 try{
  const mixed=await other.call('/otp',ask([other.ids.bolero,other.ids.away]));
  assert.equal(mixed.status,400);assert.match(mixed.error,/one site at a time/);
  assert.equal((await other.call('/otp',ask([other.ids.bolero]))).status,200);
  assert.deepEqual([other.sent[0].login,other.texted.length],['default.approver',0]);
 }finally{await other.close();}
});

test('for the people of Machine Roster only, and Pulse\'s copy keeps the transfer',()=>{
 const login=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const may=(pages,path,method)=>misRequestAllowed(login(pages),{path:'/api/caliber-recheck/category-transfers'+path,method});
 assert.equal(may(['Vehicle Log Book'],'','GET'),true);
 assert.equal(may(['Vehicle Log Book'],'/otp','POST'),true);
 assert.equal(may(['Vehicle Log Book'],'/verify','POST'),true);
 assert.equal(may(['Reports'],'/otp','POST'),false);
 assert.equal(typeof applyPulseSnapshot,'function');
 assert.match(readFileSync(new URL('../server/routes/pulse-master-sync.mjs',import.meta.url),'utf8'),/data\.misCategory=transferred/);
 assert.doesNotMatch(readFileSync(new URL('../src/category-transfer.jsx',import.meta.url),'utf8'),/nitish|tiwari/i);
});

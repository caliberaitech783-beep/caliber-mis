// Owner, 30 Nov 2026: "do a thorough check that if there is any doubt in c.id then it should ask it to check
// manually during the batch creation time. and also if there is mismatch in c.id and aform then also it should
// popup manually."
//  1. A trip card whose FORM A box is not the A Form no. of the person the Caliber ID belongs to waits for a person,
//     whether the box names another driver ('a-form-differs') or not ('a-form-mismatch').
//  2. Caliber ID Re-check lists saved cards of both kinds.
//  3. The Fetch box asks, in a pop-up, before it puts on a trip card a person whose A Form no. is not in the box.
//  4. The batch review opens a pop-up once for every card whose Caliber ID the scan held.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {transformWithOxc} from 'vite';
import {judgeCaliberId,caliberCheckMessage,aFormMismatch,aFormConfirmQuestion,CALIBER_HOLD_REASONS} from '../shared/caliber-id-check.mjs';
import {recheckSavedCard,canConfirmSaved,RECHECK_REASONS,RECHECK_REASON_ORDER} from '../shared/caliber-recheck.mjs';
import {registerErpEmployees} from '../server/routes/erp-employee-source.mjs';
import {caliberPromptDue} from '../src/scan-caliber-prompt.mjs';

const MAJRI='Majri OC';
const person=(id,number,name,designation,extra={})=>({id,master_name:'Employee master',record_data:{caliberId:'CMPL'+number,caliberCode:'CMLL'+number,name,currentDesignationName:designation,site:MAJRI,hrListed:true,hrLeft:false,status:'Active',...extra}});
const form=(id,aFormNo,number,site=MAJRI)=>({id,master_name:'A Form master',record_data:{aFormNo,employeeId:'CMLL'+number,site}});
const lists=()=>[
 person(1,4400,'DRIVER ONE','VOLVO DRIVER'),person(2,4401,'DRIVER TWO','TIPPER DRIVER'),
 person(3,7000,'NO FORM','VOLVO DRIVER'),person(4,14970,'HELPING HAND','HELPER'),person(5,8800,'GONE','VOLVO DRIVER',{hrLeft:true,status:'Left'}),
 person(6,9100,'TWO FORMS','VOLVO DRIVER'),
 form(101,'12',4400),form(102,'15',4401),form(103,'88',14970),form(104,'66',8800),form(105,'300/301',9100),
];
const judge=(input,masters=lists())=>judgeCaliberId(masters,{location:MAJRI,...input});

test('a FORM A box that is not the A Form no. of the Caliber ID\'s person stops the card',()=>{
 assert.ok(CALIBER_HOLD_REASONS.includes('a-form-mismatch'));
 // The box names nobody in the register, a helper, or a person who left: still not this driver's A Form no.
 for(const aForm of ['999','88','66']){
  const verdict=judge({read:'4400',aForm});
  assert.equal(verdict.employee,null,'FORM A box '+aForm);assert.equal(verdict.check.reason,'a-form-mismatch');
  assert.deepEqual([verdict.check.own,verdict.check.boxNo],[['12'],aForm]);
 }
 assert.equal(caliberCheckMessage(judge({read:'4400',aForm:'999'}).check),'Scan read 4400. This is DRIVER ONE, VOLVO DRIVER. The A Form no. of DRIVER ONE at Majri OC is 12, but the FORM A box says 999. Check the card and choose the driver from the list.');
 assert.equal(caliberCheckMessage(judge({read:'9100',aForm:'999'}).check),'Scan read 9100. This is TWO FORMS, VOLVO DRIVER. The A Form no. of TWO FORMS at Majri OC is 300 or 301, but the FORM A box says 999. Check the card and choose the driver from the list.');
 // The box naming another working driver keeps its own reason and words.
 assert.equal(judge({read:'4400',aForm:'15'}).check.reason,'a-form-differs');
 // The box agrees, is blank, or has no number: the card goes on.
 for(const aForm of ['12','A12','012','','A','-'])assert.equal(judge({read:'4400',aForm}).employee?.id,1,'FORM A box '+(aForm||'(blank)'));
 assert.equal(judge({read:'9100',aForm:'301'}).employee.id,6,'either of two A Form numbers');
 // A driver with no A Form no. in the register cannot be compared: only a box naming another driver stops him.
 assert.equal(judge({read:'7000',aForm:'999'}).employee.id,3);
 assert.equal(judge({read:'7000',aForm:'15'}).check.reason,'a-form-differs');
 // Without A Form Master nothing changes.
 assert.equal(judge({read:'4400',aForm:'999'},lists().filter(row=>row.master_name!=='A Form master')).employee.id,1);
});

test('aFormMismatch says whose box it is, or nothing when the box is his',()=>{
 const masters=lists(),of=number=>masters.find(row=>row.record_data.caliberId==='CMPL'+number).record_data;
 assert.equal(aFormMismatch(masters,{record:of(4400),aForm:'12',location:MAJRI}),null);
 assert.equal(aFormMismatch(masters,{record:of(4400),aForm:'',location:MAJRI}),null);
 assert.equal(aFormMismatch(masters,{record:of(7000),aForm:'999',location:MAJRI}),null);
 assert.deepEqual(aFormMismatch(masters,{record:of(4400),aForm:'999',location:MAJRI}),{no:'999',own:['12']});
 const other=aFormMismatch(masters,{record:of(4400),aForm:'15',location:MAJRI});
 assert.deepEqual([other.no,other.own,other.id,other.name],['15',['12'],'4401','DRIVER TWO']);
 assert.equal(aFormConfirmQuestion(of(4400),other,MAJRI),'The FORM A box on this card says 15: at Majri OC that is 4401 (DRIVER TWO), not DRIVER ONE. Check the paper card.');
 assert.equal(aFormConfirmQuestion(of(4400),aFormMismatch(masters,{record:of(4400),aForm:'999',location:MAJRI}),MAJRI),'The FORM A box on this card says 999, but the A Form no. of DRIVER ONE at Majri OC is 12. Check the paper card.');
});

test('Caliber ID Re-check lists a saved card whose FORM A box is not its driver\'s, and the site may confirm it',()=>{
 const card=(caliberId,aFormNo)=>({kind:'vehicle',site:MAJRI,date:'2026-11-20',employeeId:'',caliberId,aFormNo});
 const listed=recheckSavedCard(lists(),card('CMPL4400','999'));
 assert.equal(listed.reason,'a-form-mismatch');
 assert.equal(listed.line,'4400 is DRIVER ONE, VOLVO DRIVER. The A Form no. of DRIVER ONE at Majri OC is 12, but the FORM A box says 999.');
 assert.equal(RECHECK_REASONS['a-form-mismatch'],'FORM A is not this person\'s');
 assert.ok(RECHECK_REASON_ORDER.includes('a-form-mismatch'));
 assert.equal(canConfirmSaved(listed),true);
 assert.equal(recheckSavedCard(lists(),card('CMPL4400','12')),null);
 assert.equal(recheckSavedCard(lists(),{...card('CMPL4400','999'),kind:'equipment'}),null,'a job card has no FORM A box');
});

const lookupFixture=async({readAFormMasters}={})=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 for(const row of lists().filter(row=>row.master_name==='Employee master'))await db.query('INSERT INTO master_records(id,master_name,record_data) VALUES($1,$2,$3)',[row.id,row.master_name,JSON.stringify(row.record_data)]);
 const audits=[],app=express();app.use(express.json());
 app.use((req,res,next)=>{res.on('finish',()=>{if(req.audit)audits.push(req.audit)});next()});
 registerErpEmployees(app,{pool:{query:(sql,params)=>db.query(sql,params)},requireSession:(req,res,next)=>{req.session={login:'majri.operator'};next()},requireAdministrator:(req,res,next)=>next(),getSiteScope:async()=>({sites:null,label:'All sites'}),readAFormMasters:readAFormMasters||(async()=>lists())});
 const server=app.listen(0),base='http://127.0.0.1:'+server.address().port;
 const fetchId=async(caliberId,{scan=true,...body}={})=>{const r=await fetch(base+'/api/log-books/employee-lookup'+(scan?'?scan=1':''),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({caliberId,location:MAJRI,kind:'vehicle',...body})});return {status:r.status,body:await r.json()};};
 return {fetchId,audits,close:async()=>{server.close();await db.close();}};
};

test('the Fetch box asks before it puts a driver whose A Form no. is not in the FORM A box',async()=>{
 const f=await lookupFixture();
 try{
  const asked=await f.fetchId('4400',{aForm:'999'});
  assert.equal(asked.status,409);
  assert.equal(asked.body.error,'The FORM A box on this card says 999, but the A Form no. of DRIVER ONE at Majri OC is 12. Check the paper card.');
  assert.deepEqual(asked.body.confirmAForm,{name:'DRIVER ONE',box:'999',own:['12']});
  const colleague=await f.fetchId('4400',{aForm:'15'});
  assert.equal(colleague.status,409);assert.deepEqual(colleague.body.confirmAForm,{name:'DRIVER ONE',box:'15',own:['12'],other:{id:'4401',name:'DRIVER TWO'}});
  assert.equal(f.audits.length,0,'asking writes nothing');
  assert.equal((await f.fetchId('4400',{aForm:'999',confirmAForm:'yes'})).status,409,'only a plain yes counts');
  const yes=await f.fetchId('4400',{aForm:'999',confirmAForm:true});
  assert.equal(yes.status,200);assert.equal(yes.body.name,'DRIVER ONE');
  assert.deepEqual([f.audits.length,f.audits[0].action,f.audits[0].targetReference,f.audits[0].details.aForm],[1,'Confirm driver against FORM A','CMPL4400','999']);
  // Nothing to ask: the box is his, blank, a job card, a manual form, or a driver with no A Form no.
  assert.equal((await f.fetchId('4400',{aForm:'12'})).status,200);
  assert.equal((await f.fetchId('4400')).status,200);
  assert.equal((await f.fetchId('4400',{aForm:'999',kind:'equipment'})).status,200);
  assert.equal((await f.fetchId('4400',{aForm:'999',scan:false})).status,200);
  assert.equal((await f.fetchId('7000',{aForm:'999'})).status,200);
  // The box's own driver is fetched without a question.
  assert.equal((await f.fetchId('4401',{aForm:'15'})).status,200);
 }finally{await f.close();}
});

test('the Fetch box does not stop when the A Form register cannot be read',async()=>{
 const f=await lookupFixture({readAFormMasters:async()=>{throw new Error('down')}});
 try{assert.equal((await f.fetchId('4400',{aForm:'999'})).status,200);}finally{await f.close();}
});

// The Fetch box itself, compiled from its source and driven with stand-in hooks (as in test/caliber-id-check.test.mjs).
const lookupBox=async({answers,...props})=>{
 const source=readFileSync(new URL('../src/employee-id-lookup.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
 const {code}=await transformWithOxc(source,'employee-id-lookup.jsx',{jsx:{runtime:'classic'}});
 const slots=[],effects=[],timers=[],calls=[];let cursor=0;
 const useState=initial=>{const i=cursor++;if(!(i in slots))slots[i]=initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value}]};
 const useRef=initial=>{const i=cursor++;if(!(i in slots))slots[i]={current:initial};return slots[i]};
 const useEffect=(run,deps)=>{const i=cursor++,before=slots[i];if(!before||deps.some((dep,n)=>dep!==before[n])){slots[i]=deps;effects.push(run);}};
 const fetchStub=async(url,init)=>{const body=JSON.parse(init.body);calls.push({url,body});const answer=answers(body);return {ok:answer.status===200,status:answer.status,json:async()=>answer.body};};
 const Box=new Function('React','useState','useEffect','useRef','fetch','setTimeout','clearTimeout','AbortController',code+';return EmployeeIdLookup')(React,useState,useEffect,useRef,fetchStub,run=>{timers.push(run);return timers.length},()=>{},AbortController);
 const resolved=[];
 const render=()=>{cursor=0;const tree=Box({token:'t',location:MAJRI,onResolved:async employee=>{resolved.push(employee)},...props});for(const run of effects.splice(0))run();return tree;};
 const find=(tree,match)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(match(node))found.push(node);visit(node.props.children)};visit(tree);return found};
 return {render,find,calls,resolved,buttons:tree=>find(tree,n=>n.type==='button')};
};
const label=button=>[].concat(button.props.children).join('');
const text=node=>{const parts=[];const visit=n=>{if(Array.isArray(n))return n.forEach(visit);if(React.isValidElement(n))return visit(n.props.children);if(n!==null&&n!==undefined&&n!==false)parts.push(String(n))};visit(node);return parts.join('')};
const ASK={status:409,body:{error:'The FORM A box on this card says 15: at Majri OC that is 4401 (DRIVER TWO), not DRIVER ONE. Check the paper card.',confirmAForm:{name:'DRIVER ONE',box:'15',own:['12'],other:{id:'4401',name:'DRIVER TWO'}}}};

test('the Fetch box shows the FORM A question in a pop-up and sends the yes',async()=>{
 const answers=body=>body.confirmAForm===true?{status:200,body:{id:'1',name:'DRIVER ONE',caliberId:'CMPL4400'}}:ASK;
 const box=await lookupBox({answers,scanMode:true,suggestedId:'4400',aForm:'15'});
 let tree=box.render();
 await box.buttons(tree)[0].props.onClick({});
 assert.equal(box.calls[0].body.aForm,'15','the FORM A box goes with the number');assert.equal(box.calls[0].body.confirmAForm,undefined);
 tree=box.render();
 const popup=box.find(tree,n=>n.type==='dialog')[0];
 assert.ok(popup,'a pop-up opens');assert.equal(popup.props.open,true);
 assert.match(text(popup),/FORM A box does not match/);assert.match(text(popup),/that is 4401 \(DRIVER TWO\), not DRIVER ONE/);
 const [yes,correct]=box.find(popup,n=>n.type==='button');
 assert.equal(label(yes),'Yes, the paper card shows DRIVER ONE');assert.equal(label(correct),'Correct the number');
 assert.equal(box.resolved.length,0,'nobody is put on the card before the answer');
 await yes.props.onClick({});
 assert.deepEqual([box.calls[1].body.caliberId,box.calls[1].body.aForm,box.calls[1].body.confirmAForm],['4400','15',true]);
 assert.equal(box.resolved[0].name,'DRIVER ONE');
 tree=box.render();assert.equal(box.find(tree,n=>n.type==='dialog').length,0,'the pop-up closes once answered');
});

test('"Correct the number" closes the pop-up and puts nobody on the card',async()=>{
 const box=await lookupBox({answers:()=>ASK,scanMode:true,suggestedId:'4400',aForm:'15'});
 let tree=box.render();
 await box.buttons(tree)[0].props.onClick({});
 tree=box.render();
 const correct=box.find(box.find(tree,n=>n.type==='dialog')[0],n=>n.type==='button')[1];
 correct.props.onClick({});
 tree=box.render();
 assert.equal(box.find(tree,n=>n.type==='dialog').length,0);assert.equal(box.resolved.length,0);assert.equal(box.calls.length,1);
});

test('a helper whose A Form no. is also not in the box is asked both questions, and both yeses are sent',async()=>{
 const answers=body=>body.confirmDriver!==true?{status:409,body:{error:'This is HELPING HAND, HELPER. Confirm HELPING HAND drove this vehicle, or correct the number.',confirmDriver:{name:'HELPING HAND',designation:'HELPER'}}}
  :body.confirmAForm!==true?{status:409,body:{error:'The FORM A box on this card says 12, but the A Form no. of HELPING HAND at Majri OC is 88. Check the paper card.',confirmAForm:{name:'HELPING HAND',box:'12',own:['88']}}}
  :{status:200,body:{id:'4',name:'HELPING HAND',caliberId:'CMPL14970'}};
 const box=await lookupBox({answers,scanMode:true,suggestedId:'14970',aForm:'12'});
 let tree=box.render();
 await box.buttons(tree)[0].props.onClick({});
 tree=box.render();
 await box.buttons(tree).find(button=>label(button).startsWith('Yes, HELPING HAND')).props.onClick({});
 tree=box.render();
 const yes=box.find(box.find(tree,n=>n.type==='dialog')[0],n=>n.type==='button')[0];
 await yes.props.onClick({});
 assert.deepEqual(box.calls.map(call=>[call.body.confirmDriver,call.body.confirmAForm]),[[undefined,undefined],[true,undefined],[true,true]]);
 assert.equal(box.resolved[0].name,'HELPING HAND');
});

test('an operator\'s job card sends no FORM A box',async()=>{
 const box=await lookupBox({answers:()=>({status:200,body:{id:'1',name:'DRIVER ONE',caliberId:'CMPL4400'}}),scanMode:true,role:'operator',suggestedId:'4400',aForm:'15'});
 const tree=box.render();
 await box.buttons(tree)[0].props.onClick({});
 assert.equal(box.calls[0].body.aForm,undefined);
});

test('the batch review opens the Caliber ID pop-up once for each held card',()=>{
 const held={id:'c1',status:'review',raw_fields:{caliberCheck:{reason:'a-form-mismatch',at:MAJRI}}};
 const prompted=new Set();
 assert.equal(caliberPromptDue({card:held,draft:{employeeId:''},prompted,reviewPage:true}),true);
 prompted.add('c1');
 assert.equal(caliberPromptDue({card:held,draft:{employeeId:''},prompted,reviewPage:true}),false,'once');
 assert.equal(caliberPromptDue({card:{...held,id:'c2'},draft:{employeeId:'5'},prompted,reviewPage:true}),false,'a driver is already chosen');
 assert.equal(caliberPromptDue({card:{...held,id:'c3',raw_fields:{}},draft:{employeeId:''},prompted,reviewPage:true}),false,'the scan held nothing');
 assert.equal(caliberPromptDue({card:{...held,id:'c4'},draft:{employeeId:''},prompted,reviewPage:false}),false,'only on the review page');
 assert.equal(caliberPromptDue({card:{...held,id:'c5',status:'posted'},draft:{employeeId:''},prompted,reviewPage:true}),false,'a saved card');
 assert.equal(caliberPromptDue({card:{...held,id:'c6'},draft:{employeeId:''},prompted,reviewPage:true,otherDialog:true}),false,'not over another pop-up');
});

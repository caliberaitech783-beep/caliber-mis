// Machine Roster (owner, 25 Nov 2026): Masters, under Machine Category Re-check. The site-wise list of every vehicle and
// equipment the Equipment Master puts at a site, by book: VLB (Vehicle), ELB (Equipment) and LMV. The figures are the
// machines a batch of the site has to answer for (the batch page's machine coverage reads the same rule).
//
// Drawn in the owner's report steps: Step 1 one line per site, every figure opens Step 2 under it with those machines.
// The roster has no dates, so there is no date by shift step. Pulse's machine details are only read here.
// Category transfer (owner, 7 Dec 2026): a machine in the wrong book is ticked and moved to VLB, ELB, LMV or DLB after an
// OTP. The move is kept in the MIS only (server/routes/category-transfer.mjs).
// Rule: shared/machine-roster.mjs; route GET /api/caliber-recheck/roster.
import React,{useEffect,useRef,useState} from 'react';
import {ROSTER_VIEWS,machinesOf} from '../shared/machine-roster.mjs';
import CategoryTransferDialog from './category-transfer.jsx';
import {transferCategory} from '../shared/category-transfer.mjs';
import './caliber-recheck.css';
import './machine-roster.css';

const count=value=>Number(value||0).toLocaleString('en-IN');
const isTotal=row=>Boolean(row.total);
const EVERY='*';

export default function MachineRoster({session,ReportSection}){
 const [roster,setRoster]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [open,setOpen]=useState({site:'',view:''});
 const [pane,setPane]=useState('roster'),[ticked,setTicked]=useState(()=>new Set()),[moving,setMoving]=useState(null),[register,setRegister]=useState(null),[notice,setNotice]=useState('');
 // The Search button of Step 2: it narrows the lines of the list on screen.
 const [find,setFind]=useState(''),[searching,setSearching]=useState(false);
 const run=useRef(0);
 const api=async(path,unavailable,options={})=>{
  const response=await fetch(path,{...options,headers:{Authorization:`Bearer ${session.token}`,...(options.body?{'Content-Type':'application/json'}:{})}});
  const answer=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(answer.error||unavailable);
  return answer;
 };
 const load=async()=>{
  const mine=++run.current;setBusy(true);setError('');
  try{
   const answer=await api('/api/caliber-recheck/roster','The machine roster is unavailable.');
   if(run.current===mine){setRoster(answer);setTicked(new Set());}
   const moved=await api('/api/caliber-recheck/category-transfers','The category transfers are unavailable.');
   if(run.current===mine)setRegister(moved.transfers||[]);
  }catch(e){if(run.current===mine)setError(e.message);}
  finally{if(run.current===mine)setBusy(false);}
 };
 useEffect(()=>{void load();return()=>{run.current++};},[]);

 const sites=roster?.sites||[],total=roster?.total,machines=roster?.machines||[];
 const {site,view}=open,viewInfo=ROSTER_VIEWS.find(one=>one.key===view);
 const siteLabel=site===EVERY?'All sites':sites.find(row=>row.key===site)?.site||'';
 const listed=site?machinesOf(machines,site,view):[];
 const words=searching?find.trim().toLowerCase():'';
 const shown=words?listed.filter(m=>[m.site,m.door,m.registration,m.bookLabel,m.name,m.category,m.group,m.make,m.model,m.status].join(' ').toLowerCase().includes(words)):listed;
 // A book column is a link even at 0, as on the approved table; the other columns only when they hold a machine.
 const figure=key=>row=>row[key]>0||['vlb','elb','lmv','dlb'].includes(key)?<button type="button" className={'cr-figure'+(site===row.key&&view===key?' cr-figure-picked':'')} title={'Open: '+ROSTER_VIEWS.find(one=>one.key===key).label}
  onClick={event=>{event.stopPropagation();setTicked(new Set());setFind('');setOpen({site:row.key,view:key});}}>{count(row[key])}</button>:count(row[key]);
 const siteColumns=[{key:'site',label:'Site',value:row=>row.site},...ROSTER_VIEWS.map(one=>({key:one.key,label:one.label.replace(' (judged by group)',''),value:row=>row[one.key],render:figure(one.key)}))];
 const byId=new Map(machines.map(m=>[m.assetId,m]));
 const picked=listed.filter(m=>ticked.has(m.assetId));
 const tick=(id,on)=>setTicked(before=>{const next=new Set(before);if(on)next.add(id);else next.delete(id);return next;});
 const open1=(m,to='')=>{setNotice('');setMoving({machines:[m],to});};
 const code=key=>transferCategory(key)?.code||key;
 const hours=book=>({vlb:8,elb:8,lmv:12,dlb:12})[book];
 // Only a machine's latest transfer can be taken back, and only while it is still in that category.
 const latest=new Map();for(const line of register||[])if(!latest.has(line.assetId))latest.set(line.assetId,line.id);
 const kindOfBook={vlb:'vehicle',elb:'equipment',lmv:'lmv',dlb:'dlb'};
 const canTakeBack=line=>latest.get(line.assetId)===line.id&&byId.get(line.assetId)?.active&&kindOfBook[byId.get(line.assetId).book]===line.to;
 const registerColumns=[
  {key:'at',label:'Transferred on',value:r=>new Date(r.at).toLocaleString('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).replace(/\//g,'-')},
  {key:'site',label:'Site',value:r=>r.site},
  {key:'door',label:'Door / registration',value:r=>r.door,render:r=><strong>{r.door}</strong>},
  {key:'from',label:'From',value:r=>code(r.from)},
  {key:'to',label:'To',value:r=>code(r.to)},
  {key:'reason',label:'Reason',value:r=>r.reason+(r.remark?' · '+r.remark:'')},
  {key:'by',label:'Transferred by',value:r=>r.requestedBy},
  {key:'back',label:'Transfer back',value:r=>canTakeBack(r)?'Available':'',render:r=>canTakeBack(r)?<button type="button" className="ct-btn ct-small" onClick={()=>open1(byId.get(r.assetId),r.from)}>Transfer back</button>:'—'}];
 // The selection bar of the approved screen, above the list of Step 2.
 const books=['vlb','elb','lmv','dlb'].includes(view)?[view]:[...new Set(picked.map(m=>m.book))];
 const where=books.map(book=>code(kindOfBook[book])+' · '+hours(book)+' Hrs').join(', ');
 const bar=<div className="ct-bar">
  <strong>{count(picked.length)} ticked</strong>{where&&<span className="ct-where">in {where}</span>}
  <span className="ct-gap"/>
  <button type="button" className="ct-btn" disabled={!picked.length} onClick={()=>setTicked(new Set())}>Untick all</button>
  <button type="button" className="ct-btn ct-run" disabled={!picked.length} onClick={()=>{setNotice('');setMoving({machines:picked,to:''});}}>Transfer ticked{picked.length?' ('+count(picked.length)+')':''} →</button>
 </div>;
 const machineColumns=[{key:'pick',label:'Tick',value:m=>ticked.has(m.assetId)?'Yes':'',render:m=>m.active?<input type="checkbox" aria-label={'Select '+m.door} checked={ticked.has(m.assetId)} onChange={event=>tick(m.assetId,event.target.checked)}/>:'—'},
  ...(site===EVERY?[{key:'site',label:'Site',value:m=>m.site}]:[]),
  {key:'door',label:'Door / registration',value:m=>m.door,render:m=><><strong>{m.door}</strong>{m.registration&&m.registration!==m.door&&<small className="cr-sub">{m.registration}</small>}</>},
  {key:'book',label:'Book',value:m=>m.bookLabel,render:m=><><span className={'ct-book ct-book-'+m.book}>{m.bookLabel}</span>{m.transferred&&<small className="cr-sub">transferred in MIS</small>}</>},
  {key:'hours',label:'Shift Hrs',value:m=>hours(m.book),render:m=><span className="ct-hours">{hours(m.book)} Hrs</span>},
  {key:'name',label:'Equipment name',value:m=>m.name},
  {key:'category',label:'Equipment category',value:m=>m.category||'Not set',render:m=>m.categorySet?m.category:<small className="cr-sub">{m.category||'Not set'} · judged {m.bookLabel} by group</small>},
  {key:'group',label:'Equipment group',value:m=>m.group},
  {key:'make',label:'Make · model',value:m=>[m.make,m.model].filter(Boolean).join(' · ')},
  {key:'status',label:'Equipment status',value:m=>m.status},
  {key:'move',label:'Action',value:m=>m.active?'Transfer':'',render:m=>m.active?<button type="button" className="ct-btn ct-small" onClick={()=>open1(m)}>Transfer</button>:'—'}];

 return <section className="caliber-recheck machine-roster">
  <header className="cr-head">
   <div><h1>Machine Roster (Trip Card)</h1>
    <p>Every vehicle and equipment the Equipment Master puts at each site, by book: VLB, ELB, LMV and DLB. These are the machines every batch of the site has to answer for. A machine in the wrong category can be transferred here. The transfer is kept in MIS only; Pulse is not changed.</p></div>
   <button type="button" className="ct-btn" disabled={busy} onClick={()=>void load()}>{busy?'Reading…':'Refresh'}</button>
  </header>
  {error&&<p className="cr-error" role="alert">{error}</p>}
  {notice&&<p className="cr-notice" role="status">{notice}</p>}
  <div className="ct-panes" role="tablist" aria-label="Machine roster view">
   <button type="button" role="tab" aria-selected={pane==='roster'} onClick={()=>setPane('roster')}>Roster</button>
   <button type="button" role="tab" aria-selected={pane==='transfers'} onClick={()=>setPane('transfers')}>Category transfers{register?.length?<span className="ct-count">{count(register.length)}</span>:null}</button>
  </div>
  {pane==='transfers'&&<ReportSection key="category-transfers" reportKey="Category transfers" title="Category transfers" category="category-transfers" dataReady={!busy} recordDateFilter={false}
   description="Every machine moved to another book, newest first. Transfer back moves it again with a new OTP; no line is removed."
   rows={register||[]} columns={registerColumns} rowKey={r=>r.id} emptyMessage={busy?'Reading…':'No machine has been transferred yet.'}/>}
  {pane==='roster'&&<><ReportSection key="roster-sites" reportKey="Machine roster sites" title="Step 1 · Machine roster · All sites" category="machine-roster-sites" dataReady={!busy} recordDateFilter={false}
   description="One line per site: its active VLB, ELB, LMV and DLB machines. Press a figure for those machines; the All sites line opens every site together."
   rows={sites.length&&total?[...sites,total]:[]} columns={siteColumns} rowKey={row=>row.key} rowClassName={row=>(row.total?'tt-total':'')+(site&&row.key===site?' report-row-picked':'')} isTotalRow={isTotal}
   onRowClick={row=>{setTicked(new Set());setFind('');setOpen({site:row.key,view:'all'});}} emptyMessage={busy?'Reading the Equipment Master…':'No machine at your sites in the Equipment Master.'}/>
  {site&&viewInfo&&<ReportSection key={'roster-machines-'+site+'|'+view} reportKey="Machine roster machines" title={'Step 2 · Machine roster · '+siteLabel+' · '+viewInfo.label} category="machine-roster-machines" dataReady={!busy} recordDateFilter={false}
   description="One line per machine, as the Equipment Master holds it." rowClassName={m=>ticked.has(m.assetId)?'ct-ticked':''}
   headingControl={<><small className="ct-records">{count(shown.length)} record{shown.length===1?'':'s'}</small><button type="button" aria-pressed={searching} onClick={()=>{setSearching(on=>!on);setFind('');}}>Search</button></>}
   controls={listed.length>0?<>{searching&&<input type="search" className="ct-search" autoFocus value={find} onChange={event=>setFind(event.target.value)} placeholder="Search this list" aria-label="Search this list"/>}{bar}</>:null}
   rows={shown} columns={machineColumns} rowKey={m=>m.assetId} emptyMessage="No machine here."/>}
  </>}
  {moving&&<CategoryTransferDialog machines={moving.machines} initialTo={moving.to} api={api} onClose={()=>setMoving(null)}
   onDone={message=>{setMoving(null);setNotice(message);void load();}}/>}
 </section>;
}

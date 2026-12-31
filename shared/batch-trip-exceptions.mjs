export const TRIP_CLOSE_FROM='2027-01-01';
export const needsTripDecision=batch=>batch?.report_date>=TRIP_CLOSE_FROM&&['S1','S2','S3'].includes(batch.shift);
/* A gap belongs to the next loading on a particular card. Times are absolute
   minutes so the matching clock does not wrap at midnight. */
export const tripReasons=['Maintenance','Blasting','Access road closure','Other'];
export const gapClock=t=>new Date(t*60000+19800000).toISOString().slice(11,16);
export const roundGap=n=>Math.round(n*10)/10;
export function thresholds(total){
 return {review:Math.max(2,Math.ceil(total*15/100)),automatic:Math.max(5,Math.ceil(total*25/100)),minimum:45};
}
const distinct=rows=>new Set(rows.map(r=>r.vehicle)).size;
export function commonGaps(entries){
 const trips=new Map(),gaps=[],issues=[];
 for(const e of entries){
  const m=e['load-unload'];
  if(!e.vehicleKey||m.at==null||!(m.rawMinutes>0))continue;
  if(!trips.has(e.vehicleKey))trips.set(e.vehicleKey,[]);
  trips.get(e.vehicleKey).push([m.at/60000,m.at/60000+m.rawMinutes]);
 }
 for(const e of entries){
  const m=e['unload-load'];
  if(!m.counted)continue;
  const from=m.at/60000,to=from+m.rawMinutes;
  if(!e.vehicleKey||!m.rawBand||m.at==null||to<from||(trips.get(e.vehicleKey)||[]).some(([a,b])=>a<to&&b>from)){
   issues.push({book:e.book,door:e.door,sr:e.sr});continue;
  }
  gaps.push({id:e.id,vehicle:e.vehicleKey,door:e.door,book:e.book,sr:e.sr,from,to,bd:m.bd||0,prior:m.excepted||0,
   blocked:[...(m.bdParts||[]),...(m.exceptionParts||[])]});
 }
 const total=distinct(gaps),limits=thresholds(total),{minimum,review,automatic}=limits;
 const long=gaps.filter(g=>g.to-g.from>=minimum);
 // Membership can only grow on an unloading. At each such minute take the
 // vehicles that remain continuously idle for the entire next 45 minutes.
 const windows=[];
 for(const start of new Set(long.map(g=>g.from))){
  const members=long.filter(g=>g.from<=start&&g.to>=start+minimum);
  const count=distinct(members);
  if(count>=review)windows.push({start,count,members});
 }
 windows.sort((a,b)=>b.count-a.count||a.start-b.start);
 const groups=[],used=new Set();
 for(const w of windows){
  const members=w.members.filter(g=>!used.has(g.id));
  const count=distinct(members);
  if(count<review)continue;
  // Extend the period only while a fixed quorum spans it end to end.
  // A staggered arrival may still receive its own shorter overlap.
  const quorum=count>=automatic?automatic:review;
  let from=w.start,to=w.start+minimum;
  for(const a of new Set(members.map(g=>g.from))){
   const ends=new Map();
   for(const g of members)if(g.from<=a)ends.set(g.vehicle,Math.max(ends.get(g.vehicle)||0,g.to));
   if(ends.size<quorum)continue;
   const end=[...ends.values()].sort((x,y)=>y-x)[quorum-1];
   if(end-a>to-from){from=a;to=end;}
  }
  // Only the vehicles in this 45-minute cohort qualify. A separate
  // group that arrives later needs its own independently supported window.
  const rows=members;
  for(const g of rows)used.add(g.id);
  const reviewNeeded=count<automatic||rows.some(g=>g.bd>0)||count<rows.length;
  groups.push({from,to,start:w.start,count,rows,reviewNeeded});
 }
 groups.sort((a,b)=>a.from-b.from);
 return {total,limits,issues,groups};
}

export function gapCredit(g,group,allowance){
 const start=Math.max(group.from,g.from),end=Math.min(group.to,g.to);
 // First allocate the allowance to the common interval. Previously covered
 // minutes never move to another trip or extend the allowance.
 const until=Math.min(end,start+allowance);
 let cursor=start,minutes=0;
 for(const [a,b] of [...g.blocked].sort((x,y)=>x[0]-y[0])){
  if(g.from+a>cursor)minutes+=Math.max(0,Math.min(until,g.from+a)-cursor);
  cursor=Math.max(cursor,g.from+b);
  if(cursor>=until)break;
 }
 minutes+=Math.max(0,until-cursor);
 return {start,until,overlap:end-start,minutes:roundGap(minutes)};
}

const invalid=message=>{throw Object.assign(new Error(message),{status:409});};
const clean=v=>typeof v==='string'?v.trim().slice(0,400):'';
export function resolveTripDecision(plan,input){
 if(input?.answer==='no')return {answer:'no',events:[],decisions:[],matches:[]};
 if(input?.answer!=='yes')invalid('Answer the Trip Exception Time question before closing.');
 if(!Array.isArray(input.events)||!input.events.length||input.events.length>Math.max(1,plan.groups.length))invalid('Choose a stoppage event.');
 const events=input.events.map(item=>{
  const reason=item?.reason,allowance=item?.allowance,note=clean(item?.note);
  if(!tripReasons.includes(reason)||!Number.isInteger(allowance)||allowance<1||allowance>720)invalid('Choose a reason and enter 1 to 720 whole minutes.');
  if(reason==='Other'&&!note)invalid('Explain the other stoppage.');
  return {reason,allowance,note};
 });
 const decisions=[],best=new Map();
 for(const [index,group] of plan.groups.entries()){
  const choice=input.groups?.[index],event=choice?.event;
  if(!Number.isInteger(event)||!events[event])invalid('Select one event for each group.');
  const reviewed=group.reviewNeeded||choice.method!=='automatic';
  const note=clean(choice.note);
  if(reviewed&&(!['confirm','decline'].includes(choice.method)||!note))invalid('Review each flagged group and save a reason.');
  const included=new Set(reviewed&&Array.isArray(choice.include)?choice.include:[]);
  const rows=group.rows.filter(g=>!reviewed||choice.method==='confirm'&&included.has(g.id));
  if(reviewed&&choice.method==='confirm'&&!rows.length)invalid('Select at least one vehicle or choose No deduction.');
  decisions.push({event,method:choice.method,note,include:rows.map(g=>g.id)});
  for(const g of rows){
   const credit=gapCredit(g,group,events[event].allowance);
   const key=event+'|'+g.vehicle,previous=best.get(key);
   const match={...credit,event,index,id:g.id,vehicle:g.vehicle,from:g.from,to:g.to};
   if(!previous||credit.overlap>previous.overlap)best.set(key,match);
   else if(credit.overlap===previous.overlap)previous.tie=true;
  }
 }
 if(events.length>1&&new Set(decisions.map(d=>d.event)).size!==events.length)invalid('Assign each event to a group or remove unused events.');
 const matches=[...best.values()];
 for(const m of matches){
  if(m.tie)invalid('Two gaps fit equally well. Exclude one of the matching cards for '+plan.groups[m.index].rows.find(g=>g.id===m.id).door+'.');
  if(matches.some(x=>x!==m&&x.vehicle===m.vehicle&&x.start<m.until&&x.until>m.start))invalid('Two events overlap for one vehicle. Keep only one of those matches.');
 }
 return {answer:'yes',events,decisions,matches};
}

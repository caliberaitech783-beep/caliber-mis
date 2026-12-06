// Tab Usage (owner, 6 Dec 2026): "which are the tabs and subtabs not used in last 10 days, 20 days and 30 days plus ...
// and if some tabs are used ... and it has been clicked less than 20 times, also show that report also separately."
// Pure rules: what is counted as one tab, the list of every tab of the menu, and the lines of the report.

export const USAGE_WINDOWS=Object.freeze([10,20,30]);
export const FEW_CLICKS=20;
const TEXT_LIMIT=120;

export const usageText=value=>String(value??'').replace(/\s+/g,' ').trim().slice(0,TEXT_LIMIT);
// Only the Reports page has a report chosen inside it; every other page is counted by its own name.
export const usageTarget=(page,reportCategory='')=>({page:usageText(page),sub:usageText(page)==='Reports'?usageText(reportCategory):''});
export const usageKey=(page,sub='')=>sub?`${page}|${sub}`:String(page);

const DAY=86400000;
const dayNumber=key=>Math.round(Date.parse(`${key}T00:00:00Z`)/DAY);
export const daysBetween=(from,to)=>dayNumber(to)-dayNumber(from);

// Every tab and subtab of the sidebar, from the same groups the sidebar draws (src/main.jsx `erpMenuGroups`), asked
// for with every page allowed. A page opened from inside another (VLB Manual under Vehicle Log Book) is its subtab.
export function menuCatalogue(groups=[],labelFor=name=>name){
 const seen=new Set(),list=[];
 const add=(place,page,sub='')=>{const key=usageKey(page,sub);if(!page||seen.has(key))return;seen.add(key);list.push({key,page,sub,place});};
 add(['Dashboard'],'Dashboard');
 add(['Fleet reconciliation'],'Fleet reconciliation');
 const walk=(items,place)=>items.forEach(item=>{
  const label=typeof item==='string'?labelFor(item):item.label;
  if(item.children)return walk(item.children,[...place,label]);
  const page=typeof item==='string'?item:item.page;
  add([...place,label],page,usageTarget(page,item.reportCategory).sub);
  (item.activePages||[]).forEach(inner=>add([...place,label,labelFor(inner)],inner));
 });
 groups.forEach(group=>walk(group.pages||[],group.direct?[]:[group.name]));
 return list;
}

// days: [{day:'YYYY-MM-DD',page,sub,opens}] of the last 30 days; last: [{page,sub,day}] the latest day of each, ever.
// today and since are India dates. A window longer than the days counted so far is marked `partial`.
export function tabUsageReport({catalogue=[],days=[],last=[],today,since}={}){
 const counted=since?Math.max(1,daysBetween(since,today)+1):0;
 const lastDay=new Map(last.map(row=>[usageKey(row.page,row.sub),row.day]));
 const clicks=new Map();
 for(const row of days){
  const age=daysBetween(row.day,today);
  if(age<0||age>=USAGE_WINDOWS.at(-1))continue;
  const key=usageKey(row.page,row.sub),held=clicks.get(key)||USAGE_WINDOWS.map(()=>0);
  USAGE_WINDOWS.forEach((window,index)=>{if(age<window)held[index]+=Number(row.opens)||0;});
  clicks.set(key,held);
 }
 const known=new Set(catalogue.map(entry=>entry.key));
 // A screen that was opened but has no line in the menu (opened by a link or an address) is listed too, never dropped.
 const others=[...new Set([...lastDay.keys(),...clicks.keys()])].filter(key=>!known.has(key)).sort()
  .map(key=>{const [page,sub='']=key.split('|');return {key,page,sub,place:['Not in the menu',page,...(sub?[sub]:[])]};});
 const tabs=[...catalogue,...others].map(entry=>{
  const opened=lastDay.get(entry.key)||'',windowClicks=clicks.get(entry.key)||USAGE_WINDOWS.map(()=>0);
  return {key:entry.key,menu:entry.place[0]||'',tab:entry.place[1]||'',subtab:entry.place.slice(2).join(' › '),
   lastOpened:opened,daysSince:opened?daysBetween(opened,today):null,
   clicks:Object.fromEntries(USAGE_WINDOWS.map((window,index)=>[window,windowClicks[index]]))};
 });
 const lines=[
  ...USAGE_WINDOWS.map(window=>({id:`unused-${window}`,kind:'unused',window,partial:counted<window,
   label:window===USAGE_WINDOWS.at(-1)?`Not used in the last ${window} days or more`:`Not used in the last ${window} days`,
   tabs:tabs.filter(tab=>tab.clicks[window]===0)})),
  ...USAGE_WINDOWS.map(window=>({id:`few-${window}`,kind:'few',window,partial:counted<window,
   label:`Used in the last ${window} days, clicked less than ${FEW_CLICKS} times`,
   tabs:tabs.filter(tab=>tab.clicks[window]>0&&tab.clicks[window]<FEW_CLICKS)})),
  {id:'all',kind:'all',window:USAGE_WINDOWS.at(-1),partial:false,label:'All tabs and subtabs',tabs},
 ];
 return {today,since:since||'',counted,tabs,lines};
}

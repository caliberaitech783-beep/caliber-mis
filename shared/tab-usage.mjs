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

// A subtab inside a page (owner, 6 Dec 2026: "also count the subtabs inside each page"). The page itself tells which it
// shows: a strip of buttons marked role="tablist" or with a class ending in "tabs". A strip that only picks a site, a
// region or a shift is a filter of the same list, not a subtab, and is left out by its aria-label.
export const INNER_LIMIT=60;
const FILTER_STRIP=/(\bsites?|\bregions?|by site|by region|choices|Shift Master filter|Login options)$/i;
export const stripSkipped=label=>FILTER_STRIP.test(String(label||'').trim());
// "Pending (3)" and "All 12" are the tab "Pending" and "All": a count at the end is not part of the name.
export const tabLabel=text=>{let label=String(text??'').replace(/\s+/g,' ').trim(),before;do{before=label;label=label.replace(/[\s(·:…-]*[\d,.…]+\)?$/,'').trim();}while(label!==before);return label.slice(0,80);};
export const innerTabName=(strip,text)=>{const label=tabLabel(text);return label?usageText((String(strip||'').trim()?String(strip).trim()+' › ':'')+label):'';};
// What one request may carry: each name once, opened if any of its mentions was an opening.
export function innerItems(list){
 const held=new Map();
 for(const item of Array.isArray(list)?list:[]){const name=usageText(item?.name);if(!name)continue;held.set(name,Boolean(held.get(name))||item?.opened===true);if(held.size>=INNER_LIMIT)break;}
 return [...held].map(([name,opened])=>({name,opened}));
}
export const innerKey=(page,sub,inner)=>`${usageKey(page,sub)}#${inner}`;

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
// inner: {days:[{day,page,sub,name,opens}],last:[{page,sub,name,day}],seen:[{page,sub,name}],since} of the subtabs
// inside pages; a subtab is listed once a page has shown it. The days counted are those of whichever began later.
export function tabUsageReport({catalogue=[],days=[],last=[],today,since,inner=null}={}){
 const innerSince=inner?.since||'';
 if(inner&&innerSince&&since&&daysBetween(since,innerSince)>0)since=innerSince;
 const counted=since?Math.max(1,daysBetween(since,today)+1):0;
 const keyOf=row=>row.name?innerKey(row.page,row.sub,row.name):usageKey(row.page,row.sub);
 const lastDay=new Map([...last,...(inner?.last||[])].map(row=>[keyOf(row),row.day]));
 const clicks=new Map();
 for(const row of [...days,...(inner?.days||[])]){
  const age=daysBetween(row.day,today);
  if(age<0||age>=USAGE_WINDOWS.at(-1))continue;
  const key=keyOf(row),held=clicks.get(key)||USAGE_WINDOWS.map(()=>0);
  USAGE_WINDOWS.forEach((window,index)=>{if(age<window)held[index]+=Number(row.opens)||0;});
  clicks.set(key,held);
 }
 const known=new Set(catalogue.map(entry=>entry.key));
 // A screen that was opened but has no line in the menu (opened by a link or an address) is listed too, never dropped.
 const pageKeys=[...last,...days,...(inner?.seen||[]),...(inner?.last||[])].map(row=>usageKey(row.page,row.sub));
 const others=[...new Set(pageKeys)].filter(key=>!known.has(key)).sort()
  .map(key=>{const [page,sub='']=key.split('|');return {key,page,sub,place:['Not in the menu',page,...(sub?[sub]:[])]};});
 const pages=[...catalogue,...others];
 // Under each tab, the subtabs its page has shown, by name.
 const shown=new Map();
 for(const row of [...(inner?.seen||[]),...(inner?.last||[])]){const key=usageKey(row.page,row.sub);if(!shown.has(key))shown.set(key,new Set());shown.get(key).add(row.name);}
 const entries=pages.flatMap(entry=>[entry,...[...(shown.get(entry.key)||[])].sort().map(name=>({key:innerKey(entry.page,entry.sub,name),place:entry.place,inside:name}))]);
 const tabs=entries.map(entry=>{
  const opened=lastDay.get(entry.key)||'',windowClicks=clicks.get(entry.key)||USAGE_WINDOWS.map(()=>0);
  return {key:entry.key,menu:entry.place[0]||'',tab:entry.place[1]||'',subtab:entry.place.slice(2).join(' › '),inside:entry.inside||'',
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
 return {today,since:since||'',innerSince,counted,tabs,lines};
}

// The Excel of the report (owner, 6 Dec 2026: "add an excel download button in the Tab Usage report"): one workbook,
// a Summary sheet with the seven lines, then one sheet for each line with its tabs.
const SHEET_NAMES={unused:window=>`Not used ${window} days`,few:window=>`Few clicks ${window} days`,all:()=>'All tabs and subtabs'};
const indiaDate=date=>date?`${date.slice(8,10)}-${date.slice(5,7)}-${date.slice(0,4)}`:'';
export function tabUsageSheets(report){
 if(!report)return [];
 const partial=line=>line.partial?`Counted for ${report.counted} of ${line.window} days so far`:'';
 const title=`Tab Usage · ${indiaDate(report.today)} · counting began ${indiaDate(report.since)}`;
 const headings=['Menu','Tab','Subtab','Subtab inside the page','Last opened','Days since last opened',...USAGE_WINDOWS.map(window=>`Clicks in last ${window} days`)];
 return [
  {name:'Summary',title,columns:['Report','Tabs and subtabs','Note'].map(label=>({label})),rows:report.lines.map(line=>[line.label,line.tabs.length,partial(line)])},
  ...report.lines.map(line=>({name:SHEET_NAMES[line.kind](line.window),title:`${line.label}${line.partial?` · ${partial(line)}`:''}`,columns:headings.map(label=>({label})),
   rows:line.tabs.map(tab=>[tab.menu,tab.tab,tab.subtab,tab.inside,tab.lastOpened?indiaDate(tab.lastOpened):'Not opened since counting began',tab.daysSince??'',...USAGE_WINDOWS.map(window=>tab.clicks[window])])})),
 ];
}

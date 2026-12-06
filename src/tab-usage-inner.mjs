// Tab Usage, the subtabs inside a page (owner, 6 Dec 2026: "also count the subtabs inside each page"). No page is
// changed for this: a page already marks its subtabs as a strip of buttons (role="tablist", or a class ending in
// "tabs"). This watches the screen, tells the server which subtabs the page on screen shows, and counts one opening for
// the subtab a page opens on and one for every subtab pressed. Names and rules: shared/tab-usage.mjs.
// A strip or a button marked data-tab-usage="off" is left out, and so is the sidebar.
import {innerTabName,stripSkipped,usageKey,INNER_LIMIT} from '../shared/tab-usage.mjs';

const STRIPS='[role="tablist"],[class*="tabs"]';
const OFF='[data-tab-usage="off"],#admin-primary-navigation';
const BUTTONS='button,[role="tab"]';
export const isStrip=element=>element.getAttribute('role')==='tablist'||String(element.getAttribute('class')||'').split(/\s+/).some(name=>name.endsWith('tabs'));
export function stripOf(button){
 for(let element=button.parentElement;element;element=element.parentElement)if(isStrip(element))return element;
 return null;
}
const skipped=strip=>Boolean(strip.closest(OFF))||stripSkipped(strip.getAttribute('aria-label'));
export const isSelected=button=>button.getAttribute('aria-selected')==='true'||button.getAttribute('aria-pressed')==='true'
 ||(button.hasAttribute('aria-current')&&button.getAttribute('aria-current')!=='false')
 ||/(^|\s)(active|selected|is-active|cr-run)(\s|$)/.test(String(button.getAttribute('class')||''));
const nameOf=(strip,button)=>button.closest('[data-tab-usage="off"]')?'':innerTabName(strip.getAttribute('aria-label'),button.textContent);

// target(): {page,sub} of the page on screen, or null when nothing is counted. send(target,[{name,opened}]).
// Returns the function that stops it.
export function trackInnerTabs({target,send,root=document,delay=800,today=()=>new Date().toDateString()}){
 let visit='',opened=new Set(),told=new Set(),toldOn='',timer=0;
 const page=()=>{
  const now=target();if(!now?.page)return null;
  const key=usageKey(now.page,now.sub);
  if(key!==visit){visit=key;opened=new Set();}
  // A subtab is told as shown once a day for each page, so one left on screen for days stays in the list.
  if(toldOn!==today()){toldOn=today();told=new Set();}
  return now;
 };
 const scan=()=>{
  timer=0;
  const now=page();if(!now)return;
  const items=[];
  for(const strip of root.querySelectorAll(STRIPS)){
   if(!isStrip(strip)||skipped(strip))continue;
   for(const button of strip.querySelectorAll(BUTTONS)){
    if(stripOf(button)!==strip)continue;
    const name=nameOf(strip,button);if(!name)continue;
    // The subtab a page opens on is opened without a press: one opening for each visit to the page.
    const first=isSelected(button)&&!opened.has(name),id=visit+'#'+name;
    if(first)opened.add(name);
    if(first||!told.has(id)){told.add(id);items.push({name,opened:first});}
   }
  }
  for(let at=0;at<items.length;at+=INNER_LIMIT)send(now,items.slice(at,at+INNER_LIMIT));
 };
 const later=()=>{if(!timer)timer=setTimeout(scan,delay);};
 const pressed=event=>{
  const button=event.target?.closest?.(BUTTONS);if(!button)return;
  const strip=stripOf(button);if(!strip||skipped(strip))return;
  const now=page(),name=nameOf(strip,button);if(!now||!name)return;
  opened.add(name);told.add(visit+'#'+name);
  send(now,[{name,opened:true}]);
 };
 root.addEventListener('click',pressed,true);
 const observer=typeof MutationObserver==='function'?new MutationObserver(later):null;
 observer?.observe(root.body||root,{childList:true,subtree:true});
 later();
 return ()=>{root.removeEventListener('click',pressed,true);observer?.disconnect();if(timer)clearTimeout(timer);timer=0;};
}

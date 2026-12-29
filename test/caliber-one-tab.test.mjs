import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {followCaliberOneTab,ONE_ORIGIN,ONE_TAB_MESSAGE,ONE_TAB_QUESTION} from '../src/caliber-one-tab.mjs';
import {startVisiblePoll} from '../src/visible-poll.mjs';

// A page inside a frame: the browser says "visible" whatever the window around it shows.
function framedPage({pageState='visible'}={}){
  class Doc extends EventTarget{get visibilityState(){return state.page;}get hidden(){return state.page==='hidden';}}
  const state={page:pageState,asked:[]};
  const parent={postMessage:(message,origin)=>state.asked.push({message,origin})};
  const win=new EventTarget();
  Object.assign(win,{parent,Event,setTimeout,clearTimeout});
  const tell=(open,{origin=ONE_ORIGIN,source=parent}={})=>{const event=new Event('message');Object.assign(event,{data:{type:ONE_TAB_MESSAGE,open},origin,source});win.dispatchEvent(event);};
  return {win,doc:new Doc(),state,tell};
}

test('a tab of Caliber One that is not the open one counts as a hidden page, and as visible again when opened',()=>{
  const {win,doc,state,tell}=framedPage();
  let events=0;doc.addEventListener('visibilitychange',()=>events++);
  const tab=followCaliberOneTab({win,doc});
  assert.deepEqual(state.asked,[{message:{type:ONE_TAB_QUESTION},origin:ONE_ORIGIN}],'the page asks Caliber One where it stands');
  assert.equal(doc.visibilityState,'visible');assert.equal(doc.hidden,false);
  tell(false);
  assert.equal(doc.visibilityState,'hidden');assert.equal(doc.hidden,true);assert.equal(events,1);
  tell(false);assert.equal(events,1,'told the same again: no event');
  tell(true);
  assert.equal(doc.visibilityState,'visible');assert.equal(doc.hidden,false);assert.equal(events,2);
  assert.equal(tab.isOpen(),true);
});

test('only Caliber One itself is believed, and a page that is really hidden stays hidden',()=>{
  const {win,doc,state,tell}=framedPage();
  followCaliberOneTab({win,doc});
  tell(false,{origin:'https://example.com'});
  assert.equal(doc.visibilityState,'visible','another website cannot hide the page');
  tell(false,{source:{}});
  assert.equal(doc.visibilityState,'visible','a message that is not from the window around the page is ignored');
  state.page='hidden';
  assert.equal(doc.visibilityState,'hidden');assert.equal(doc.hidden,true);
  tell(true);assert.equal(doc.hidden,true,'open in Caliber One but the window itself is hidden');
});

test('a page that is not inside another window is left alone',()=>{
  const win=new EventTarget();win.parent=win;
  class Doc extends EventTarget{get visibilityState(){return 'visible';}}
  const doc=new Doc();
  assert.equal(followCaliberOneTab({win,doc}),null);
  assert.equal(Object.getOwnPropertyDescriptor(doc,'visibilityState'),undefined);
});

test('a background refresh stops while the tab is not open and catches up when it is opened',async()=>{
  const {win,doc,tell}=framedPage();
  followCaliberOneTab({win,doc});
  let runs=0;
  const stop=startVisiblePoll(async()=>{runs++;},5,{win,doc});
  await new Promise(done=>setTimeout(done,30));
  assert.ok(runs>=2,'it refreshes while open');
  tell(false);
  await new Promise(done=>setTimeout(done,15));
  const paused=runs;
  await new Promise(done=>setTimeout(done,40));
  assert.equal(runs,paused,'no refresh while another tab is open');
  tell(true);
  await new Promise(done=>setTimeout(done,10));
  assert.ok(runs>paused,'it refreshes at once when the tab is opened');
  stop();
});

test('the Pulse-II screen follows its Caliber One tab from the start',()=>{
  const main=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
  assert.match(main,/import \{followCaliberOneTab\} from '\.\/caliber-one-tab\.mjs';/);
  assert.match(main,/^followCaliberOneTab\(\);$/m);
});

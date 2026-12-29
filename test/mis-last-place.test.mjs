import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {keepLastPlace,lastPlace,forgetLastPlace,restoreLastPlace,LAST_PLACE_HOURS} from '../src/mis-last-place.mjs';
import {requestedMisPage} from '../src/mis-navigation.mjs';

const memory=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};};
const page=(search='',hash='')=>{const location={pathname:'/',search,hash},calls=[];return {location,calls,history:{replaceState:(state,title,address)=>{calls.push(address);const url=new URL(address,'https://pulse-ll.cmll.in');location.search=url.search;location.hash=url.hash;}}};};
const HOUR=3600000;

test('Pulse-II opened again at its home address goes back to the page the tab was on',()=>{
 const store=memory(),now=1_000_000;
 // Working on VLB Reports, then away in HR Pulse; the window loads Pulse-II again at its home address.
 assert.equal(keepLastPlace('?page=vlb-reports','',{store,now}),true);
 const tab=page('');
 const place=restoreLastPlace({...tab,store,now:now+20*60000});
 assert.deepEqual(place,{page:'vlb-reports',name:'',batch:'',report:''});
 assert.deepEqual(tab.calls,['/?page=vlb-reports']);
 assert.equal(requestedMisPage(tab.location.search),requestedMisPage('?page=vlb-reports'));
 assert.notEqual(requestedMisPage(tab.location.search),'Dashboard');
});

test('Reports has no address of its own: it comes back by its menu name, with the report chosen',()=>{
 const store=memory();
 assert.equal(requestedMisPage(''),'Dashboard','the home address is the Dashboard');
 keepLastPlace('','manpower',{store,now:5,name:'Reports'});
 const tab=page('','#top');
 assert.deepEqual(restoreLastPlace({...tab,store,now:6}),{page:'',name:'Reports',batch:'',report:'manpower'});
 assert.deepEqual(tab.calls,[],'the address stays the home address; the menu shell opens the page by name');
 // A page with an address is kept by its address, never by a name.
 keepLastPlace('?page=vlb-reports','',{store,now:7,name:'VLB Reports'});
 assert.deepEqual(lastPlace({store,now:8}),{page:'vlb-reports',name:'',batch:'',report:''});
});

test('an address that names anything is left alone',()=>{
 const store=memory();
 keepLastPlace('?page=vlb-reports','',{store,now:1});
 for(const search of ['?page=salary-processing','?report=abc','?misCredentialReady=1','?session-expired=1','?login=mis']){
  const tab=page(search);
  assert.equal(restoreLastPlace({...tab,store,now:2}),null,search);
  assert.deepEqual(tab.calls,[],search);
 }
 const other={location:{pathname:'/hr/',search:'',hash:''},history:{replaceState(){throw Error('not here');}}};
 assert.equal(restoreLastPlace({...other,store,now:2}),null);
});

test('a load in the middle of a sign-in never replaces the kept page',()=>{
 const store=memory();
 keepLastPlace('?page=trip-scan&batch=12','',{store,now:1});
 for(const search of ['?misCredentialReady=1','?misSsoReady=1','?session-expired=1','?updated=1','?misSignIn=1&state=x&code_challenge=y','?login=mis'])
  assert.equal(keepLastPlace(search,'',{store,now:2}),false,search);
 assert.deepEqual(lastPlace({store,now:3}),{page:'trip-scan',name:'',batch:'',report:''},'a batch that is not an id is not kept');
});

test('the scan entry open on the page comes back with it',()=>{
 const store=memory(),id='0f8fad5b-d9cb-469f-a165-70867728950e';
 keepLastPlace('?page=trip-scan&batch='+id+'&card=7','',{store,now:1});
 const tab=page('');
 assert.deepEqual(restoreLastPlace({...tab,store,now:2}),{page:'trip-scan',name:'',batch:id,report:''});
 assert.deepEqual(tab.calls,['/?page=trip-scan&batch='+id]);
 keepLastPlace('?batch='+id,'',{store,now:3});
 assert.equal(lastPlace({store,now:4}),null,'a batch with no page keeps nothing');
});

test('the Dashboard, sign out, an old tab and a new window all start at the Dashboard',()=>{
 const store=memory();
 keepLastPlace('?page=vlb-reports','',{store,now:1});
 keepLastPlace('','',{store,now:2,name:'Dashboard'});
 assert.equal(restoreLastPlace({...page(''),store,now:3})?.page||'','','went to the Dashboard: no address is added');
 assert.equal(lastPlace({store,now:3}).name,'Dashboard');
 keepLastPlace('?page=vlb-reports','',{store,now:1});
 forgetLastPlace(store);
 assert.equal(lastPlace({store,now:2}),null,'signed out');
 keepLastPlace('?page=vlb-reports','',{store,now:1});
 assert.deepEqual(lastPlace({store,now:1+LAST_PLACE_HOURS*HOUR}),{page:'vlb-reports',name:'',batch:'',report:''});
 assert.equal(lastPlace({store,now:2+LAST_PLACE_HOURS*HOUR}),null,'older than the limit');
 assert.equal(lastPlace({store,now:0}),null,'a clock set back');
 const tab=page('');
 assert.equal(restoreLastPlace({...tab,store:memory(),now:5}),null,'a new window holds nothing');
 assert.deepEqual(tab.calls,[]);
});

test('only a page slug and a report id are kept or used',()=>{
 const store=memory();
 for(const search of ['?page=https://evil.example','?page=//evil.example','?page=Salary%20Processing','?page='+'a'.repeat(41)])
  assert.equal(keepLastPlace(search,'',{store,now:1}),false,search);
 assert.equal(lastPlace({store,now:2}),null);
 keepLastPlace('','<script>',{store,now:1,name:'Reports'});
 assert.deepEqual(lastPlace({store,now:2}),{page:'',name:'Reports',batch:'',report:''});
 keepLastPlace('','',{store,now:1,name:'<img src=x>'});
 assert.equal(lastPlace({store,now:2}),null,'a name that is not a menu name is not kept');
 for(const stored of ['not json','[]','{"page":"//evil","at":1}','{"page":"vlb-reports"}','{"name":"<b>","at":1}','null']){
  store.setItem('misLastPlace',stored);
  assert.equal(lastPlace({store,now:2}),null,stored);
 }
 const broken={getItem(){throw Error('off');},setItem(){throw Error('off');},removeItem(){throw Error('off');}};
 assert.equal(keepLastPlace('?page=reports','',{store:broken,now:1}),false);
 assert.equal(lastPlace({store:broken,now:1}),null);
 forgetLastPlace(broken);
 assert.equal(restoreLastPlace({...page(''),store:broken,now:1}),null);
});

test('the menu shell keeps the page, restores it at load and after a renewed sign-in, and forgets it at sign out',()=>{
 const source=readFileSync(new URL('../src/main.jsx',import.meta.url),'utf8');
 // Restored before the page is first read from the address.
 assert.ok(source.indexOf('const restoredPlace=restoreLastPlace();')<source.indexOf('const requestedScanPage=()=>'));
 assert.match(source,/const requestedScanPage=\(\)=>returningTo&&!new URLSearchParams\(window\.location\.search\)\.has\("page"\)\?returningTo:requestedMisPage\(window\.location\.search\);/);
 assert.ok(source.indexOf('const restoredPlace=restoreLastPlace();')>0);
 assert.match(source,/useState\(restoredPlace\?\.report\|\|"general"\)/);
 assert.match(source,/const keep=\(\)=>keepLastPlace\(window\.location\.search,active==="Reports"\?activeReportCategory:"",\{name:active\}\);\s+returningTo="";/);
 assert.match(source,/keep\(\);window\.addEventListener\("pagehide",keep\);document\.addEventListener\("visibilitychange",onHide\);/);
 // After the shared sign-in the address is the home address: the kept page is put back before the session starts.
 const receive=source.slice(source.indexOf('const receive=event=>'),source.indexOf("window.addEventListener('mis-shared-signin',receive)"));
 assert.ok(receive.indexOf('restoreLastPlace()')>0&&receive.indexOf('restoreLastPlace()')<receive.indexOf('setSession(value)'));
 assert.match(source,/useEffect\(\(\)=>\{if\(sharedSignedOut\)\{forgetLastPlace\(\);returningTo="";\}\},\[sharedSignedOut\]\);/);
 const logout=source.slice(source.indexOf('logout = () => {'),source.indexOf('addRequest = async'));
 assert.match(logout,/setSharedSignedOut\(true\)/);
 // A sign-in that ran out does not forget the page: only Sign out does.
 const clear=source.slice(source.indexOf('const clearStoredSession = () => {'),source.indexOf('const clearStoredSession = () => {')+300);
 assert.doesNotMatch(clear,/forgetLastPlace/);
});

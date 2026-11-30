import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformWithOxc} from 'vite';

// Loaded as test/mis-explicit-signin.test.mjs loads the hook: the source without its imports.
const signin=readFileSync(new URL('../src/mis-shared-signin.jsx',import.meta.url),'utf8');
const source=signin.replace(/^import .*;\r?\n/gm,'').replaceAll('export function','function');
const {code}=await transformWithOxc(source,'shared-signin.jsx',{jsx:{runtime:'classic'}});
const {rememberReturnPage,returnAddress}=new Function('React','useState','useEffect',code+';return {rememberReturnPage,returnAddress};')({},()=>[],()=>{});

const memory=()=>{const values=new Map();return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};};

test('a page opened by address from HR Pulse comes back after the Pulse sign-in, once',()=>{
 const store=memory();
 rememberReturnPage('?page=final-attendance-roster',store);
 assert.equal(returnAddress(store),'/?page=final-attendance-roster');
 assert.equal(returnAddress(store),'/','used once');
 rememberReturnPage('?page=salary-processing',store);
 assert.equal(returnAddress(store),'/?page=salary-processing');
});

test('only a page slug is kept; anything else returns to the Dashboard',()=>{
 for(const search of ['','?card=1','?page=https://evil.example','?page=//evil.example','?page=Salary%20Processing','?page='+'a'.repeat(41)]){
  const store=memory();rememberReturnPage(search,store);assert.equal(returnAddress(store),'/',search);
 }
 const broken={getItem(){throw Error('off');},setItem(){throw Error('off');},removeItem(){throw Error('off');}};
 rememberReturnPage('?page=salary-processing',broken);
 assert.equal(returnAddress(broken),'/');
});

test('the shared sign-in keeps the page, and both moved pages still open by address',()=>{
 assert.doesNotMatch(signin,/replaceState\(null,'','\/'\)/);
 assert.equal(signin.split("replaceState(null,'',returnAddress())").length,3);
 assert.match(signin,/\{rememberReturnPage\(\);window\.location\.replace\('\/api\/mis-credentials\/start'\);\}/);
 assert.match(signin,/href="\/api\/mis-credentials\/start" onClick=\{\(\)=>rememberReturnPage\(\)\}/);
 const nav=readFileSync(new URL('../src/mis-navigation.mjs',import.meta.url),'utf8');
 assert.match(nav,/'final-attendance-roster':'Final Attendance Roster'/);
 assert.match(nav,/'salary-processing':'Salary Processing'/);
});

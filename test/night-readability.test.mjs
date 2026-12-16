import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';

const src=new URL('../src/',import.meta.url);
const css=readFileSync(new URL('night-readability.css',src),'utf8');
const main=readFileSync(new URL('main.jsx',src),'utf8');

test('Night sets --text to its ink, on screen only, so var(--text, dark ink) never sits on a dark panel',()=>{
 assert.match(css,/@media screen \{\s*:root\[data-theme="dark"\] \{ --text: var\(--ink, #f6f0f7\); \}/);
 assert.doesNotMatch(css,/@media print/);
});

test('the report heading, its path, dates line, filter labels and Refresh are readable in Night',()=>{
 assert.match(css,/> header :is\(h1, h2\) \{ color: #ffffff; \}/);
 assert.match(css,/> header small \{ color: var\(--night-link/);
 assert.match(css,/:is\(\.op-filters, \.op-report-picker\) label \{ color: var\(--ink/);
 assert.match(css,/\.op-actions button \{ background: #7b4fc0;/);
});

test('the sheet loads after the other night sheets in main.jsx',()=>{
 assert.ok(main.indexOf('"./night-readability.css"')>main.indexOf('"./dashboard-night.css"'));
 assert.ok(main.indexOf('"./night-readability.css"')>main.indexOf('"./workspace-night.css"'));
});

test('every var(--text) in the site sits on the panel or the page, never on a fixed white box',()=>{
 for(const file of readdirSync(src).filter(f=>f.endsWith('.css'))){
  for(const rule of readFileSync(new URL(file,src),'utf8').split('}')){
   if(!/color:\s*var\(--text/.test(rule))continue;
   assert.doesNotMatch(rule,/background(-color)?:\s*#f{3,6}\b/i,file+': '+rule.slice(0,120));
  }
 }
});

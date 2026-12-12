// Mr Mohit Chadda, 10 Dec 2026: the company's filings on the stock exchange are told on Telegram, each once
// (Automation line A34). The feed below is made up in the shape NSE publishes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createExchangeFilingWatch,parseFilingFeed,isCaliberFiling,filingMessage,filingKey,filingEventKey,readFilingFeed,
 EXCHANGE_FILING_STATE_KEY,EXCHANGE_FILING_LOGINS,EXCHANGE_FILING_FEED} from '../server/services/exchange-filing-watch.mjs';
import {automationForEventKey} from '../server/services/automation-switches.mjs';
import {AUTOMATIONS,automationRows} from '../server/rules/automation-catalogue.mjs';
import {CHANNEL_AUTOMATION_KEYS} from '../server/services/automation-channels.mjs';

const item=({title,link='',text,subject,at})=>`<item><title>${title}</title>${link?`<link>${link}</link>`:'<link/>'}<description>${text} |SUBJECT: ${subject}</description><pubDate>${at}</pubDate></item>`;
const feed=(...items)=>`<rss xmlns:atom="http://www.w3.org/2005/Atom" version="2.0"><channel><title>NSE News - Latest Announcements</title><ttl>5</ttl>${items.join('')}</channel></rss>`;
const OTHER=item({title:'Sample Bath Fittings Limited',text:'The Exchange has sought clarification from Sample Bath Fittings Limited.',subject:'Clarification - Financial Results',at:'10-Dec-2026 11:53:35'});
const AMP=item({title:'Sample Paper &amp; Boards Limited',link:'https://nsearchives.nseindia.in/corporate/SPB_10122026115001_x.pdf',text:'Sample Paper &amp; Boards Limited has informed the Exchange about a Press Release',subject:'Press Release',at:'10-Dec-2026 11:50:01'});
const MEET_LINK='https://nsearchives.nseindia.in/corporate/CMLL_05122026175900_Intimation.pdf';
const MEET=item({title:'Caliber Mining and Logistics Limited',link:MEET_LINK,text:'Caliber Mining and Logistics Limited has informed the Exchange about Schedule of meet',subject:'Analysts/Institutional Investor Meet/Con. Call Updates',at:'05-Dec-2026 17:59:00'});
const BOARD=item({title:'CALIBER MINING AND LOGISTICS LTD',text:'Caliber Mining and Logistics Limited has informed the Exchange about Board Meeting to be held on 20-Dec-2026',subject:'Board Meeting Intimation',at:'05-Dec-2026 18:20:10'});

async function fixture({live=true,db=new PGlite()}={}){
 const pool={query:(sql,params)=>db.query(sql,params)};
 const f={db,now:Date.parse('2026-12-05T12:30:00.000Z'),xml:feed(OTHER),alerts:[],fail:false};
 f.watch=createExchangeFilingWatch({pool,live,now:()=>f.now,read:async()=>{if(f.xml===null)throw new Error('NSE feed answered 503');return f.xml;},
  alert:async(message,key,filing)=>{if(f.fail)throw new Error('nobody reached');f.alerts.push({message,key,filing});}});
 f.saved=async()=>(await db.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[EXCHANGE_FILING_STATE_KEY])).rows[0]?.setting_value||{};
 return f;
}

test('the feed is read item by item, with its entities and empty links',()=>{
 const items=parseFilingFeed(feed(OTHER,AMP,MEET));
 assert.deepEqual(items.map(row=>row.company),['Sample Bath Fittings Limited','Sample Paper & Boards Limited','Caliber Mining and Logistics Limited']);
 assert.deepEqual(items[0],{company:'Sample Bath Fittings Limited',link:'',details:'The Exchange has sought clarification from Sample Bath Fittings Limited.',subject:'Clarification - Financial Results',published:'10-Dec-2026 11:53:35'});
 assert.equal(items[1].details,'Sample Paper & Boards Limited has informed the Exchange about a Press Release');
 assert.equal(items[2].link,MEET_LINK);
 for(const junk of ['',null,'<html><body>Access Denied</body></html>','<rss><channel></channel></rss>'])assert.deepEqual(parseFilingFeed(junk),[]);
 assert.equal(parseFilingFeed(feed(item({title:'X Limited',link:'javascript:alert(1)',text:'t',subject:'s',at:'a'})))[0].link,'','only an https link is kept');
});

test('a Caliber filing is known by the company name or by the CMLL document name, and nothing else is',()=>{
 const [other,amp,meet,board]=parseFilingFeed(feed(OTHER,AMP,MEET,BOARD));
 assert.equal(isCaliberFiling(meet),true);assert.equal(isCaliberFiling(board),true,'capitals and Ltd');
 assert.equal(isCaliberFiling(other),false);assert.equal(isCaliberFiling(amp),false);
 assert.equal(isCaliberFiling({company:'Somebody Else Limited',link:'https://nsearchives.nseindia.in/corporate/CMLL_10122026_x.pdf'}),true);
 assert.equal(isCaliberFiling({company:'Caliber Mining and Logistics Finance Limited',link:''}),false);
 assert.equal(isCaliberFiling({company:'CMLLX Limited',link:'https://nsearchives.nseindia.in/corporate/CMLLX_1.pdf'}),false);
});

test('each filing is told once, oldest first, with its subject, time and document',async()=>{
 const f=await fixture();
 try{
  assert.deepEqual(await f.watch.tick(),{ok:true,items:1,ours:0,told:0});
  assert.equal(f.alerts.length,0,'other companies: nothing');
  f.xml=feed(BOARD,OTHER,MEET);
  assert.deepEqual(await f.watch.tick(),{ok:true,items:3,ours:2,told:2});
  assert.equal(f.alerts[0].message,[
   '📢 New stock exchange filing: Caliber Mining and Logistics Limited',
   'Subject: Analysts/Institutional Investor Meet/Con. Call Updates',
   'Caliber Mining and Logistics Limited has informed the Exchange about Schedule of meet',
   'On NSE: 5 Dec 2026, 17:59 IST',
   'Document: '+MEET_LINK].join('\n'));
  assert.match(f.alerts[1].message,/Subject: Board Meeting Intimation\n.*\nOn NSE: 5 Dec 2026, 18:20 IST\nNo document is attached; see the Announcements page of NSE\.$/s);
  assert.match(f.alerts[0].key,/^exchange-filing:[0-9a-f]{20}$/);
  assert.notEqual(f.alerts[0].key,f.alerts[1].key);
  assert.equal(automationForEventKey(f.alerts[0].key+':mohitchadda'),'exchange-filing');

  for(let i=0;i<3;i+=1){f.now+=5*60000;assert.deepEqual(await f.watch.tick(),{ok:true,items:3,ours:2,told:0});}
  assert.equal(f.alerts.length,2,'never told again while the exchange still lists it');
  // A restart, or the second server, on the same database.
  const again=await fixture({db:f.db});again.xml=f.xml;
  assert.deepEqual(await again.watch.tick(),{ok:true,items:3,ours:2,told:0});
  assert.equal(again.alerts.length,0);
  const saved=await f.saved();
  assert.equal(saved.ok,true);assert.equal(saved.items,3);assert.equal(saved.ours,2);
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM mis_exchange_filings')).rows[0].n,2);
 }finally{await f.db.close();}
});

test('nobody reached: the filing is tried again at the next check',async()=>{
 const f=await fixture();
 try{
  f.xml=feed(MEET);f.fail=true;
  assert.deepEqual(await f.watch.tick(),{ok:true,items:1,ours:1,told:0,failed:1});
  assert.equal((await f.db.query('SELECT count(*)::int AS n FROM mis_exchange_filings')).rows[0].n,0,'the claim is given back');
  f.fail=false;
  assert.deepEqual(await f.watch.tick(),{ok:true,items:1,ours:1,told:1});
  assert.deepEqual(await f.watch.tick(),{ok:true,items:1,ours:1,told:0});
  assert.equal(f.alerts.length,1);
 }finally{await f.db.close();}
});

test('a feed that cannot be read tells nothing and is shown as failed; the next good read carries on',async()=>{
 const f=await fixture();
 try{
  f.xml=null;
  assert.deepEqual(await f.watch.tick(),{ok:false,error:'feed'});
  assert.equal(f.watch.status().last.ok,false);assert.equal(f.watch.status().last.error,'NSE feed answered 503');
  assert.equal((await f.saved()).ok,false);
  f.xml='<html>Access Denied</html>';
  assert.deepEqual(await f.watch.tick(),{ok:true,items:0,ours:0,told:0});
  f.xml=feed(MEET);
  assert.equal((await f.watch.tick()).told,1);
  assert.equal(f.watch.status().last.latest.subject,'Analysts/Institutional Investor Meet/Con. Call Updates');
 }finally{await f.db.close();}
});

test('a sample is the 5 Dec letter marked as a sample, and holds back no real filing',async()=>{
 const f=await fixture();
 try{
  assert.deepEqual(await f.watch.sendSample(),{sent:true,subject:'Analysts/Institutional Investor Meet/Con. Call Updates'});
  assert.match(f.alerts[0].message,/^SAMPLE, not a new filing\. This is how a filing of the company is told\.\n\n📢 New stock exchange filing: Caliber Mining and Logistics Limited\nSubject: Analysts/);
  assert.match(f.alerts[0].message,/On NSE: 5 Dec 2026, 17:59 IST\nDocument: https:\/\/www\.nseindia\.com\//);
  assert.equal(f.alerts[0].key,'exchange-filing:sample:2026-12-05T12:30:00.000Z');
  assert.equal(automationForEventKey(f.alerts[0].key+':mohitchadda'),'exchange-filing','the A34 switch stops a sample too');
  f.xml=feed(MEET);assert.equal((await f.watch.tick()).told,1,'the real filing is still told');
  f.fail=true;assert.deepEqual(await f.watch.sendSample(),{sent:false,subject:'Analysts/Institutional Investor Meet/Con. Call Updates'});
  const page=readFileSync(new URL('../src/automation-centre.jsx',import.meta.url),'utf8'),routes=readFileSync(new URL('../server/routes/automation-centre.mjs',import.meta.url),'utf8');
  assert.match(page,/row\.key==='exchange-filing'&&<button[^>]*onClick=\{\(\)=>void sendFilingSample\(row\)\}>Send sample to Telegram<\/button>/);
  assert.match(routes,/app\.post\('\/api\/automation-centre\/exchange-filing\/sample',\.\.\.guard,/,'administrators only');
 }finally{await f.db.close();}
});

test('only the live server reads the exchange',async()=>{
 const f=await fixture({live:false});
 try{
  f.xml=feed(MEET);
  assert.deepEqual(await f.watch.tick(),{skipped:true});
  f.watch.start();f.watch.stop();
  assert.equal(f.alerts.length,0);assert.equal(f.watch.status().running,false);
 }finally{await f.db.close();}
});

test('the feed is asked for under the application\'s own name, and an error page is not taken for a feed',async()=>{
 const calls=[];
 const fetchImpl=async(url,options)=>{calls.push({url,options});return {ok:true,status:200,text:async()=>feed(MEET)};};
 assert.equal(parseFilingFeed(await readFilingFeed({fetchImpl})).length,1);
 assert.equal(calls[0].url,EXCHANGE_FILING_FEED);assert.equal(calls[0].options.headers['User-Agent'],'CaliberPulse-FilingWatch/1.0');
 await assert.rejects(readFilingFeed({fetchImpl:async()=>({ok:false,status:403,text:async()=>''})}),/NSE feed answered 403/);
 await assert.rejects(readFilingFeed({fetchImpl:async()=>({ok:true,status:200,text:async()=>'<html>Access Denied</html>'})}),/did not return a feed/);
});

test('a long text is cut, and the key of a filing without a document is its company, time and subject',()=>{
 const [long]=parseFilingFeed(feed(item({title:'Caliber Mining and Logistics Limited',text:'word '.repeat(400),subject:'Updates',at:'10-Dec-2026 09:00:00'})));
 const lines=filingMessage(long).split('\n');
 assert.ok(lines[2].length<=700&&lines[2].endsWith('...'));
 assert.equal(filingKey(long),'nse|Caliber Mining and Logistics Limited|10-Dec-2026 09:00:00|Updates');
 assert.equal(filingEventKey('a'),filingEventKey('a'));
});

test('A34 is on the Automation Centre, with a switch, a channel and Mr Mohit Chadda as the reader',()=>{
 const entry=AUTOMATIONS.find(row=>row.key==='exchange-filing');
 assert.deepEqual([entry.code,entry.category],['A34','Company']);
 assert.equal(AUTOMATIONS[AUTOMATIONS.indexOf(entry)-1].code,'A33','new lines go at the end, in code order');
 assert.equal(CHANNEL_AUTOMATION_KEYS.has('exchange-filing'),true);
 assert.deepEqual([...EXCHANGE_FILING_LOGINS],['mohitchadda']);
 const context={misTelegram:{enabled:true},exchangeFilings:{running:true,last:{checkedAt:'x',ok:true,items:481,ours:1,latest:{subject:'Updates',published:'10-Dec-2026 09:00:00'}}}};
 assert.equal(entry.telegram(context),'on');
 assert.equal(entry.trigger(context),'NSE\'s public announcements feed is read every 5 minutes on the live server; last read found 481 filings of all companies, 1 of Caliber; last told: Updates (10-Dec-2026 09:00:00).');
 assert.deepEqual(entry.why(context).filter(Boolean),[]);
 assert.equal(entry.telegram({...context,exchangeFilings:{running:false}}),'off');
 assert.deepEqual(entry.why({misTelegram:{enabled:true},exchangeFilings:{running:true,last:{checkedAt:'x',ok:false,error:'NSE feed answered 403'}}}).filter(Boolean),['the server could not read the NSE feed at the last check']);
 assert.equal(typeof automationRows,'function');
});

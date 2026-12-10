// Caliber's stock exchange filings on Telegram (Automation line A34, Mr Mohit Chadda, 10 Dec 2026):
// "I have not received this notification for Caliber ... Why this circular was not received on my Telegram?
//  Yes, build it and send alerts to my Telegram."
// The letter in question was the company's own intimation of analyst / investor meetings, filed on 5 Dec 2026.
// Nothing in Pulse-II read the exchanges before this, so no such message could reach anybody.
//
// Every 5 minutes the live server reads NSE's public announcements feed (an RSS file the exchange publishes for
// this purpose; it says of itself that it changes every 5 minutes) and looks for Caliber Mining and Logistics
// Limited (NSE symbol CMLL). Each filing is told once, with its subject, the exchange's time and the link to the
// document. BSE carries the same letters, but its website refuses automated readers, so NSE is the source.
//
// A filing is claimed by its row in mis_exchange_filings before it is told, so a restart or a second server
// never tells it twice. When the telling fails the claim is given back and the next check tries again while the
// filing is still in the feed. The feed holds the current day only: a filing made while the server was down for
// the whole day is not told.

import {createHash} from 'node:crypto';

export const EXCHANGE_FILING_FEED='https://nsearchives.nseindia.com/content/RSS/Online_announcements.xml';
export const EXCHANGE_FILING_COMPANY='Caliber Mining and Logistics Limited';
export const EXCHANGE_FILING_SYMBOL='CMLL';
export const EXCHANGE_FILING_STATE_KEY='exchange_filing_watch';
export const EXCHANGE_FILING_CHECK_MINUTES=5;
// Who is told: Mr Mohit Chadda's own login. A Telegram channel linked to line A34 gets each filing as well.
export const EXCHANGE_FILING_LOGINS=Object.freeze(['mohitchadda']);
const FETCH_TIMEOUT_MS=20_000;
const MAX_FEED_BYTES=5_000_000;

const SCHEMA=[`CREATE TABLE IF NOT EXISTS app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
 `CREATE TABLE IF NOT EXISTS mis_exchange_filings(filing_key TEXT PRIMARY KEY,exchange TEXT NOT NULL DEFAULT 'NSE',company TEXT NOT NULL DEFAULT '',subject TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',link TEXT NOT NULL DEFAULT '',published TEXT NOT NULL DEFAULT '',seen_at TIMESTAMPTZ NOT NULL DEFAULT now())`];
const CLAIM='INSERT INTO mis_exchange_filings(filing_key,company,subject,details,link,published) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(filing_key) DO NOTHING RETURNING filing_key';
const RELEASE='DELETE FROM mis_exchange_filings WHERE filing_key=$1';
const SAVE=`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES($1,$2::jsonb,now())
 ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=now()`;

const ENTITIES={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '};
function decode(value){
 return String(value??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1')
  .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(whole,name)=>{
   if(name[0]!=='#')return ENTITIES[name.toLowerCase()]??whole;
   const code=name[1].toLowerCase()==='x'?parseInt(name.slice(2),16):parseInt(name.slice(1),10);
   return Number.isFinite(code)&&code>0&&code<=0x10ffff?String.fromCodePoint(code):whole;
  }).replace(/\s+/g,' ').trim();
}
const field=(item,name)=>decode(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`,'i').exec(item)?.[1]||'');

// The items of the exchange's feed: {company, link, details, subject, published}. Anything that is not such a feed gives [].
export function parseFilingFeed(xml){
 const items=[];
 for(const match of String(xml||'').matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)){
  const company=field(match[1],'title');
  if(!company)continue;
  const description=field(match[1],'description'),cut=description.lastIndexOf('|SUBJECT:');
  const link=field(match[1],'link');
  items.push({company,link:/^https:\/\//i.test(link)?link:'',
   details:(cut<0?description:description.slice(0,cut)).trim(),subject:cut<0?'':description.slice(cut+9).trim(),published:field(match[1],'pubDate')});
 }
 return items;
}

const squash=value=>String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const COMPANY_NAMES=new Set([squash(EXCHANGE_FILING_COMPANY),squash(EXCHANGE_FILING_COMPANY.replace(/Limited$/,'Ltd'))]);
// The exchange names its documents SYMBOL_date_... ; the company name is the other mark of a Caliber filing.
export function isCaliberFiling(item){
 if(COMPANY_NAMES.has(squash(item?.company)))return true;
 const file=String(item?.link||'').split('/').pop()||'';
 return file.toUpperCase().startsWith(EXCHANGE_FILING_SYMBOL+'_');
}
export const filingKey=item=>('nse|'+(item.link||[item.company,item.published,item.subject].join('|'))).slice(0,600);
// The Telegram outbox key of a filing: short, and the same on every server.
export const filingEventKey=key=>'exchange-filing:'+createHash('sha256').update(String(key)).digest('hex').slice(0,20);

// "10-Dec-2026 11:52:37" (the exchange's own clock, India time) -> "10 Dec 2026, 11:52 IST".
function publishedLabel(published){
 const match=/^(\d{1,2})-([A-Za-z]{3})-(\d{4})\s+(\d{1,2}):(\d{2})/.exec(String(published||''));
 return match?`${Number(match[1])} ${match[2]} ${match[3]}, ${match[4].padStart(2,'0')}:${match[5]} IST`:String(published||'').trim();
}
export function filingMessage(item){
 const details=item.details.length>700?item.details.slice(0,697).trimEnd()+'...':item.details;
 return [
  `📢 New stock exchange filing: ${item.company}`,
  item.subject&&`Subject: ${item.subject}`,
  details&&details!==item.subject&&details,
  `On NSE: ${publishedLabel(item.published)||'time not given'}`,
  item.link?`Document: ${item.link}`:'No document is attached; see the Announcements page of NSE.',
 ].filter(Boolean).join('\n');
}

// The company's letter of 5 Dec 2026 (schedule of analyst / investor meetings), as the sample of line A34.
export const EXCHANGE_FILING_SAMPLE=Object.freeze({company:EXCHANGE_FILING_COMPANY,subject:'Analysts/Institutional Investor Meet/Con. Call Updates',
 details:'Caliber Mining and Logistics Limited has informed the Exchange about Schedule of meet',published:'05-Dec-2026 17:59:00',
 link:'https://www.nseindia.com/companies-listing/corporate-filings-announcements'});

// The exchange's feed, read as an ordinary named client. Anything but a 200 with a feed in it is an error.
export async function readFilingFeed({url=EXCHANGE_FILING_FEED,fetchImpl=globalThis.fetch,timeoutMs=FETCH_TIMEOUT_MS}={}){
 const response=await fetchImpl(url,{headers:{'User-Agent':'CaliberPulse-FilingWatch/1.0',Accept:'application/rss+xml, application/xml, text/xml'},signal:AbortSignal.timeout(timeoutMs),redirect:'follow'});
 if(!response.ok)throw new Error(`NSE feed answered ${response.status}`);
 const text=await response.text();
 if(text.length>MAX_FEED_BYTES)throw new Error('NSE feed is larger than expected');
 if(!/<rss[\s>]/i.test(text))throw new Error('NSE feed did not return a feed');
 return text;
}

export function createExchangeFilingWatch({pool,read=()=>readFilingFeed(),now=()=>Date.now(),alert=async()=>{},live=true}={}){
 let ready=null,running=false,timer=null,last=null;
 const ensure=()=>ready||=(async()=>{for(const sql of SCHEMA)await pool.query(sql);})().catch(error=>{ready=null;throw error;});
 const save=async value=>{last=value;try{await pool.query(SAVE,[EXCHANGE_FILING_STATE_KEY,JSON.stringify(value)]);}catch{/* the reading is still kept in memory */}};

 async function tick(){
  if(!live||running)return {skipped:true};
  running=true;
  const at=new Date(now()).toISOString();
  try{
   await ensure();
   let items;
   try{items=parseFilingFeed(await read());}
   catch(error){await save({...last,checkedAt:at,ok:false,error:String(error?.message||error).slice(0,200)});return {ok:false,error:'feed'};}
   // An empty answer is not a quiet day (the exchange lists hundreds of filings daily, but none just after midnight); it is only recorded.
   const ours=items.filter(isCaliberFiling).reverse();
   let told=0,failed=0,latest=last?.latest||null;
   for(const item of ours){
    const key=filingKey(item);
    const claimed=(await pool.query(CLAIM,[key,item.company,item.subject,item.details.slice(0,2000),item.link,item.published])).rows.length>0;
    if(!claimed)continue;
    try{await alert(filingMessage(item),filingEventKey(key),item);told+=1;latest={subject:item.subject,published:item.published,link:item.link,toldAt:at};}
    catch{failed+=1;await pool.query(RELEASE,[key]).catch(()=>{});}
   }
   await save({checkedAt:at,ok:true,error:'',items:items.length,ours:ours.length,latest,lastOkAt:at});
   return {ok:true,items:items.length,ours:ours.length,told,...(failed?{failed}:{})};
  }catch(error){
   last={...last,checkedAt:at,ok:false,error:String(error?.message||error).slice(0,200)};
   return {ok:false,error:'failed'};
  }finally{running=false;}
 }

 // "Send sample to Telegram" on line A34: the letter of 5 Dec 2026 that started this, marked as a sample, to the same people
 // as a real filing. It claims nothing, so a real filing is never held back by it.
 async function sendSample(){
  const key=`exchange-filing:sample:${new Date(now()).toISOString()}`;
  try{await alert('SAMPLE, not a new filing. This is how a filing of the company is told.\n\n'+filingMessage(EXCHANGE_FILING_SAMPLE),key,EXCHANGE_FILING_SAMPLE);return {sent:true,subject:EXCHANGE_FILING_SAMPLE.subject};}
  catch{return {sent:false,subject:EXCHANGE_FILING_SAMPLE.subject};}
 }
 return {
  tick,sendSample,
  status:()=>({running:Boolean(live),live:Boolean(live),checkMinutes:EXCHANGE_FILING_CHECK_MINUTES,company:EXCHANGE_FILING_COMPANY,symbol:EXCHANGE_FILING_SYMBOL,last}),
  start(){
   if(!live||timer)return;
   void tick();
   timer=setInterval(()=>{void tick();},EXCHANGE_FILING_CHECK_MINUTES*60_000);
   timer.unref?.();
  },
  stop(){if(timer)clearInterval(timer);timer=null;},
 };
}

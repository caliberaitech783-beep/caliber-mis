// Owner, 12 Dec 2026: "create a channel named OTP OPEN BATCHES" for the batch change Approve / Reject (Automation Centre A36).
// Each request also goes to the channel linked to A36, with the same buttons; a tap there counts only for the person who
// tapped, by the logins linked to their own private chat, and the approval route still accepts only Mohit Chadda, Dhruv, Stupal or Anoop.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {AUTOMATIONS,automationRows} from '../server/rules/automation-catalogue.mjs';
import {CHANNEL_AUTOMATION_KEYS} from '../server/services/automation-channels.mjs';
import {registerMisTelegram} from '../server/routes/mis-telegram.mjs';
import {registerBatchChangeApproval} from '../server/routes/batch-change-approval.mjs';

const CHANNEL='-1001234567890',OTHER_CHANNEL='-1009876543210';
const HEAD='a'.repeat(40);
const listen=async(app,t)=>{const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));return server;};

test('A36 can have a channel; it is not an approval code, and OFF stops only the channel copy',()=>{
 const item=AUTOMATIONS.find(entry=>entry.key==='batch-change-approval');
 assert.equal(item.code,'A36');assert.deepEqual(AUTOMATIONS.map(entry=>entry.code),AUTOMATIONS.map(entry=>entry.code).sort(),'new lines are added at the end');
 assert.equal(CHANNEL_AUTOMATION_KEYS.has('batch-change-approval'),true);
 assert.match(item.offWarning,/only the channel copy/);
 const row=automationRows({misTelegram:{enabled:true},pulseTelegram:{},pulseTelegramPurpose:()=>false,vlbAlerts:{pulseAdminLogins:[]},mismatch:{logins:[]},whatsappSettings:{},switches:{},
  channels:{'batch-change-approval':{title:'OTP OPEN BATCHES',inviteLink:'',linkedBy:'Mohit',linkedAt:'2026-12-12T17:00:00Z'}}}).find(entry=>entry.key==='batch-change-approval');
 assert.equal(row.channel.allowed,true);assert.equal(row.channel.linked.title,'OTP OPEN BATCHES');
 assert.equal(row.channels.telegram,'on');
});

test('each request goes to the approvers and to the linked channel with the same buttons; a channel failure stops nothing',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);CREATE TABLE mis_telegram_links(login_name TEXT,chat_id TEXT);`);
 let tail=Promise.resolve();
 const pool={query:(q,a)=>db.query(q,a),connect:async()=>{const before=tail;let done;tail=new Promise(r=>done=r);await before;return {query:(q,a)=>db.query(q,a),release(){done();}};}};
 const sent=[];let channel=CHANNEL,channelFails=false;
 const app=express();app.use(express.json());
 registerBatchChangeApproval(app,{pool,
  verifyReleaseIdentity:async()=>{throw Object.assign(new Error('no'),{status:401});},
  verifyPrIdentity:async token=>({ref:`refs/pull/${token}/merge`,run_id:'800',actor:'caliberaitech783-beep'}),
  sendButtons:async(chat,text,buttons)=>{if(chat===CHANNEL&&channelFails)throw new Error('Telegram is down');sent.push({chat,text,buttons});return true;},
  channelFor:async()=>channel});
 const server=await listen(app,t);
 const ask=async(pr,head=HEAD)=>(await fetch(`http://127.0.0.1:${server.address().port}/api/batch-approval/request`,{method:'POST',headers:{Authorization:'Bearer '+pr,'Content-Type':'application/json'},
  body:JSON.stringify({headSha:head,title:'Open a VLB batch within 3 s',askedBy:'Mohit Chadda',files:['server/routes/vlb-batches.mjs']})})).json();

 // Nobody linked: the channel alone cannot approve, so nothing is asked.
 const refused=await ask(901);
 assert.match(refused.error,/None of Mohit Chadda, Dhruv, Stupal and Anoop/);
 await db.query("INSERT INTO mis_telegram_links VALUES('mohitchadda','111'),('dhruv','222')");
 sent.length=0;

 const first=await ask(902);
 assert.equal(first.status,'awaiting');assert.equal(first.sentTo,2);assert.equal(first.channel,true);
 assert.deepEqual(sent.map(m=>m.chat).sort(),['111','222',CHANNEL].sort());
 const copy=sent.find(m=>m.chat===CHANNEL),own=sent.find(m=>m.chat==='111');
 assert.equal(copy.text,own.text);assert.deepEqual(copy.buttons,own.buttons);
 assert.deepEqual(copy.buttons[0].map(b=>b.callback_data),[`bca:${first.id}:a`,`bca:${first.id}:r`]);

 // The channel post fails: the approvers still have it and the request stands.
 channelFails=true;sent.length=0;
 const second=await ask(903,'b'.repeat(40));
 assert.equal(second.status,'awaiting');assert.equal(second.channel,false);assert.deepEqual(sent.map(m=>m.chat).sort(),['111','222']);
 // No channel linked (or A36 switched OFF): only the approvers.
 channelFails=false;channel=null;sent.length=0;
 const third=await ask(904,'c'.repeat(40));
 assert.equal(third.channel,false);assert.deepEqual(sent.map(m=>m.chat).sort(),['111','222']);
});

test('a tap in the linked channel counts for the person who tapped; other channels and other buttons do not',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 const pool={query:(...args)=>args[0].includes('CREATE TABLE')?db.exec(args[0]):db.query(...args),connect:async()=>({query:(...args)=>db.query(...args),release(){}})};
 await db.exec('CREATE TABLE app_settings(setting_key TEXT PRIMARY KEY,setting_value JSONB,updated_at TIMESTAMPTZ);');
 await db.query("INSERT INTO app_settings VALUES('automation_channels',$1::jsonb,NOW())",[JSON.stringify({'batch-change-approval':{chatId:CHANNEL,title:'OTP OPEN BATCHES'}})]);
 const config={botToken:'123456:synthetic_token_abcdefghijklmnopqrstuvwxyz',enabled:true,webhookReady:true,webhookSecret:'s3cret',botUsername:'CaliberMisTestBot'};
 const calls=[],taps=[];
 const app=express();app.use(express.json());
 const service=registerMisTelegram(app,{pool,store:{read:async()=>config,write:async()=>{}},requireSession:(req,res,next)=>next(),
  fetchImpl:async(url,options)=>{calls.push({method:url.split('/').at(-1),body:JSON.parse(options.body)});return {ok:true,status:200,json:async()=>({ok:true,result:{message_id:5}})}},
  onCallback:async input=>{taps.push(input);return input.logins.includes('dhruv')?{answer:'✅ Approved by dhruv at 22:40 IST.',done:true}:{answer:'Only Mohit Chadda, Dhruv, Stupal or Anoop can approve a batch change.'};}});
 await service.initialize();
 await db.query("INSERT INTO mis_telegram_links(login_name,chat_id) VALUES('dhruv','222'),('sitemis','333')");
 const server=await listen(app,t);t.after(()=>service.stop());
 const hook=async body=>(await fetch(`http://127.0.0.1:${server.address().port}/api/mis-telegram/webhook`,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':'s3cret'},body:JSON.stringify(body)})).status;
 const tap=(chat,from,data='bca:0123456789abcdef:a')=>({callback_query:{id:'cb'+from,data,from:{id:from},
  message:{message_id:9,text:'🔐 Batch change approval — PR #902',chat:{id:Number(chat),type:'channel',title:'OTP OPEN BATCHES'},reply_markup:{inline_keyboard:[[{text:'✅ Approve PR #902',callback_data:data}]]}}}});

 // Another channel, or another kind of button in this one: not handled.
 assert.equal(await hook(tap(OTHER_CHANNEL,222)),200);
 assert.equal(await hook(tap(CHANNEL,222,'rel:0123456789abcdef:a')),200);
 assert.equal(taps.length,0);
 // Someone who is not an approver: their own logins are passed, the route refuses, the message stays.
 assert.equal(await hook(tap(CHANNEL,333)),200);
 assert.deepEqual(taps.at(-1),{data:'bca:0123456789abcdef:a',logins:['sitemis'],chatId:'333',keyboard:[[{text:'✅ Approve PR #902',callback_data:'bca:0123456789abcdef:a'}]]});
 assert.equal(calls.some(c=>c.method==='editMessageText'),false);
 // A stranger with no linked login: no login at all.
 assert.equal(await hook(tap(CHANNEL,777)),200);
 assert.deepEqual(taps.at(-1).logins,[]);
 // Dhruv taps in the channel: decided, and the channel's message shows who decided, without its buttons.
 assert.equal(await hook(tap(CHANNEL,222)),200);
 assert.deepEqual(taps.at(-1).logins,['dhruv']);
 const edit=calls.find(c=>c.method==='editMessageText');
 assert.equal(edit.body.chat_id,CHANNEL);assert.match(edit.body.text,/✅ Approved by dhruv/);assert.equal(edit.body.reply_markup,undefined);
 assert.equal(calls.filter(c=>c.method==='answerCallbackQuery').length,5);
});

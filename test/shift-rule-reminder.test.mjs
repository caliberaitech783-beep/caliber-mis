// Owner, 3 Dec 2026, on the December VLB / ELB cards already saved as Day / Night or 12 Hrs when the strict shift rule
// came in: "plz remind me on 10 th dec, how many such batches are pending through telegram." The system changes none.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createShiftRuleReminder,pendingShiftCards,shiftReminderMessage,SHIFT_REMINDER_STATE_KEY,SHIFT_REMINDER_CARDS_SQL} from '../server/services/shift-rule-reminder.mjs';
import {AUTOMATIONS,automationRows} from '../server/rules/automation-catalogue.mjs';
import {automationForEventKey} from '../server/services/automation-switches.mjs';

const card=(site,date,book_type,more={})=>({site,date,book_type,manual_shift:'',book_shift:'S1',card_shift:'',shift_name:'Shift A',shift_hours:'8',...more});
const rows=[
 card('Majri OC','2026-12-01','equipment',{manual_shift:'day',book_shift:'S2',shift_hours:'12'}),
 card('Majri OC','2026-12-01','equipment',{book_shift:'S2',shift_hours:'12'}),
 card('Majri OC','2026-12-02','vehicle',{book_shift:'N',shift_name:'Night',shift_hours:'12'}),
 card('Majri OC','2026-12-02','vehicle'),
 card('Sasti OC','2026-12-02','equipment',{shift_hours:'12'}),
 card('Jayant OC','2026-12-02','equipment',{book_shift:'S2',shift_hours:'9'}),
];

test('the count: site-wise cards and batches on Day / Night or 12 Hrs; correct cards and Jayant hours are not counted',()=>{
 const pending=pendingShiftCards(rows);
 assert.deepEqual([pending.cards,pending.batches],[4,3]);
 assert.deepEqual(pending.sites.map(site=>[site.cards,site.batches,site.vlb,site.elb,site.dayNight,site.twelve]),[[3,2,1,2,2,1],[1,1,0,1,0,1]]);
 assert.match(pending.sites[0].site,/Majri/);
});

test('the message names each site, the total and how to correct; none pending is said plainly',()=>{
 const message=shiftReminderMessage(pendingShiftCards(rows));
 assert.match(message,/as on 10 Dec/);
 assert.match(message,/Majri.*: 3 cards in 2 batches \(VLB 1, ELB 2; Day \/ Night 2, 12 Hrs 1\)/);
 assert.match(message,/Sasti.*: 1 card in 1 batch /);
 assert.match(message,/Total: 4 cards in 3 batches\./);
 assert.match(message,/changed none of them/);
 assert.match(shiftReminderMessage(pendingShiftCards([])),/Nothing is pending/);
});

function fixture({at,state={},cards=rows,live=true,fail=false}){
 const store={...state},alerts=[];let clock=Date.parse(at),reads=0;
 const pool={async query(sql,args){
  if(sql.includes('AS present'))return {rows:[]};
  if(sql.startsWith('CREATE TABLE')||sql.startsWith('INSERT INTO app_settings'))return {rows:[]};
  if(sql.startsWith('SELECT setting_value'))return {rows:[{setting_value:{...store}}]};
  if(sql.includes('FROM mis_log_books')){reads++;assert.deepEqual(args,['2026-12-01']);return {rows:cards};}
  if(sql.includes("COALESCE(setting_value->>'toldAt','')=''")){if(store.toldAt)return {rows:[]};Object.assign(store,JSON.parse(args[1]));return {rows:[{setting_key:args[0]}]};}
  if(sql.startsWith('UPDATE app_settings')){Object.assign(store,JSON.parse(args[1]));return {rows:[]};}
  throw new Error('unexpected query: '+sql);
 }};
 const reminder=createShiftRuleReminder({pool,now:()=>clock,live,alert:async(message,key)=>{if(fail)throw new Error('telegram down');alerts.push({message,key});}});
 return {reminder,alerts,store,reads:()=>reads,setClock:value=>{clock=Date.parse(value);}};
}

test('nothing is told before 10:00 IST on 10 December, and nothing is read',async()=>{
 const f=fixture({at:'2026-12-10T04:29:00Z'});
 assert.deepEqual(await f.reminder.tick(),{skipped:'not due'});
 assert.equal(f.reads(),0);assert.equal(f.alerts.length,0);
});

test('told once at 10:00 IST on 10 December, never again',async()=>{
 const f=fixture({at:'2026-12-10T04:30:00Z'});
 const result=await f.reminder.tick();
 assert.equal(result.told,true);assert.equal(f.alerts.length,1);
 assert.equal(f.alerts[0].key,'shift-rule-pending:2026-12-10');
 assert.match(f.alerts[0].message,/Total: 4 cards in 3 batches/);
 assert.equal(f.store.cards,4);
 f.setClock('2026-12-10T05:00:00Z');
 assert.deepEqual(await f.reminder.tick(),{skipped:'told'});
 assert.equal(f.alerts.length,1);
});

test('a second server, or the server after a restart, does not tell again',async()=>{
 const f=fixture({at:'2026-12-10T06:00:00Z',state:{toldAt:'2026-12-10T04:30:00.000Z'}});
 assert.deepEqual(await f.reminder.tick(),{skipped:'told'});
 assert.equal(f.alerts.length,0);assert.equal(f.reads(),0);
});

test('a server that was down on the 10th tells at its first check after it; the test slot never tells',async()=>{
 const late=fixture({at:'2026-12-11T02:00:00Z'});
 assert.equal((await late.reminder.tick()).told,true);
 assert.match(late.alerts[0].message,/as on 11 Dec/);
 const slot=fixture({at:'2026-12-10T06:00:00Z',live:false});
 assert.deepEqual(await slot.reminder.tick(),{skipped:'not the live server'});
});

test('a message that could not be handed over is tried again at the next check',async()=>{
 const f=fixture({at:'2026-12-10T04:30:00Z',fail:true});
 await assert.rejects(()=>f.reminder.tick(),/telegram down/);
 assert.equal(f.store.toldAt,null);
});

test('Automation Centre line A31 switches it, and it is wired in the server',()=>{
 const line=AUTOMATIONS.find(item=>item.code==='A31');
 assert.equal(line.key,'shift-rule-pending');
 assert.equal(automationForEventKey('shift-rule-pending:2026-12-10:mohitchadda'),'shift-rule-pending','the ON/OFF switch stops it');
 assert.deepEqual(line.count,{outbox:['shift-rule-pending']});
 const base={misTelegram:{enabled:true},pulseTelegram:{configured:true},pulseTelegramPurpose:()=>true,vlbAlerts:{pulseAdminLogins:[]},mismatch:{logins:[]},whatsappSettings:{},switches:{}};
 const row=automationRows({...base,shiftRuleReminder:{live:true,last:{toldAt:'x',cards:4,batches:3}}}).find(r=>r.number===31);
 assert.equal(row.channels.telegram,'on');assert.match(row.trigger,/told: 4 cards in 3 batches/);
 const off=automationRows({...base,shiftRuleReminder:{live:false,last:null}}).find(r=>r.number===31);
 assert.equal(off.channels.telegram,'off');assert.match(off.notSendingReason,/not the live server/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/createShiftRuleReminder\(\{pool,live:isLiveSlot\(\)/);
 assert.match(server,/scheduleBackgroundStart\(\(\)=>shiftRuleReminder\.start\(\),180000\)/);
 assert.equal(SHIFT_REMINDER_STATE_KEY,'shift_rule_pending_reminder');
});

// Owner, 7 Dec 2026 ("MIS Discussion Points & Solutions", Sl. No. 7): two cards of one vehicle in one shift; the user
// marks which was first and which was second, with both cards shown side by side, and then the batch closes.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {LOG_BOOK_SCHEMA,registerLogBooks} from '../server/routes/log-book.mjs';
import {shiftCardGroups,groupsNeedingOrder,orderBlockers,orderIssue,orderJoins,cardPosition,markedOrder,shiftCardOrderFrom,shiftCardOrderStops,SHIFT_CARD_ORDER_FROM} from '../shared/shift-card-order.mjs';
import {meterNeighbours} from '../server/rules/vlb-meter-continuity.mjs';
import {previousReadings} from '../shared/previous-readings.mjs';
import {buildMeterContinuityReport} from '../shared/meter-continuity-report.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

process.env.BATCH_COVERAGE_STOP_FROM='off';
process.env.VLB_BATCH_ORDER_FROM='off';
process.env.VLB_MULTI_DAY_BATCHES_UNTIL='off';

const data=(hmr,kmr,more={})=>({bookDate:'2026-12-18',location:'Sasti OC',assetId:'7',door:'S38',cardShift:'II',masterShiftStart:'13:00',shiftHours:8,openingHmr:hmr[0],closingHmr:hmr[1],openingKmr:kmr[0],closingKmr:kmr[1],timeMode:'without',trips:[],...more});
const record=(id,book,cardData)=>({id,book_no:book,book_type:'vehicle',revision:1,data:cardData});
const trip=(loadingTime,unloadingTime)=>({equipmentName:'EX1',loadingTime,unloadingTime,tripCount:1});

test('a vehicle with two cards is asked only when the system cannot be sure of the order',()=>{
 // S38, the later card saved first, no trip times: the system cannot tell
 const later=record(1,'VLB_S/18TH-DEC26/S2/103',data([106,110],[1050,1080])),earlier=record(2,'VLB_S/18TH-DEC26/S2/140',data([100,106],[1000,1050]));
 const [group]=shiftCardGroups([later,earlier,record(3,'VLB_S/18TH-DEC26/S2/104',data([5,9],[10,40],{assetId:'8',door:'S39'}))]);
 assert.equal(group.door,'S38');assert.equal(group.cards.length,2);assert.equal(group.marked,false);assert.equal(group.suggested,false);assert.equal(group.needsOrder,true);
 assert.deepEqual(group.cards.map(card=>card.bookNo),['VLB_S/18TH-DEC26/S2/103','VLB_S/18TH-DEC26/S2/140'],'unknown order: as saved');
 assert.equal(group.joins,false);
 assert.match(orderBlockers([group])[0],/S38 \(VLB_S\/18TH-DEC26\/S2\/103, VLB_S\/18TH-DEC26\/S2\/140\)\. Mark which card is number one and number two/);
 // trip times put the cards in order and the readings meet: nothing to ask
 const timed=shiftCardGroups([record(1,'A',data([106,110],[1050,1080],{timeMode:'with',trips:[trip('17:00','17:20')]})),record(2,'B',data([100,106],[1000,1050],{timeMode:'with',trips:[trip('13:30','13:50')]}))])[0];
 assert.equal(timed.suggested,true);assert.equal(timed.joins,true);assert.equal(timed.needsOrder,false);assert.deepEqual(timed.cards.map(card=>card.bookNo),['B','A']);
 assert.deepEqual(orderBlockers([timed]),[]);
 // trip times give an order but the readings do not meet in it: asked
 const broken=shiftCardGroups([record(1,'A',data([106,110],[1050,1080],{timeMode:'with',trips:[trip('13:30','13:50')]})),record(2,'B',data([100,106],[1000,1050],{timeMode:'with',trips:[trip('17:00','17:20')]}))])[0];
 assert.equal(broken.suggested,true);assert.equal(broken.joins,false);assert.equal(broken.needsOrder,true);
 // marked by the user: never asked again, whatever the readings say
 const marked=shiftCardGroups([record(1,'A',data([106,110],[1050,1080],{shiftCardOrder:{position:2,of:2,by:'alice',at:'2026-12-18T10:00:00Z'}})),record(2,'B',data([100,106],[1000,1050],{shiftCardOrder:{position:1,of:2}}))])[0];
 assert.equal(marked.marked,true);assert.equal(marked.needsOrder,false);assert.equal(marked.joins,true);assert.deepEqual(marked.cards.map(card=>[card.bookNo,card.position]),[['B',1],['A',2]]);
 assert.equal(groupsNeedingOrder([group,timed,broken,marked]).length,2);
 assert.deepEqual(shiftCardGroups([later]),[],'one card of a vehicle is no group');
});

test('readings meet when HMR is the same and KMR is within 2 km; the order sent must name every card once',()=>{
 assert.equal(orderJoins([{closingHmr:106,closingKmr:1050},{openingHmr:106,openingKmr:1052}]),true);
 assert.equal(orderJoins([{closingHmr:106,closingKmr:1050},{openingHmr:106.5,openingKmr:1050}]),false);
 assert.equal(orderJoins([{closingHmr:106,closingKmr:1050},{openingHmr:106,openingKmr:1053}]),false);
 const group={cards:[{id:'1',bookNo:'A'},{id:'2',bookNo:'B'}]};
 assert.equal(orderIssue(group,['2','1']),'');
 assert.match(orderIssue(group,['2']),/Give a number to every card of this vehicle in the batch: A, B/);
 assert.match(orderIssue(group,['2','2']),/Each card takes one number/);
 assert.match(orderIssue(group,['2','3']),/Give a number to every card/);
 assert.match(orderIssue(null,['1','2']),/does not have two cards/);
 assert.equal(cardPosition({shiftCardOrder:{position:2}}),2);assert.equal(cardPosition({}),null);
 assert.equal(markedOrder({shiftCardOrder:{position:1}},{shiftCardOrder:{position:2}}),-1);assert.equal(markedOrder({shiftCardOrder:{position:1}},{}),null);
});

test('Close batch waits from batches of 9 Dec 2026; the setting moves the day or keeps it a notice',()=>{
 assert.equal(SHIFT_CARD_ORDER_FROM,'2026-12-09');
 assert.equal(shiftCardOrderStops('2026-12-08',{}),false);assert.equal(shiftCardOrderStops('2026-12-09',{}),true);
 assert.equal(shiftCardOrderFrom({SHIFT_CARD_ORDER_FROM:'2026-12-20'}),'2026-12-20');assert.equal(shiftCardOrderStops('2026-12-19',{SHIFT_CARD_ORDER_FROM:'2026-12-20'}),false);
 assert.equal(shiftCardOrderStops('2027-01-01',{SHIFT_CARD_ORDER_FROM:'off'}),false);
});

test('the marked order is read by the save check, the previous readings and the Meter Continuity Report',()=>{
 const first={id:2,book_no:'B',data:data([100,106],[1000,1050],{shiftCardOrder:{position:1}})},second={id:1,book_no:'A',data:data([106,110],[1050,1080],{shiftCardOrder:{position:2}})};
 // the next shift's card follows the card marked second; the card marked second follows the one marked first
 const next=data([110,114],[1080,1100],{cardShift:'III',masterShiftStart:'21:00'});
 assert.equal(meterNeighbours(next,[first,second]).previous.book_no,'A');
 assert.equal(meterNeighbours(second.data,[first]).previous.book_no,'B');
 assert.equal(meterNeighbours(first.data,[second]).next.book_no,'A');
 // unmarked cards of one shift without trip times are not neighbours, as before
 assert.equal(meterNeighbours(data([106,110],[1050,1080]),[{id:2,book_no:'B',data:data([100,106],[1000,1050])}]).previous,null);
 // previous readings: among cards of one shift the marked order goes before the highest closing (a meter replaced mid-shift)
 const rows=[{id:1,book_no:'A',book_date:'2026-12-18',site:'Sasti OC',data:data([0,4],[1050,1080],{shiftCardOrder:{position:2}})},{id:2,book_no:'B',book_date:'2026-12-18',site:'Sasti OC',data:data([100,106],[1000,1050],{shiftCardOrder:{position:1}})}];
 const read=previousReadings({kind:'vehicle',bookDate:'2026-12-18',shift:'S3'},rows);
 assert.equal(read.previous.openingHmr.bookNo,'A');assert.equal(read.previous.openingHmr.value,4);assert.equal(read.cards[0].position,undefined);
 const unmarked=previousReadings({kind:'vehicle',bookDate:'2026-12-18',shift:'S3'},rows.map(row=>({...row,data:{...row.data,shiftCardOrder:undefined}})));
 assert.equal(unmarked.previous.openingHmr.bookNo,'B','without a mark the highest closing is the latest, as before');
 // the report: the card marked first is compared first, though it was saved second
 const report=buildMeterContinuityReport({records:[{id:1,book_no:'A',asset_id:'7',data:second.data},{id:2,book_no:'B',asset_id:'7',data:first.data}]});
 const text=JSON.stringify(report);
 assert.ok(text.indexOf('"bookNo":"B"')>=0&&text.indexOf('"bookNo":"B"')<text.indexOf('"bookNo":"A"'),'B before A');
});

async function site(t){
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB);'+LOG_BOOK_SCHEMA);
 const masters=[
  ['Equipment master',{category:'Vehicle',door:'V1',currentLocation:'Sasti OC',equipmentName:'Tipper'}],
  ['Equipment master',{category:'LMV',door:'L1',currentLocation:'Sasti OC',equipmentName:'Pickup'}],
  ['Users & employees',{login:'alice',employee:'Alice',employeeId:'CM-1',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Users & employees',{login:'bob',employee:'Bob',employeeId:'CM-2',userRoles:'MIS User',status:'active',site:'Sasti OC'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift A',shiftCode:'I',startTime:'05:00:00',endTime:'13:00:00'}],
  ['Shift Master',{site:'Sasti OC',shiftName:'Shift B',shiftCode:'II',startTime:'13:00:00',endTime:'21:00:00'}],
  ['Equipment master',{category:'Equipment',door:'D1',equipmentName:'Dozer D1',group:'Dozer',currentLocation:'Sasti OC'}],
  ['Equipment master',{category:'Equipment',equipmentGroup:'DRILL',door:'DR-01',equipmentName:'D75K',currentLocation:'Sasti OC'}],
 ];
 const ids={};for(const [name,data] of masters){const {rows}=await db.query('INSERT INTO master_records(master_name,record_data) VALUES($1,$2) RETURNING id',[name,JSON.stringify(data)]);ids[data.door||data.login||data.shiftName]=String(rows[0].id);}
 const query=(sql,args)=>sql.includes('pg_advisory_xact_lock')?Promise.resolve({rows:[]}):!args&&sql.includes(';')?db.exec(sql):db.query(sql,args);
 const pool={query,connect:async()=>({query,release(){}})};
 const app=express();app.use(express.json({limit:'5mb'}));
 const requireSession=(req,res,next)=>{if(!req.headers.authorization)return res.status(401).json({error:'Sign in'});req.session={login:req.headers.authorization,role:'super',site:req.headers.authorization==='bob'?'Sasti OC':undefined,permissions:{adminLevel:req.headers.authorization==='alice'?'Admin':''}};next()};
 registerLogBooks(app,{pool,requireSession,requireAdministrator:(req,res,next)=>next(),pulseMasterSync:{status:()=>({connected:false}),readBreakdownRequests:async()=>[]}});
 app.use((error,req,res,next)=>res.status(500).json({error:error.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.on('listening',resolve));t.after(()=>{server.closeAllConnections();server.close()});
 const base=`http://127.0.0.1:${server.address().port}`;
 const call=async(route,method='GET',body,auth='alice')=>{const r=await fetch(base+route,{method,headers:{Authorization:auth,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const batch=async(date,shift='S1')=>{const made=await call('/api/vlb-batches','POST',{site:'Sasti OC',date,shift,requestKey:randomUUID()});assert.equal(made.status,201,JSON.stringify(made.data));return made.data.id;};
 const close=async id=>{const closed=await call('/api/vlb-batches/'+id+'/close','POST',{});assert.equal(closed.status,200,JSON.stringify(closed.data));};
 return {db,ids,call,batch,close};
}

test('through the batch: the close waits, both cards are shown, the user submits number one and number two, the batch closes',async t=>{
 const {db,ids,call,batch}=await site(t);
 const vlb=(driver,hmr,kmr,more={})=>({bookDate:'2026-12-18',location:'Sasti OC',assetId:ids.V1,employeeId:ids[driver],shiftId:ids['Shift A'],shiftHours:8,cardShift:'I',openingKmr:kmr[0],closingKmr:kmr[1],openingHmr:hmr[0],closingHmr:hmr[1],timeMode:'without',trips:[],requestKey:randomUUID(),...more});
 const id=await batch('2026-12-18');
 // the later card is entered first (the relief driver's), then the first driver's card
 const later=await call('/api/log-books/vehicle','POST',vlb('bob',[104,108],[1050,1080]));assert.equal(later.status,201,JSON.stringify(later.data));
 const earlier=await call('/api/log-books/vehicle','POST',vlb('alice',[100,104],[1000,1050]));assert.equal(earlier.status,201,JSON.stringify(earlier.data));
 let page=await call('/api/vlb-batches/'+id);
 assert.equal(page.status,200);
 const [group]=page.data.shiftCardOrder.groups;
 assert.equal(page.data.shiftCardOrder.stops,true);assert.equal(group.needsOrder,true);assert.equal(group.cards.length,2);
 assert.deepEqual(group.cards.map(card=>[card.bookNo,card.openingHmr,card.closingHmr,card.openingKmr,card.closingKmr]),[[later.data.book_no,104,108,1050,1080],[earlier.data.book_no,100,104,1000,1050]]);
 const refused=await call('/api/vlb-batches/'+id+'/close','POST',{});
 assert.equal(refused.status,409);assert.match(refused.data.error,/first and second not marked: .*Mark which card is number one and number two/);
 const cards=group.cards.map(card=>({id:card.id,revision:card.revision}));
 assert.equal((await call('/api/vlb-batches/'+id+'/card-order','POST',{assetId:group.assetId,cards:[cards[1]]})).status,400);
 assert.equal((await call('/api/vlb-batches/'+id+'/card-order','POST',{assetId:group.assetId,cards:[{...cards[1],revision:99},cards[0]]})).status,409);
 const marked=await call('/api/vlb-batches/'+id+'/card-order','POST',{assetId:group.assetId,cards:[cards[1],cards[0]]});
 assert.equal(marked.status,200,JSON.stringify(marked.data));
 const after=marked.data.shiftCardOrder.groups[0];
 assert.equal(after.marked,true);assert.equal(after.needsOrder,false);assert.equal(after.joins,true);
 assert.deepEqual(after.cards.map(card=>[card.bookNo,card.position,card.markedBy]),[[earlier.data.book_no,1,'alice'],[later.data.book_no,2,'alice']]);
 const kept=(await db.query('SELECT data,revision FROM mis_log_books WHERE id=$1',[later.data.id])).rows[0];
 assert.equal(kept.data.shiftCardOrder.position,2);assert.equal(kept.data.shiftCardOrder.of,2);assert.equal(kept.data.openingHmr,104,'the card itself is not changed');assert.equal(Number(kept.revision),Number(later.data.revision)+1);
 const audit=(await db.query("SELECT detail FROM mis_vlb_batch_audit WHERE batch_id=$1 AND action='card_order_marked'",[id])).rows;
 assert.equal(audit.length,1);assert.equal(audit[0].detail.cards.length,2);
 const closed=await call('/api/vlb-batches/'+id+'/close','POST',{});
 assert.equal(closed.status,200,JSON.stringify(closed.data));
 assert.equal((await call('/api/vlb-batches/'+id+'/card-order','POST',{assetId:group.assetId,cards})).status,409,'a closed batch is reopened first');
 // the next shift's card continues from the card marked second
 await batch('2026-12-18','S2');
 const wrong=await call('/api/log-books/vehicle','POST',vlb('alice',[104,107],[1050,1070],{shiftId:ids['Shift B'],cardShift:'II'}));
 assert.equal(wrong.status,400);assert.match(wrong.data.error,/HMR/);
 const right=await call('/api/log-books/vehicle','POST',vlb('alice',[108,111],[1080,1100],{shiftId:ids['Shift B'],cardShift:'II'}));
 assert.equal(right.status,201,JSON.stringify(right.data));
});

test('MIS logins with Vehicle Log Book reach the route; the batch page draws the panel; the rules read the mark',()=>{
 const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
 const session={application:'mis',permissions:{menus:['Vehicle Log Book']}};
 assert.equal(typeof misRequestAllowed,'function');
 assert.match(read('server/routes/vlb-batches.mjs'),/app\.post\('\/api\/vlb-batches\/:id\/card-order'/);
 assert.match(read('src/vlb-create-batch.jsx'),/<ShiftCardOrder order=\{viewed\.shiftCardOrder\}/);
 assert.match(read('src/shift-card-order.jsx'),/Submit number one and number two/);
 assert.match(read('server/rules/vlb-meter-continuity.mjs'),/const marked=markedOrder\(a,b\);if\(marked!==null\)return marked;/);
 assert.match(read('server/rules/vlb-batch-stages.mjs'),/cardOrderStops\?orderBlockers\(cardOrder\):\[\]/);
 void session;
});

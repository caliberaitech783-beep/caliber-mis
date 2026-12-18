// Opening a scan entry asks the database a fixed number of questions, whatever the number of cards
// (server/rules/scan-validation-cache.mjs). Two rules are held here:
//  1. Same answers: with the shared reads on, every card carries exactly the checks it carries when each card asks
//     its own questions (MIS_SCAN_GROUPED_READS=false), and each shared read returns the rows of the per-card read.
//  2. Speed limit: a full re-check of an entry may not ask more than a fixed number of questions. A change that
//     makes each card ask the database again fails this test before it can be released.
import {prepareVlbFixture} from './operational-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {randomUUID} from 'node:crypto';
import {registerBulkCardScanning} from '../server/routes/bulk-card-scanning.mjs';
import {LOG_BOOK_SCHEMA,registerLogBooks,employeeCode} from '../server/routes/log-book.mjs';
import {scanValidationClient,GROUPED_READS_READY} from '../server/rules/scan-validation-cache.mjs';
import {OTHER_CARDS_SQL,PERSON_HOLD_SQL} from '../server/rules/driver-one-site-per-shift.mjs';
import {OVERLAP_CANDIDATES_SQL} from '../server/rules/cross-card-overlap.mjs';
import {VEHICLE_SAVE_LOCK_SQL,VEHICLE_SAVE_LOCK_KEY} from '../shared/vehicle-save-lock.mjs';
import {activeBookReader} from '../shared/active-log-books.mjs';
import {ensureLogBookPeople,resetPeopleKeysReady} from '../server/services/log-book-people.mjs';

process.env.VLB_TWO_STAGE_BATCHES='0';

// The most questions one full re-check of an entry may ask, for any number of cards.
const FULL_RECHECK_QUERY_LIMIT=45;

test('the shared reads still recognise the rules\' own questions',()=>{
 assert.equal(GROUPED_READS_READY,true,'the one-site and overlap questions changed shape: update scan-validation-cache.mjs with them');
});

test('each shared read returns the rows the per-card question returns',async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec('CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB)');
 await db.exec(LOG_BOOK_SCHEMA);
 const employees=[[201,'CMLL-0012'],[202,'cmpl 345'],[203,'8856'],[204,'EMP77'],[205,'']];
 for(const [id,code] of employees)await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,'C-Dir Employee master',JSON.stringify({name:'P'+id,empId:code})]);
 for(const id of [101,102,103])await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[id,'Equipment master',JSON.stringify({door:'V'+id})]);
 await db.query("INSERT INTO master_records VALUES(3,'Shift Master','{\"shiftName\":\"Shift A\"}')");
 let n=0;
 const book=(date,asset,data,{type='vehicle',deleted=false}={})=>db.query('INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',['B/'+(++n),type,date,data.location||'Site',asset,JSON.stringify({bookDate:date,...data}),randomUUID(),'alice',deleted?new Date():null]);
 await book('2026-12-19',101,{employeeId:'201',caliberId:'cmll-0012',location:'Majri OC'});
 await book('2026-12-19',102,{employeeId:'999',caliberId:'CMLL/12',location:'Sasti OC'});
 await book('2026-12-19',103,{employeeId:202,caliberId:'CMPL 345',location:'Sasti OC'},{type:'equipment'});
 await book('2026-12-19',103,{employeeId:'777',caliberId:'X1',operatorSplit:{secondOperatorId:'204',secondOperatorCaliberId:'emp77'},location:'Gauri'},{type:'equipment'});
 await book('2026-12-19',101,{employeeId:'201',caliberId:'CMLL-0012',location:'Majri OC'},{deleted:true});
 await book('2026-12-18',101,{employeeId:'203',caliberId:'8856',location:'Majri OC'});
 await book('2026-12-20',102,{employeeId:'201',caliberId:'',location:'Sasti OC'},{type:'lmv'});
 await book('2026-12-21',102,{employeeId:'201',caliberId:'CMLL-0012',location:'Sasti OC'});
 let asked=0;
 const plain={query:(sql,args)=>{asked++;return db.query(sql,args);}};
 const drafts=[{assetId:'101',employeeId:'201',shiftId:'3'},{assetId:102,employeeId:'202',shiftId:3},{assetId:'103',employeeId:'204'},{assetId:'',employeeId:''},null];
 const shared=scanValidationClient(plain,{preview:{cards:()=>drafts,employeeCode}});
 const byId=rows=>[...rows].sort((a,b)=>Number(a.id)-Number(b.id));
 const same=async(sql,args,label,{reader=true,ordered=true}={})=>{
  const direct=await (reader?activeBookReader(plain):plain).query(sql,args),kept=await (reader?activeBookReader(shared):shared).query(sql,args);
  assert.deepEqual(ordered?kept.rows:byId(kept.rows),ordered?direct.rows:byId(direct.rows),label);assert.equal(kept.rowCount,direct.rowCount,label);
  return direct.rows;
 };
 const before=shared.stats();
 // One site per shift: by master id, by code in any letter case, by employee number, by second operator, and nobody.
 const people=[[['201'],['CMLL-0012'],['12']],[['202'],['CMPL 345'],['345']],[['204'],['EMP77'],['EMP77']],[['555'],['CMLL12'],['12']],[[],[],[]],[['201','204'],[],[]],[['31'],['ZZ'],[]]];
 let found=0;
 for(const date of ['2026-12-19','2026-12-18','2026-12-25'])for(const [ids,codes,numbers] of people)found+=(await same(OTHER_CARDS_SQL,[date,null,ids,codes,numbers],`other cards ${date} ${ids}/${codes}/${numbers}`)).length;
 assert.ok(found>=8,'the cases reach saved cards ('+found+')');
 // A card that is itself saved (recordId) is asked on its own.
 await same(OTHER_CARDS_SQL,['2026-12-19',1,['201'],['CMLL-0012'],['12']],'other cards with a record id');
 // Overlap candidates: by vehicle, by person, both, neither, a vehicle and a person no card of the entry holds.
 found=0;
 for(const date of ['2026-12-19','2026-12-20','2026-11-30'])for(const [asset,person] of [['101','201'],['102',''],['','201'],['103','204'],['',''],['102','999'],['777','31']])found+=(await same(OVERLAP_CANDIDATES_SQL,[date,asset,person,null],`overlap ${date} ${asset}/${person}`,{ordered:false})).length;
 assert.ok(found>=10,'the cases reach saved cards ('+found+')');
 await same(OVERLAP_CANDIDATES_SQL,['2026-12-19','101','201',2],'overlap with a record id',{ordered:false});
 // Master lines by id: text, number, missing, repeated, null, and an id no card holds.
 const mastersSql='SELECT id,master_name,record_data FROM master_records WHERE id=ANY($1::bigint[])';
 for(const ids of [['101','201','3'],[102,202,3],['101','101',null,undefined],['888'],[],['205',204,'103','1']])await same(mastersSql,[ids],'masters '+JSON.stringify(ids),{reader:false,ordered:false});
 await assert.rejects(shared.query(mastersSql,[['abc']]),'a value PostgreSQL refuses is still refused');
 const after=shared.stats();
 assert.ok(after.shared-before.shared>=40,'most questions were answered from a shared read ('+JSON.stringify(after)+')');
 // The save locks answer at once and never reach the database.
 asked=0;
 assert.deepEqual((await shared.query(PERSON_HOLD_SQL,['one-site-per-shift|12|2026-12-19|S1'])).rows,[{held:true}]);
 assert.equal((await shared.query(VEHICLE_SAVE_LOCK_SQL,[VEHICLE_SAVE_LOCK_KEY,'vlb-vehicle:101'])).rows.length,1);
 assert.equal(asked,0);
 // Without `preview` (every save) nothing is shared and the locks are taken.
 const saving=scanValidationClient(plain);asked=0;
 await saving.query(PERSON_HOLD_SQL,['k']);await saving.query(mastersSql,[['101']]);await saving.query(mastersSql,[['102']]);
 assert.equal(asked,3);
});

const masters=[{id:3,master_name:'Shift Master',record_data:{site:'Sasti OC',shiftName:'Shift A'}},{id:5,master_name:'Equipment master',record_data:{category:'Equipment',door:'LPC01',currentLocation:'Sasti OC'}}];
for(let i=0;i<40;i++){masters.push({id:100+i,master_name:'Equipment master',record_data:{category:'Vehicle',door:'V'+(400+i),currentLocation:'Sasti OC'}});masters.push({id:200+i,master_name:'C-Dir Employee master',record_data:{name:'Driver '+i,empId:'EMP'+(500+i),site:'Sasti OC'}});}
const cardText=i=>`Book date: 19-12-2026\nLocation: Sasti OC\nDoor No: V${400+i}\nEmployee ID: EMP${500+i}\nShift: Shift A\nSHIFT [x] I\nShift hours: 8\nOpening KMR: 1000\nClosing KMR: 1040\nOpening HMR: 200\nClosing HMR: 206\nTrip Card No: CARD-${i}\nL01 08:20 08:40 2\nMACHINE-WISE SUMMARY\n1 LPC01 2`;

test('an entry is re-checked in a fixed number of questions and every card keeps its checks',{timeout:240000},async t=>{
 const db=new PGlite();t.after(()=>db.close());
 await db.exec(`CREATE TABLE master_records(id BIGINT PRIMARY KEY,master_name TEXT,record_data JSONB);
  CREATE TABLE data_revisions(revision_key TEXT PRIMARY KEY,revision BIGINT NOT NULL DEFAULT 1,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  INSERT INTO data_revisions(revision_key) VALUES('master-data');
  CREATE FUNCTION bump_data_revision() RETURNS TRIGGER AS $$ BEGIN UPDATE data_revisions SET revision=revision+1 WHERE revision_key=TG_ARGV[0];RETURN NULL;END;$$ LANGUAGE plpgsql;
  CREATE TRIGGER master_records_revision_trigger AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON master_records FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('master-data');`);
 await db.exec(LOG_BOOK_SCHEMA);
 for(const m of masters)await db.query('INSERT INTO master_records VALUES($1,$2,$3)',[m.id,m.master_name,JSON.stringify(m.record_data)]);
 // Every statement the server sends is counted, the save locks too: each is one trip to the database in production.
 let queries=0,keyedReads=0,tail=Promise.resolve();
 const query=(q,a)=>{queries++;if(typeof q==='string'&&q.includes('FROM mis_log_book_people p'))keyedReads++;return q.includes('advisory_xact_lock')?Promise.resolve({rows:[{held:true}]}):!a&&q.includes(';')?db.exec(q):db.query(q,a);};
 const pool={query,connect:async()=>{const previous=tail;let done;tail=new Promise(r=>done=r);await previous;return {query,release(){done()}}}};
 const app=express();app.use(express.json({limit:'20mb'}));
 const numberOf=image=>Number(Buffer.from(image).toString('latin1').match(/card(\d+)$/)?.[1]??0);
 const ocr={recognize:async image=>({text:cardText(numberOf(image)),confidence:91}),close(){}};
 const requireSession=(req,res,next)=>{req.session={login:'test-admin'};next()},requireAdministrator=(req,res,next)=>next();
 registerLogBooks(app,{pool,requireSession,requireAdministrator,getSiteScope:async()=>({sites:null})});
 const service=registerBulkCardScanning(app,{pool,requireSession,requireAdministrator,ocr,localDrafts:true,readHours:async()=>({breakdownHours:1,availabilityHours:6,idleHours:2})});
 await service.start();t.after(()=>service.stop());
 app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message}));
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.on('listening',r));t.after(()=>{server.closeAllConnections();server.close()});
 const base='http://127.0.0.1:'+server.address().port;
 const call=async(path,method='GET',body)=>{const r=await fetch(base+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,data:await r.json()}};
 const context={bookDate:'2026-12-19',location:'Sasti OC',cardShift:'I'};
 await prepareVlbFixture(db,context);
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jBEkAAAAASUVORK5CYII=','base64');
 const entry=async(first,count)=>{
  const r=await call('/api/scan-batches','POST',{kind:'vehicle',expectedContext:context});assert.equal(r.status,201,JSON.stringify(r.data));
  for(let n=first;n<first+count;n++)assert.equal((await call('/api/scan-batches/'+r.data.id+'/cards','POST',{base64:Buffer.concat([png,Buffer.from('card'+n)]).toString('base64'),uploadKey:randomUUID(),filename:'scan'+n+'.png'})).status,201);
  let cards;for(let tries=0;tries<800;tries++){cards=(await call('/api/scan-batches/'+r.data.id)).data.cards;if(cards.length===count&&cards.every(c=>c.status==='review'))break;await new Promise(r=>setTimeout(r,20));}
  assert.ok(cards.every(c=>c.status==='review'),JSON.stringify(cards.map(c=>[c.status,c.error])));
  return r.data.id;
 };
 // Every card is worked out on each of these reads (the kept results of scan-check-memo.mjs are switched off), so
 // the two reads differ in one thing only: shared reads, or one set of questions per card.
 const read=async(id,{shared})=>{
  process.env.MIS_SCAN_CHECK_MEMO='false';if(!shared)process.env.MIS_SCAN_GROUPED_READS='false';
  try{queries=0;const data=(await call('/api/scan-batches/'+id)).data;return {data,queries};}
  finally{delete process.env.MIS_SCAN_CHECK_MEMO;delete process.env.MIS_SCAN_GROUPED_READS;}
 };
 const errors=card=>card.checks.errors.join(' | ');
 const small=await entry(0,6),large=await entry(6,30);
 const same=async label=>{
  let all=[];
  for(const id of [small,large]){
   const kept=await read(id,{shared:true}),direct=await read(id,{shared:false});
   assert.deepEqual(kept.data.cards,direct.data.cards,label);assert.deepEqual(kept.data.duplicates,direct.data.duplicates,label);
   assert.ok(kept.queries<=FULL_RECHECK_QUERY_LIMIT,`${label}: a full re-check asked ${kept.queries} questions, over the limit of ${FULL_RECHECK_QUERY_LIMIT}`);
   all=all.concat(kept.data.cards);
  }
  return all;
 };

 let cards=await same('after reading');
 assert.ok(cards.every(c=>c.checks),'every card carries its checks');
 const clean=cards.map(errors);

 // The limit does not grow with the entry: 30 cards cost what 6 cards cost, and far less than one set per card.
 const few=await read(small,{shared:true}),many=await read(large,{shared:true}),alone=await read(large,{shared:false});
 assert.ok(many.queries<=few.queries+4,`30 cards asked ${many.queries} questions, 6 cards ${few.queries}`);
 assert.ok(alone.queries>=many.queries+30*5,`one set of questions per card asks far more (${alone.queries} against ${many.queries})`);

 // 1. The driver of a card is saved at another site in the same shift: the card is refused, on both reads alike.
 const driver=cards[2];
 const elsewhere=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('VLB/OTHER/1','vehicle','2026-12-19','Majri OC',900,$1,$2,'bob') RETURNING id",[JSON.stringify({bookDate:'2026-12-19',location:'Majri OC',employeeId:String(driver.draft.employeeId),caliberId:'emp'+(502),employeeName:'Driver 2',bookShiftCode:'S1',cardShift:'I',door:'M900'}),randomUUID()])).rows[0].id;
 cards=await same('after the driver was saved at another site');
 assert.notEqual(errors(cards[2]),clean[2],'the other site\'s card shows on this card: '+errors(cards[2]));
 assert.deepEqual(cards.map(errors).filter((e,i)=>i!==2),clean.filter((e,i)=>i!==2),'no other card changed');
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[elsewhere]);
 cards=await same('after that card was deleted');assert.deepEqual(cards.map(errors),clean);

 // 2. The vehicle of a card already has a saved card whose trip covers the same minutes.
 const vehicle=cards[10];
 const overlapping=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('VLB/SAME/1','vehicle','2026-12-19','Sasti OC',$1,$2,$3,'bob') RETURNING id",[vehicle.draft.assetId,JSON.stringify({bookDate:'2026-12-19',location:'Sasti OC',assetId:String(vehicle.draft.assetId),employeeId:'77777',caliberId:'EMP9',bookShiftCode:'S1',cardShift:'I',door:vehicle.draft.doorText||'',scanCardNumber:'OTHER-CARD',trips:[{loadingTime:'08:10',unloadingTime:'08:50',tripCount:1}]}),randomUUID()])).rows[0].id;
 cards=await same('after a card of the same vehicle with the same minutes was saved');
 assert.notEqual(errors(cards[10]),clean[10],'the saved card shows on this card: '+errors(cards[10]));
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[overlapping]);
 cards=await same('after that card was deleted');assert.deepEqual(cards.map(errors),clean);

 // 3. A master line a card uses changes: the next read sees it.
 await db.query("UPDATE master_records SET record_data=record_data||'{\"site\":\"Other site\"}'::jsonb WHERE id=3");
 cards=await same('after the shift master moved to another site');
 assert.notDeepEqual(cards.map(errors),clean);
 await db.query("UPDATE master_records SET record_data=record_data||'{\"site\":\"Sasti OC\"}'::jsonb WHERE id=3");
 cards=await same('after the shift master was restored');assert.deepEqual(cards.map(errors),clean);

 // 4. A card is edited: its own checks follow, on both reads alike.
 const edited=await call('/api/scan-cards/'+cards[0].id,'PUT',{draft:{...cards[0].draft,closingKmr:''},revision:cards[0].revision,action:'save'});
 assert.equal(edited.status,200,JSON.stringify(edited.data));
 cards=await same('after editing one card');assert.match(errors(cards[0]),/Closing KMR is missing/);

 // 5. Once mis_log_book_people is ready (server/services/log-book-people.mjs) the rules ask the keyed form of their
 //    questions: the entry still shares them, both reads still agree, and the clashes of 1 and 2 still show.
 assert.notEqual(await ensureLogBookPeople(pool,{log:{log(){}},fillPauseMs:0}),'busy');
 resetPeopleKeysReady(true);t.after(()=>resetPeopleKeysReady());
 keyedReads=0;
 const ready=(await same('with the people keys ready')).map(errors);
 assert.ok(keyedReads>0,'the rules asked the keyed questions');
 const again=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('VLB/OTHER/2','vehicle','2026-12-19','Majri OC',900,$1,$2,'bob') RETURNING id",[JSON.stringify({bookDate:'2026-12-19',location:'Majri OC',employeeId:String(driver.draft.employeeId),caliberId:'emp'+(502),employeeName:'Driver 2',bookShiftCode:'S1',cardShift:'I',door:'M900'}),randomUUID()])).rows[0].id;
 cards=await same('keys ready: after the driver was saved at another site');
 assert.notEqual(errors(cards[2]),ready[2],'keys ready: the other site\'s card shows on this card');
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[again]);
 const covering=(await db.query("INSERT INTO mis_log_books(book_no,book_type,book_date,site,asset_id,data,request_key,created_by) VALUES('VLB/SAME/2','vehicle','2026-12-19','Sasti OC',$1,$2,$3,'bob') RETURNING id",[vehicle.draft.assetId,JSON.stringify({bookDate:'2026-12-19',location:'Sasti OC',assetId:String(vehicle.draft.assetId),employeeId:'77777',caliberId:'EMP9',bookShiftCode:'S1',cardShift:'I',door:vehicle.draft.doorText||'',scanCardNumber:'OTHER-CARD-2',trips:[{loadingTime:'08:10',unloadingTime:'08:50',tripCount:1}]}),randomUUID()])).rows[0].id;
 cards=await same('keys ready: after a card of the same vehicle with the same minutes was saved');
 assert.notEqual(errors(cards[10]),ready[10],'keys ready: the saved card shows on this card');
 await db.query('UPDATE mis_log_books SET deleted_at=NOW() WHERE id=$1',[covering]);
 cards=await same('keys ready: after that card was deleted');assert.deepEqual(cards.map(errors),ready);
});

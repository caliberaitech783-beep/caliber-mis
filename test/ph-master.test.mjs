// PH Master (owner, 4 Dec 2026): a holiday name, the sites ticked, a date for each ticked site; "OTP ONLY TO MOHIT CHADDA
// AND NOT TO ANYBODY", valid 60 minutes. Nothing enters the calendar, and nothing leaves it, without that OTP.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import express from 'express';
import {createFinalRoster,registerFinalRoster} from '../server/routes/final-roster.mjs';
import {enforceContentDeletionPolicy} from '../server/rules/content-deletion-policy.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';
import {PH_OTP_LOGINS,PH_OTP_MINUTES,PH_REQUEST_MAX,PH_NEAR_DAYS,phExpiresAt,checkHolidayRequest,holidayOtpText,holidayScopeLabel,holidayClash,holidaysAt,holidayMonthsNear} from '../shared/ph-master.mjs';

test('the rule: the OTP goes only to Mohit Chadda for 60 minutes; a request is a name and a date for every ticked site',()=>{
 assert.deepEqual([[...PH_OTP_LOGINS],PH_OTP_MINUTES],[['mohitchadda','manishchadda'],60]);
 assert.equal(phExpiresAt(Date.parse('2026-12-04T10:00:00Z')),'2026-12-04T11:00:00.000Z');
 const good=checkHolidayRequest({name:'  Diwali  ',items:[{scope:'Majri OC',date:'2026-11-08'},{site:'Sasti OC',date:'2026-11-09'}]});
 assert.deepEqual([good.name,good.items.map(i=>[i.scope,i.date,i.wide])],['Diwali',[['Majri OC','2026-11-08',false],['Sasti OC','2026-11-09',false]]]);
 assert.match(checkHolidayRequest({name:'Di',items:[{scope:'Majri OC',date:'2026-11-08'}]}).error,/name of the holiday/);
 assert.match(checkHolidayRequest({name:'Diwali',items:[]}).error,/Tick at least one site/);
 assert.match(checkHolidayRequest({name:'Diwali',items:[{scope:'Majri OC',date:''}]}).error,/Majri OC: Select the date/);
 assert.match(checkHolidayRequest({name:'Diwali',items:[{scope:'Nowhere',date:'2026-11-08'}]}).error,/Nowhere: Choose/);
 assert.match(checkHolidayRequest({name:'Diwali',items:[{scope:'Majri OC',date:'2026-11-08'},{scope:'majri oc',date:'2026-11-09'}]}).error,/Majri OC is in the request twice/);
 assert.match(checkHolidayRequest({name:'Diwali',items:Array.from({length:PH_REQUEST_MAX+1},()=>({scope:'Majri OC',date:'2026-11-08'}))}).error,/at most 60 sites/);
 assert.deepEqual(['*','WCL','Majri OC'].map(holidayScopeLabel),['All sites','Region WCL','Majri OC']);
 const message=holidayOtpText({action:'add',name:'Diwali',items:good.items,requestedBy:'HR One',otp:'123456'});
 assert.match(message,/New public holiday · 2 sites[\s\S]*Holiday: Diwali[\s\S]*1\. Majri OC · 08-11-2026\n2\. Sasti OC · 09-11-2026[\s\S]*OTP: 123456\nValid 60 minutes, single use\. This ONE OTP sanctions the holiday for all 2 sites/);
 assert.match(holidayOtpText({action:'remove',name:'Diwali',items:[good.items[0]],requestedBy:'HR One',reason:'Entered on the wrong date',otp:'654321'}),/Remove a public holiday[\s\S]*Reason: Entered on the wrong date[\s\S]*removes the holiday above/);
 for(const [method,path] of [['POST','/api/final-roster/holidays'],['POST','/api/final-roster/holidays/verify'],['DELETE','/api/final-roster/holidays/7']]){
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}},{path,method}),true,path);
  assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Reports'],misAccess:['Reports'],misMobileAccess:[]}},{path,method}),false,path);
 }
});

const fixture=async({deliver=true,sendPdf=null,approvers=[],hrHolidays=[],paid={reason:''}}={})=>{
 const db=new PGlite();
 await db.exec(`CREATE TABLE mis_attendance_days(site_key TEXT NOT NULL,book_date DATE NOT NULL,site TEXT,level SMALLINT NOT NULL DEFAULT 1,status TEXT,PRIMARY KEY(site_key,book_date));
  CREATE TABLE mis_attendance_masters(id BIGSERIAL PRIMARY KEY,kind TEXT,site TEXT,caliber_code TEXT,book_kind TEXT,from_date DATE,to_date DATE,deleted_at TIMESTAMPTZ);`);
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const clock={now:Date.parse('2026-12-04T06:00:00Z')},otps=[],hrState={down:false,asked:[]};
 const roster=createFinalRoster({pool,now:()=>clock.now,salaryApproved:async()=>'',monthPaid:async({site})=>paid.reason&&(!paid.site||paid.site===site)?paid.reason:'',attendanceRead:async()=>({otDuties:[],attendanceEquipment:[]}),readIndex:async()=>({byNumber:new Map()}),
  readPunches:async()=>({days:[],machine:{asked:true,connected:true,error:''},imported:{asked:true,lines:0}}),hrFinal:async()=>({attendance:[]}),hrLeaveOd:async({from,to})=>{hrState.asked.push(from+'|'+to);if(hrState.down)throw new Error('HR Pulse is not answering');return {leaves:[],ods:[],holidays:hrHolidays.filter(h=>h.date>=from&&h.date<=to)};},approvers:async()=>approvers,sendPdf,
  deliverOtp:deliver?async request=>{otps.push(request);return {sentTo:request.logins,channels:['telegram'],failures:[]};}:async()=>({sentTo:[],failures:['Not connected.']})});
 const all={sites:null},hr={login:'hr.one',name:'HR One'};
 const calendar=async()=>(await roster.holidays()).map(h=>[h.date,h.name,h.scope,h.by,h.sanctionedBy]);
 return {db,roster,clock,otps,hr,all,calendar,hrState};
};
const refused=(promise,status,pattern)=>assert.rejects(promise,error=>{assert.equal(error.status,status,error.message);if(pattern)assert.match(error.message,pattern);return true;});
const DIWALI={name:'Diwali',items:[{scope:'Majri OC',date:'2026-12-08'},{scope:'Sasti OC',date:'2026-12-09'}]};

test('a holiday for many sites, a date each: nothing is in the calendar until the ONE OTP sent to Mohit Chadda is entered',async t=>{
 const {db,roster,clock,otps,hr,all,calendar}=await fixture();
 t.after(()=>db.close());
 await refused(roster.requestHolidays({body:DIWALI,...hr,scope:{sites:['majri ob']},administrator:false}),403);
 await refused(roster.requestHolidays({body:{name:'Diwali',items:[{scope:'WCL',date:'2026-12-08'}]},...hr,scope:all,administrator:false}),403,/MIS administrator/);
 const {waiting}=await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false});
 assert.deepEqual([waiting.action,waiting.name,waiting.items,waiting.sentTo,waiting.by,new Date(waiting.expiresAt).toISOString()],['add','Diwali',[{date:'2026-12-08',scope:'Majri OC'},{date:'2026-12-09',scope:'Sasti OC'}],['mohitchadda','manishchadda'],'HR One','2026-12-04T07:00:00.000Z']);
 assert.deepEqual([otps.length,otps[0].logins,otps[0].eventKey],[1,['mohitchadda','manishchadda'],'ph-master-otp:'+waiting.id]);
 assert.match(otps[0].message,/1\. Majri OC · 08-12-2026\n2\. Sasti OC · 09-12-2026/);
 assert.deepEqual(await calendar(),[],'asked is not sanctioned');
 assert.deepEqual((await roster.overview({month:'2026-12',scope:all})).holidayRequests.map(r=>r.id),[waiting.id]);
 assert.deepEqual((await roster.holidayRequests({scope:{sites:['majri ob']}})).length,0,'a login without every site of the request does not see it waiting');
 await refused(roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false}),429,/less than a minute ago/);
 // Only the person who asked, or Mohit Chadda, enters it; a wrong OTP is counted.
 await refused(roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,login:'someone.else'}),403,/Only the person who asked, or Mohit Chadda/);
 const wrong=otps[0].otp==='000000'?'111111':'000000';
 await refused(roster.verifyHoliday({id:waiting.id,otp:wrong,...hr}),400,/Wrong OTP\. 4 attempts left/);
 assert.deepEqual(await calendar(),[]);
 const done=await roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,login:'MohitChadda',name:'Mohit Chadda'});
 assert.deepEqual([done.action,done.name,done.askedBy,done.enteredBy,done.holidays.map(h=>[h.scope,h.date])],['add','Diwali','HR One','Mohit Chadda',[['Majri OC','2026-12-08'],['Sasti OC','2026-12-09']]]);
 assert.deepEqual(await calendar(),[['2026-12-08','Diwali','Majri OC','HR One','Mohit Chadda / Manish Chadda'],['2026-12-09','Diwali','Sasti OC','HR One','Mohit Chadda / Manish Chadda']]);
 assert.deepEqual((await roster.holidayRequests({scope:all})).length,0);
 await refused(roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,...hr}),400,/already used/);
 // The roster of each site reads its own date.
 const days=async site=>(await roster.siteRoster({site,month:'2026-12'})).holidays.map(h=>h.date);
 assert.deepEqual([await days('Majri OC'),await days('Sasti OC')],[['2026-12-08'],['2026-12-09']]);
 clock.now+=61_000;
 await refused(roster.requestHolidays({body:{name:'Again',items:[{scope:'Sasti OC',date:'2026-12-09'}]},...hr,scope:all,administrator:false}),409,/Sasti OC already has a holiday on 09-12-2026: Diwali \(PH Master\)\. It is not entered twice/);
});

test('the OTP lasts 60 minutes, dies after five wrong tries, and a holiday is removed only with the OTP too',async t=>{
 const {db,roster,clock,otps,hr,all,calendar}=await fixture();
 t.after(()=>db.close());
 const first=(await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false})).waiting;
 clock.now+=59*60_000;
 assert.equal((await roster.holidayRequests({scope:all})).length,1,'still waiting at 59 minutes');
 clock.now+=2*60_000;
 assert.equal((await roster.holidayRequests({scope:all})).length,0);
 await refused(roster.verifyHoliday({id:first.id,otp:otps[0].otp,...hr}),400,/expired/);
 const second=(await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false})).waiting;
 const wrong=otps[1].otp==='000000'?'111111':'000000';
 for(let n=1;n<=4;n++)await refused(roster.verifyHoliday({id:second.id,otp:wrong,...hr}),400,/Wrong OTP/);
 await refused(roster.verifyHoliday({id:second.id,otp:wrong,...hr}),400,/Too many wrong attempts/);
 await refused(roster.verifyHoliday({id:second.id,otp:otps[1].otp,...hr}),400,/cancelled/);
 assert.deepEqual(await calendar(),[]);
 clock.now+=61_000;
 const third=(await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false})).waiting;
 const added=(await roster.verifyHoliday({id:third.id,otp:otps[2].otp,...hr})).holidays;
 // Removing: a reason, the site of the login, and the same OTP. The holiday stays until it is entered.
 await refused(roster.requestHolidayRemoval({id:added[0].id,reason:'short',...hr,scope:all,administrator:false}),400,/at least/);
 await refused(roster.requestHolidayRemoval({id:added[0].id,reason:'Entered on the wrong date',...hr,scope:{sites:['sasti ob']},administrator:false}),403);
 clock.now+=61_000;
 const removal=(await roster.requestHolidayRemoval({id:added[0].id,reason:'Entered on the wrong date',...hr,scope:all,administrator:false})).waiting;
 assert.deepEqual([removal.action,removal.items,removal.reason,otps[3].logins],['remove',[{id:added[0].id,date:'2026-12-08',scope:'Majri OC'}],'Entered on the wrong date',['mohitchadda','manishchadda']]);
 assert.equal((await calendar()).length,2,'asked is not removed');
 const gone=await roster.verifyHoliday({id:removal.id,otp:otps[3].otp,...hr});
 assert.deepEqual([gone.action,gone.holidays[0].removed,await calendar()],['remove',true,[['2026-12-09','Diwali','Sasti OC','HR One','Mohit Chadda / Manish Chadda']]]);
 const kept=(await db.query('SELECT delete_reason,deleted_name,delete_request_id FROM mis_public_holidays WHERE id=$1',[added[0].id])).rows[0];
 assert.deepEqual([kept.delete_reason,kept.deleted_name,kept.delete_request_id],['Entered on the wrong date','HR One',removal.id]);
 await refused(roster.requestHolidayRemoval({id:added[0].id,reason:'Entered on the wrong date',...hr,scope:all,administrator:false}),404);
});

// Owner, 6 Dec 2026 ("Yes, open 1 to 6"). The server's deletion guard stopped Remove of the PH Master from the day it
// was built: the request that asks for the OTP is a DELETE, so a holiday could not be removed from the screen and
// "remove it first, then add it again" could not be done. The real routes behind the real guard.
test('Remove of the PH Master goes through the deletion guard of the server: the OTP is asked, and the holiday leaves only with it',async t=>{
 const {db,roster,clock,otps,calendar}=await fixture();
 const app=express();app.use(express.json());app.use(enforceContentDeletionPolicy);
 registerFinalRoster(app,{roster,requireSession:(req,_res,next)=>{req.session={login:'hr.one',name:'HR One',role:'super',permissions:{}};next();},requireAdministrator:(_req,_res,next)=>next(),getSiteScope:async()=>({sites:null}),isAdministrator:()=>false});
 const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));await db.close();});
 const call=async(method,path,body)=>{const response=await fetch('http://127.0.0.1:'+server.address().port+path,{method,headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:response.status,body:await response.json().catch(()=>({}))};};
 const asked=await call('POST','/api/final-roster/holidays',DIWALI);
 assert.equal(asked.status,202);
 const added=await call('POST','/api/final-roster/holidays/verify',{id:asked.body.waiting.id,otp:otps[0].otp});
 assert.equal(added.status,200);assert.equal((await calendar()).length,2);
 const majri=added.body.holidays.find(holiday=>holiday.scope==='Majri OC');
 clock.now+=61_000;
 // The guard lets only the number of one holiday through: not the list, a word, or anything after the number.
 for(const path of ['/api/final-roster/holidays','/api/final-roster/holidays/all','/api/final-roster/holidays/'+majri.id+'/now']){
  const stopped=await call('DELETE',path,{reason:'Entered on the wrong date'});
  assert.equal(stopped.status,403,path);assert.equal(stopped.body.code,'DELETION_APPROVAL_REQUIRED',path);
 }
 assert.equal(otps.length,1,'a stopped address asks for no OTP');
 // Past the guard the handler keeps its own checks: a written reason, a holiday that exists.
 const short=await call('DELETE','/api/final-roster/holidays/'+majri.id,{reason:'short'});
 assert.equal(short.status,400);assert.match(short.body.error,/at least/);
 assert.equal((await call('DELETE','/api/final-roster/holidays/999999',{reason:'Entered on the wrong date'})).status,404);
 const removal=await call('DELETE','/api/final-roster/holidays/'+majri.id,{reason:'Entered on the wrong date'});
 assert.equal(removal.status,202);
 assert.deepEqual([removal.body.waiting.action,removal.body.waiting.sentTo,removal.body.waiting.reason,otps.length],['remove',['mohitchadda','manishchadda'],'Entered on the wrong date',2]);
 assert.equal((await calendar()).length,2,'asked is not removed: the holiday stays until the OTP is entered');
 const wrong=otps[1].otp==='000000'?'111111':'000000';
 assert.equal((await call('POST','/api/final-roster/holidays/verify',{id:removal.body.waiting.id,otp:wrong})).status,400);
 assert.equal((await calendar()).length,2,'a wrong OTP removes nothing');
 const gone=await call('POST','/api/final-roster/holidays/verify',{id:removal.body.waiting.id,otp:otps[1].otp});
 assert.equal(gone.status,200);
 assert.deepEqual([gone.body.action,(await calendar()).map(holiday=>holiday[2])],['remove',['Sasti OC']]);
 const kept=(await db.query('SELECT delete_reason,deleted_name FROM mis_public_holidays WHERE id=$1',[majri.id])).rows[0];
 assert.deepEqual([kept.delete_reason,kept.deleted_name],['Entered on the wrong date','HR One'],'the holiday removed is kept with who and why');
});

test('a month paid after the OTP was asked stops the whole request; a month only locked does not; no delivery means no request',async t=>{
 const paid={reason:'',site:'Sasti OC'},{db,roster,clock,otps,hr,all,calendar}=await fixture({paid});
 t.after(()=>db.close());
 const {waiting}=await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false});
 await db.query(`INSERT INTO mis_final_roster_months(site_key,month,site,locked_at,locked_by) VALUES('sasti ob','2026-12','Sasti OC',NOW(),'director.one')`);
 paid.reason='The bank file BF-0001 of Sasti OC for December 2026 went to the bank. A fix for this month cannot reach pay.';
 await refused(roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,...hr}),423,/BF-0001 of Sasti OC/);
 assert.deepEqual(await calendar(),[],'not even the site that is not locked');
 await refused(roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,...hr}),400,/cancelled/);
 // Locked for salary but not paid: the holiday is saved and waits for the re-run (owner, 5 Dec 2026).
 paid.reason='';clock.now+=61_000;
 const again=(await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false})).waiting;
 assert.equal((await roster.verifyHoliday({id:again.id,otp:otps.at(-1).otp,...hr})).holidays.length,2);
 assert.equal((await calendar()).length,2);
 const silent=await fixture({deliver:false});
 t.after(()=>silent.db.close());
 await refused(silent.roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false}),409,/Mohit Chadda \/ Manish Chadda have no Telegram or mobile registered/);
 assert.equal((await silent.roster.holidayRequests({scope:all})).length,0);
});

test('the screen: sites ticked with a date each, one OTP button, and the requests waiting for the OTP',()=>{
 const page=readFileSync(new URL('../src/final-roster.jsx',import.meta.url),'utf8');
 assert.match(page,/PH Master \(public holidays\)/);assert.match(page,/Send one OTP to \$\{PH_OTP_NAME\} for/);
 assert.match(page,/\/api\/final-roster\/holidays\/verify/);assert.match(page,/Send OTP to remove/);
 assert.doesNotMatch(page,/Add holiday</,'no holiday is added without the OTP');
 // Owner, 5 Dec 2026: no date is filled in for a site; what is already marked is counted, listed and shown per site.
 assert.doesNotMatch(page,/Date to fill for a site/,'no one date for every site');
 assert.doesNotMatch(page,/\[fill,setFill\]/);
 assert.match(page,/else next\[site\]='';/,'a ticked site starts with no date');
 assert.match(page,/\/api\/final-roster\/holidays\?marked=1/);
 for(const words of ['already marked','in the PH Master (with the OTP)','from HR Pulse (older list)','waiting for the OTP','Already marked at this site','Second holiday: '])assert.ok(page.includes(words),words);
 assert.match(page,/MARKED_HEADINGS\.map\(\(\[key,label\]\)=><SortableHeader/,'the list sorts from its headings');
 // Owner, 5 Dec 2026: "The date itself is the month." The page's month box is the roster's, and says so.
 assert.match(page,/>Roster month<input type="month"/,'the month box is named for the roster');
 assert.doesNotMatch(page,/<label>Month<input/,'no bare Month box');
 assert.ok(page.includes('The holiday goes into the month of its date; the Roster month box above is only for the roster below.'));
});

// Owner, 5 Dec 2026: "every site will have a different or same date that they will take manually … show me how many
// holidays we have already marked. Otherwise, it should not become double."
const HR_DIWALI=[{date:'2026-11-08',name:'Goverdhan Puja (PH)',site:'Majri OC'},{date:'2026-11-09',name:'Deepawali',site:'Sasti OB'}];
test('the rule of no double: the same date, the same name in the year, or one more holiday near it without the tick',()=>{
 const marked=[{date:'2026-11-09',name:'Deepawali',scope:'Sasti OB',hr:true},{date:'2026-11-08',name:'Diwali',scope:'Lalpeth OC'},{date:'2027-01-26',name:'Republic Day',scope:'*'},{date:'2026-12-25',name:'Christmas',scope:'WCL'}];
 assert.deepEqual(holidaysAt(marked,'Sasti OC').map(h=>h.date),['2026-11-09','2026-12-25','2027-01-26'],'its own (whatever the spelling), its region and All sites');
 assert.deepEqual(holidaysAt(marked,'Jayant OC').map(h=>h.date),['2027-01-26'],'an NCL site gets no WCL holiday');
 const clash=(scope,date,name)=>holidayClash({scope,date,name},marked);
 assert.equal(clash('Majri OC','2026-11-08','Diwali'),null,'a site with nothing marked near the date');
 assert.deepEqual([clash('Sasti OC','2026-11-09','Diwali').kind,clash('Sasti OC','2026-11-09','Diwali').message],['same-date','Sasti OC already has a holiday on 09-11-2026: Deepawali (HR Pulse). It is not entered twice.']);
 assert.equal(clash('Sasti OC','2027-01-26','Republic Day').kind,'same-date','an All sites holiday already covers the site');
 assert.deepEqual([clash('Lalpeth OC','2026-12-20',' DIWALI ').kind,clash('Lalpeth OC','2026-12-20',' DIWALI ').message],['same-name','Lalpeth OC already has Diwali on 08-11-2026 (PH Master). To change its date, remove it first, then add it again.']);
 assert.match(clash('Sasti OC','2026-12-02','deepawali').message,/already has Deepawali on 09-11-2026 \(HR Pulse\)\. It is not entered a second time\./);
 assert.equal(clash('Lalpeth OC','2027-11-05','Diwali'),null,'the same name next year is another holiday');
 const near=clash('Sasti OC','2026-11-08','Diwali');
 assert.deepEqual([near.kind,near.with.map(h=>h.date),near.message],['near',['2026-11-09'],'Sasti OC already has Deepawali on 09-11-2026 (HR Pulse). If 08-11-2026 is one more holiday at Sasti OC, tick "Second holiday" for it.']);
 assert.equal(clash('Sasti OC','2026-11-30','Guru Nanak Jayanti').kind,'near','the same month');
 assert.equal(clash('Sasti OC','2026-12-31','New Year eve').kind,'near','Christmas of the region is in the same month');
 assert.equal(clash('Sasti OC','2027-02-0'+(PH_NEAR_DAYS-5),'Vasant Panchami').kind,'near','within 7 days across a month end');
 assert.equal(clash('Sasti OC','2027-02-03','Vasant Panchami'),null,'8 days on, another month');
 assert.equal(clash('WCL','2026-12-25','Christmas').kind,'same-date');assert.equal(clash('WCL','2026-11-09','Diwali'),null,'a region line is checked as before: its own scope and date');
 assert.deepEqual([holidayMonthsNear('2026-11-15'),holidayMonthsNear('2026-12-28'),holidayMonthsNear('2026-11-03')],[['2026-11'],['2026-12','2027-01'],['2026-10','2026-11']]);
 const asked=checkHolidayRequest({name:'Bhai Dooj',items:[{scope:'Sasti OC',date:'2026-11-11',second:true},{scope:'Majri OC',date:'2026-11-11',second:'yes'}]});
 assert.deepEqual(asked.items.map(i=>[i.scope,i.second]),[['Sasti OC',true],['Majri OC',undefined]],'only a real tick is a second holiday');
 assert.match(holidayOtpText({action:'add',name:'Bhai Dooj',items:[{scope:'Sasti OC',date:'2026-11-11',second:true,also:'Deepawali on 09-11-2026 (HR Pulse)'}],requestedBy:'HR One',otp:'123456'}),/1\. Sasti OC · 11-11-2026 · SECOND holiday there, besides Deepawali on 09-11-2026 \(HR Pulse\)\n/);
});

test('what is already marked is counted from both lists, and no OTP is sent for a holiday a site already has',async t=>{
 const {db,roster,clock,otps,hr,all,calendar,hrState}=await fixture({hrHolidays:HR_DIWALI});
 t.after(()=>db.close());
 const ask=(name,items,scope=all)=>roster.requestHolidays({body:{name,items},...hr,scope,administrator:false});
 const before=await roster.markedHolidays({scope:all});
 assert.deepEqual([before.holidays,before.hrHolidays.map(h=>[h.date,h.name,h.scope,h.hr]),before.hrMonths,before.hrMissing],
  [[],[['2026-11-08','Goverdhan Puja (PH)','Majri OC',true],['2026-11-09','Deepawali','Sasti OC',true]],['2026-11','2026-12'],[]],'nothing in the PH Master, two from HR Pulse under the Pulse-II site name, read from November 2026 to this month');
 assert.deepEqual((await roster.markedHolidays({scope:{sites:['majri ob']}})).hrHolidays.map(h=>h.scope),['Majri OC'],'a login sees its own sites');
 // The same date HR Pulse already pays, and another date beside it, are both stopped before any OTP.
 await refused(ask('Diwali',[{scope:'Lalpeth OC',date:'2026-11-08'},{scope:'Sasti OC',date:'2026-11-09'}]),409,/Sasti OC already has a holiday on 09-11-2026: Deepawali \(HR Pulse\)\. It is not entered twice/);
 await refused(ask('Diwali',[{scope:'Sasti OC',date:'2026-11-08'}]),409,/Sasti OC already has Deepawali on 09-11-2026 \(HR Pulse\)\. If 08-11-2026 is one more holiday at Sasti OC, tick "Second holiday"/);
 assert.deepEqual([otps.length,await calendar()],[0,[]],'no OTP for a double');
 // Sites with nothing marked: a date each, typed by hand, the same or different.
 const first=(await ask('Diwali',[{scope:'Lalpeth OC',date:'2026-11-08'},{scope:'Jayant OC',date:'2026-11-10'},{scope:'Dudhichua OC',date:'2026-11-10',second:true}])).waiting;
 assert.deepEqual(first.items,[{date:'2026-11-08',scope:'Lalpeth OC'},{date:'2026-11-10',scope:'Jayant OC'},{date:'2026-11-10',scope:'Dudhichua OC'}],'a tick with nothing beside it is not a second holiday');
 await roster.verifyHoliday({id:first.id,otp:otps[0].otp,...hr});
 const after=await roster.markedHolidays({scope:all});
 assert.deepEqual([after.holidays.map(h=>[h.date,h.scope,h.by,h.sanctionedBy]),after.hrHolidays.length],[[['2026-11-08','Lalpeth OC','HR One','Mohit Chadda / Manish Chadda'],['2026-11-10','Dudhichua OC','HR One','Mohit Chadda / Manish Chadda'],['2026-11-10','Jayant OC','HR One','Mohit Chadda / Manish Chadda']],2]);
 // The same name again on another date; one more holiday only with the tick, and the OTP message says so.
 clock.now+=61_000;
 await refused(ask(' DIWALI ',[{scope:'Lalpeth OC',date:'2026-12-20'}]),409,/Lalpeth OC already has Diwali on 08-11-2026 \(PH Master\)\. To change its date, remove it first/);
 await refused(ask('Bhai Dooj',[{scope:'Sasti OC',date:'2026-11-11'}]),409,/tick "Second holiday"/);
 const second=(await ask('Bhai Dooj',[{scope:'Sasti OC',date:'2026-11-11',second:true}])).waiting;
 assert.deepEqual(second.items,[{date:'2026-11-11',scope:'Sasti OC',second:true,also:'Deepawali on 09-11-2026 (HR Pulse)'}]);
 assert.match(otps[1].message,/1\. Sasti OC · 11-11-2026 · SECOND holiday there, besides Deepawali on 09-11-2026 \(HR Pulse\)/);
 await roster.verifyHoliday({id:second.id,otp:otps[1].otp,...hr});
 assert.equal((await calendar()).length,4);
 // Two requests waiting for one site: the OTP entered second would double it, so it is stopped and cancelled.
 clock.now+=61_000;
 const a=(await ask('Christmas',[{scope:'Majri OC',date:'2026-12-25'}])).waiting;
 clock.now+=61_000;
 const b=(await ask('X-mas',[{scope:'Majri OC',date:'2026-12-24'}])).waiting;
 await roster.verifyHoliday({id:b.id,otp:otps[3].otp,...hr});
 await refused(roster.verifyHoliday({id:a.id,otp:otps[2].otp,...hr}),409,/Majri OC already has X-mas on 24-12-2026 \(PH Master\)/);
 await refused(roster.verifyHoliday({id:a.id,otp:otps[2].otp,...hr}),400,/cancelled/);
 assert.deepEqual((await calendar()).filter(h=>h[2]==='Majri OC').map(h=>h[0]),['2026-12-24']);
 // HR Pulse not answering: the list says which months are missing, and nothing is sent.
 hrState.down=true;clock.now+=61*60_000;
 assert.deepEqual((await roster.markedHolidays({scope:all})).hrMissing,['2026-11','2026-12']);
 const sent=otps.length;
 await refused(ask('Datta Jayanti',[{scope:'Dhoptala OC (2nd)',date:'2026-12-15'}]),503,/HR Pulse holds for December 2026 could not be read just now, so a double holiday cannot be ruled out/);
 assert.equal(otps.length,sent);
});

test('HR Pulse is asked a month at a time and its answer is kept: 5 minutes for this month, an hour for a month before',async t=>{
 const {db,roster,clock,all,hrState}=await fixture({hrHolidays:HR_DIWALI});
 t.after(()=>db.close());
 await roster.markedHolidays({scope:all});await roster.markedHolidays({scope:all});
 assert.deepEqual(hrState.asked,['2026-11-01|2026-11-30','2026-12-01|2026-12-31']);
 clock.now+=6*60_000;await roster.markedHolidays({scope:all});
 assert.deepEqual(hrState.asked.slice(2),['2026-12-01|2026-12-31']);
 clock.now+=60*60_000;await roster.markedHolidays({scope:all});
 assert.deepEqual(hrState.asked.slice(3),['2026-11-01|2026-11-30','2026-12-01|2026-12-31']);
});

// Owner, 5 Dec 2026: once the OTP passes, the result PDF goes to the OTP people, Rohit Karade, and the Site HR, Office HR
// and RHR of every site the holiday covers; the person who asked is left out. A result that cannot go never undoes it.
const RESULT_APPROVERS=[{level:1,scope:'Majri OC',login:'majri.site'},{level:2,scope:'Majri OC',login:'majri.office'},{level:1,scope:'Sasti OC',login:'hr.one'},
 {level:2,scope:'Sasti OC',login:'sasti.office'},{level:3,scope:'WCL',login:'rhr.wcl'},{level:1,scope:'Jayant OC',login:'jayant.site'},{level:1,scope:'*',login:'all.hr'},{level:4,scope:'*',login:'rahulchadda'}];
test('the result of a holiday OTP goes as a PDF to the OTP people, Rohit Karade and the HR heads of every site it covers',async t=>{
 const pdfs=[];
 const {db,roster,clock,otps,hr,all,calendar}=await fixture({approvers:RESULT_APPROVERS,sendPdf:async request=>{pdfs.push(request);return request.logins;}});
 t.after(()=>db.close());
 const {waiting}=await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false});
 assert.equal(pdfs.length,0,'asking sends no result');
 const done=await roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,login:'manishchadda',name:'Manish Chadda'});
 const to=['mohitchadda','manishchadda','rohitkarade','majri.site','majri.office','rhr.wcl','sasti.office'];
 assert.deepEqual([done.resultSentTo,pdfs.length,pdfs[0].logins,pdfs[0].eventKey],[to,1,to,'ph-master-result:'+waiting.id],'not the asker, not Jayant OC, not an All sites line, not Level 4');
 assert.deepEqual([pdfs[0].filename,pdfs[0].buffer.subarray(0,5).toString()],['PH-Master-Diwali-added-2026-12-04-1130.pdf','%PDF-']);
 assert.match(pdfs[0].caption,/^Pulse-II PH Master · holiday added\nDiwali\n08-12-2026 · Majri OC\n09-12-2026 · Sasti OC\nSanctioned by the OTP of Mohit Chadda \/ Manish Chadda on [^\n]+\nAsked by HR One\nFor information: the work is done\.$/);
 // A removal is told the same way, for the site it leaves.
 clock.now+=61_000;
 const majri=done.holidays.find(h=>h.scope==='Majri OC');
 const removal=(await roster.requestHolidayRemoval({id:majri.id,reason:'Entered on the wrong date',...hr,scope:all,administrator:false})).waiting;
 const gone=await roster.verifyHoliday({id:removal.id,otp:otps[1].otp,...hr});
 assert.deepEqual([gone.resultSentTo,pdfs[1].eventKey,pdfs[1].filename],[['mohitchadda','manishchadda','rohitkarade','majri.site','majri.office','rhr.wcl'],'ph-master-result:'+removal.id,'PH-Master-Diwali-removed-2026-12-04-1131.pdf']);
 assert.match(pdfs[1].caption,/holiday removed/);
 assert.equal((await calendar()).length,1);
});

test('a holiday result that cannot be sent never undoes the holiday',async t=>{
 const {db,roster,otps,hr,all,calendar}=await fixture({approvers:RESULT_APPROVERS,sendPdf:async()=>{throw new Error('Telegram is down');}});
 t.after(()=>db.close());
 const {waiting}=await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false});
 const done=await roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,...hr});
 assert.deepEqual([done.resultSentTo,(await calendar()).length],[[],2]);
});

// Owner, 7 Dec 2026: "the resend option should be there", on every OTP box.
test('send the OTP of a holiday again: once a minute, the earlier OTP stops working, the new one sanctions',async t=>{
 const {db,roster,clock,otps,hr,all,calendar}=await fixture();
 t.after(()=>db.close());
 const {waiting}=await roster.requestHolidays({body:DIWALI,...hr,scope:all,administrator:false});
 await refused(roster.resendHoliday({id:waiting.id,login:'hr.one'}),429,/less than a minute ago/);
 clock.now+=61_000;
 await refused(roster.resendHoliday({id:waiting.id,login:'someone.else'}),403,/Only the person who asked/);
 const again=await roster.resendHoliday({id:waiting.id,login:'hr.one'});
 assert.equal(otps.length,2);
 assert.match(otps[1].message,/OTP SENT AGAIN: the earlier OTP of this request no longer works\./);
 assert.notEqual(otps[1].eventKey,otps[0].eventKey,'a message of its own, so it is delivered too');
 assert.equal(new Date(again.waiting.expiresAt).toISOString(),'2026-12-04T07:01:01.000Z','valid 60 minutes from the new OTP');
 if(otps[0].otp!==otps[1].otp)await refused(roster.verifyHoliday({id:waiting.id,otp:otps[0].otp,...hr}),400,/Wrong OTP/);
 await roster.verifyHoliday({id:waiting.id,otp:otps[1].otp,...hr});
 assert.equal((await calendar()).length,2);
 await refused(roster.resendHoliday({id:waiting.id,login:'hr.one'}),409,/no longer waiting/);
 assert.equal(misRequestAllowed({permissions:{separateMisCredentials:true,misDesktopAccess:['Employee master'],misAccess:['Employee master'],misMobileAccess:[]}},{path:'/api/final-roster/holidays/resend',method:'POST'}),true);
});

// Owner, 9 Dec 2026: a driver of one site drives at another site once or twice a month. Cards are entered by scanning,
// so the site of the card asks at the Fetch box and chooses: "Working here on this date only" or "Transferred here
// permanently". Either way the OTP goes to the Project Manager of the driver's own site.
//   - this date only: the site does NOT change; the card of that date saves at the other site; the duty is counted at
//     his own site (the Final Attendance Roster's rule for working at another site); another date needs another OTP;
//   - transferred permanently: the move as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import express from 'express';
import {PGlite} from '@electric-sql/pglite';
import {employeeAtLocation} from '../shared/log-book-access.mjs';
import {deputedAt,dayWorkEntry,dayWorksOf,dutySiteRule,isOneDayOtpHead,ONE_DAY_OTP_HEAD} from '../shared/hr-deputations.mjs';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {registerErpEmployees} from '../server/routes/erp-employee-source.mjs';
import {registerEmployeeSiteMoves,dayWorkMessage,readOneDayWorks} from '../server/routes/employee-site-move.mjs';

const EAST='Dudhichua East OC',WEST='Dudhichua OC';
const person=(number,name,site)=>({caliberId:'CMPL'+number,caliberCode:'CMLL'+number,name,currentDesignationName:'TIPPER DRIVER',site,currentLocation:site,hrListed:true,hrLeft:false,status:'Active',employeeMasterRevision:1});

test('the two sites of the example are two different sites',()=>{
 assert.ok(canonicalSiteName(EAST)&&canonicalSiteName(WEST));
 assert.notEqual(canonicalSiteName(EAST),canonicalSiteName(WEST));
});

test('a one-date entry kept on the person lets the card of that date through, and no other date or site',()=>{
 const ram=person(5001,'RAM',EAST);
 assert.equal(employeeAtLocation(ram,WEST,'2026-12-10'),false);
 const there={...ram,dayWorks:[dayWorkEntry({number:'5001',homeSite:EAST,workSite:WEST,date:'2026-12-10'})]};
 assert.equal(employeeAtLocation(there,WEST,'2026-12-10'),true);
 assert.equal(employeeAtLocation(there,WEST,'2026-12-11'),false,'the next date needs a new OTP');
 assert.equal(employeeAtLocation(there,WEST,'2026-12-09'),false);
 assert.equal(employeeAtLocation(there,EAST,'2026-12-10'),true,'he still belongs to his own site');
 assert.equal(employeeAtLocation(there,'Jayant OC','2026-12-10'),false);
 assert.equal(deputedAt(there,WEST,'2026-12-10').oneDay,undefined,'read back in the shape of an HR Pulse entry');
 // An entry saved without a number takes the person's own.
 assert.equal(dayWorksOf({...ram,dayWorks:[{homeSite:EAST,workSite:WEST,from:'2026-12-10',to:'2026-12-10'}]}).length,1);
 assert.deepEqual(dayWorksOf({...ram,dayWorks:'x'}),[]);
});

test('the roster counts that date at his own site and leaves it out at the other site',()=>{
 const list=[{...dayWorkEntry({number:'5001',homeSite:EAST,workSite:WEST,date:'2026-12-10'}),homeKey:canonicalSiteName(EAST),workKey:canonicalSiteName(WEST)}];
 const read={number:l=>l.n,site:l=>l.site,date:l=>l.day};
 const east=dutySiteRule(canonicalSiteName(EAST),list,read),west=dutySiteRule(canonicalSiteName(WEST),list,read);
 assert.deepEqual(east.workSites,[canonicalSiteName(WEST)]);
 assert.equal(east.here({n:'5001',site:WEST,day:'2026-12-10'}),true);
 assert.equal(west.here({n:'5001',site:WEST,day:'2026-12-10'}),false);
 assert.equal(west.here({n:'5001',site:WEST,day:'2026-12-11'}),true,'a card of another date is not shifted');
 assert.equal(east.here({n:'5001',site:EAST,day:'2026-12-10'}),true,'two shifts of one date are seen together at his own site');
});

const fixture=async({pm={[canonicalSiteName(EAST)]:['east.pm'],[canonicalSiteName(WEST)]:['west.pm']},heads=['nitish'],deliverTo=null}={})=>{
 const db=new PGlite();
 await db.exec('CREATE TABLE master_records(id BIGSERIAL PRIMARY KEY,master_name TEXT,record_data JSONB)');
 for(const record of [person(5001,'RAM',EAST),person(6001,'SHYAM',WEST)])await db.query("INSERT INTO master_records(master_name,record_data) VALUES('Employee master',$1)",[JSON.stringify(record)]);
 const query=(sql,params)=>!params&&sql.includes(';')?db.exec(sql):db.query(sql,params);
 const pool={query,connect:async()=>({query,release(){}})};
 const sent=[],audits=[];
 const app=express();app.use(express.json());
 app.use((req,res,next)=>{res.on('finish',()=>{if(req.audit)audits.push(req.audit)});next()});
 const requireSession=(req,res,next)=>{req.session={login:'west.operator',name:'West Operator'};next()},allow=(req,res,next)=>next();
 const scope={sites:null,label:'All sites'};
 registerErpEmployees(app,{pool,requireSession,requireAdministrator:allow,getSiteScope:async()=>scope});
 registerEmployeeSiteMoves(app,{pool,requireSession,requireAdministrator:allow,getSiteScope:async()=>scope,pmLogins:async(client,site)=>pm[canonicalSiteName(site)]||[],
  headLogins:async()=>heads,
  deliver:async request=>{sent.push(request);const to=deliverTo?request.logins.filter(l=>deliverTo.includes(l)):request.logins;return {sentTo:to,channels:to.length?['telegram']:[],failures:[]};}});
 const server=app.listen(0),base='http://127.0.0.1:'+server.address().port;
 const call=async(path,body)=>{const r=await fetch(base+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});return {status:r.status,body:await r.json().catch(()=>({}))};};
 const record=async id=>(await db.query('SELECT record_data FROM master_records WHERE id=$1',[id])).rows[0].record_data;
 const lookup=(caliberId,location,bookDate)=>call('/api/log-books/employee-lookup?scan=1',{caliberId,location,bookDate});
 const at=mode=>mode==='day'?'/api/log-books/employee-day-work':'/api/log-books/employee-site-move';
 const askOtp=(caliberId,location,bookDate,mode)=>call(at(mode),{caliberId,location,bookDate,card:{door:'V942',cardNo:'A-5512'}});
 const verify=(id,otp,mode='day')=>call(at(mode)+'/'+id+'/verify',{otp});
 return {db,pool,call,record,lookup,askOtp,verify,sent,audits,close:async()=>{server.close();await db.close();}};
};

test('Working here on this date only: OTP from the PM of his own site, the card goes on, the site does not change',async()=>{
 const f=await fixture();
 try{
  assert.equal((await f.lookup('5001',WEST,'2026-12-10')).status,403,'held first: he is of another site');
  const asked=await f.askOtp('5001',WEST,'2026-12-10','day');
  assert.equal(asked.status,201);assert.equal(asked.body.mode,'day');
  assert.deepEqual(f.sent[0].logins,['east.pm','nitish'],'one OTP to the PM of his own site and the MIS head; either gives it');
  assert.match(f.sent[0].message,/went to the Project Manager of Dudhichua East OC and to Nitish Tiwari \(MIS head\)\. Either of them can give it\./);
  assert.match(f.sent[0].message,/working at another site for one date/);
  assert.match(f.sent[0].message,/on 10-12-2026 only/);
  assert.match(f.sent[0].message,/The site does not change/);
  assert.equal((await f.verify(asked.body.otp.id,'000000')).status,400,'a wrong OTP puts nobody on the card');
  assert.equal(employeeAtLocation(await f.record(1),WEST,'2026-12-10'),false);
  const done=await f.verify(asked.body.otp.id,f.sent[0].otp);
  assert.equal(done.status,200);
  assert.equal(done.body.caliberId,'CMPL5001');assert.equal(done.body.moved,null);
  assert.deepEqual(done.body.dayWork,{from:EAST,to:WEST,date:'2026-12-10'});
  const ram=await f.record(1);
  assert.equal(ram.site,EAST);assert.equal(ram.currentLocation,EAST);
  assert.equal(ram.siteMoves,undefined,'no move is written');assert.equal(ram.siteLockedAt,undefined);
  assert.equal(ram.dayWorks.length,1);
  // The card of that date now fetches him at West with no OTP; the next date is held again; East needs nothing.
  assert.equal((await f.lookup('5001',WEST,'2026-12-10')).status,200);
  const next=await f.lookup('5001',WEST,'2026-12-11');
  assert.equal(next.status,403);assert.ok(next.body.siteMove,'the next date offers the two choices again');
  assert.equal((await f.lookup('5001',EAST,'2026-12-11')).status,200,'back at his own site with no OTP');
  assert.equal((await f.lookup('5001',EAST,'2026-12-10')).status,200);
  // The register, and the list the roster reads.
  const works=await readOneDayWorks(f.pool);
  assert.equal(works.length,1);
  assert.deepEqual([works[0].number,works[0].homeKey,works[0].workKey,works[0].from,works[0].to],['5001',canonicalSiteName(EAST),canonicalSiteName(WEST),'2026-12-10','2026-12-10']);
  const register=(await f.call('/api/employee-master/site-moves')).body;
  assert.deepEqual(register.moves,[]);
  assert.deepEqual([register.dayWorks[0].employeeId,register.dayWorks[0].from,register.dayWorks[0].to,register.dayWorks[0].date,register.dayWorks[0].approvedBy.join()],['CMPL5001',EAST,WEST,'2026-12-10','east.pm,nitish']);
  assert.ok(f.audits.some(a=>a.action==='Work at another site for one date by OTP'&&a.details.siteChanged===false));
  // Asked again for a date already given: refused, he already stands there.
  assert.equal((await f.askOtp('5001',WEST,'2026-12-10','day')).status,409);
  // A second date is a second OTP and a second line.
  const again=await f.askOtp('5001',WEST,'2026-12-15','day');
  assert.equal((await f.verify(again.body.otp.id,f.sent.at(-1).otp)).status,200);
  assert.equal((await readOneDayWorks(f.pool)).length,2);assert.equal((await f.record(1)).site,EAST);
 }finally{await f.close();}
});

test('the other way round, and the permanent transfer is still the move it was',async()=>{
 const f=await fixture();
 try{
  const day=await f.askOtp('6001',EAST,'2026-12-10','day');
  assert.deepEqual(f.sent[0].logins,['west.pm','nitish']);
  assert.equal((await f.verify(day.body.otp.id,f.sent[0].otp)).status,200);
  assert.equal((await f.record(2)).site,WEST);
  const move=await f.askOtp('5001',WEST,'2026-12-10');
  assert.equal(move.body.mode,'move');
  assert.match(f.sent[1].message,/site change of a driver \/ operator/);
  assert.deepEqual(f.sent[1].logins,['east.pm'],'the permanent transfer stays with the Project Manager alone');
  const cross=await f.verify(move.body.otp.id,f.sent[1].otp,'day');
  assert.equal(cross.status,400,'a transfer OTP is not taken at the one-date address');assert.match(cross.body.error,/other choice/);
  const done=await f.verify(move.body.otp.id,f.sent[1].otp,'move');
  assert.equal(done.status,200);assert.equal(done.body.moved.to,WEST);assert.equal(done.body.dayWork,undefined);
  assert.equal((await f.record(1)).site,WEST);
  assert.equal((await readOneDayWorks(f.pool)).length,1,'a transfer is not a one-date entry');
 }finally{await f.close();}
});

test('asking the other choice cancels the OTP sent for the first one',async()=>{
 const f=await fixture();
 try{
  const first=await f.askOtp('5001',WEST,'2026-12-10');
  await f.db.query("UPDATE mis_employee_site_move_otps SET requested_at=NOW()-INTERVAL '5 minutes'");
  const second=await f.askOtp('5001',WEST,'2026-12-10','day');
  assert.equal(second.status,201);
  assert.equal((await f.verify(first.body.otp.id,f.sent[0].otp,'move')).status,400,'the transfer OTP no longer works');
  assert.equal((await f.verify(second.body.otp.id,f.sent[1].otp)).status,200);
  assert.equal((await f.record(1)).site,EAST);
 }finally{await f.close();}
});

test('the MIS head is found by login or by name, and gives the OTP when the Project Manager cannot',async()=>{
 assert.equal(ONE_DAY_OTP_HEAD.name,'Nitish Tiwari');
 assert.equal(isOneDayOtpHead({login:'NITISH',name:'NITISH TIWARI'}),true,'the login as the live list holds it');
 assert.equal(isOneDayOtpHead({login:'Nitish',name:'x'}),true);
 assert.equal(isOneDayOtpHead({login:'NITESHSHARMA',name:'NITESH SHARMA'}),false);
 assert.equal(isOneDayOtpHead({login:'CHANDANTIWARI',name:'CHANDAN TIWARI'}),false);
 assert.equal(isOneDayOtpHead({login:'ntiwari.mis',name:'Mr. NITESH  TIWARI'}),true);
 assert.equal(isOneDayOtpHead({login:'ntiwari',employee:'Nitesh Kumar Tiwari'}),false,'another person with a longer name is not him');
 assert.equal(isOneDayOtpHead({login:'nsharma',name:'Nitesh Sharma'}),false);
 assert.equal(isOneDayOtpHead({login:'atiwari',name:'Anand Kumar Tiwari'}),false);
 assert.equal(isOneDayOtpHead({name:'Nitesh Tiwari'}),false,'a line with no login gets no OTP');
 // No Project Manager at his own site: the one-date OTP still goes to the MIS head; a transfer is still refused.
 const noPm=await fixture({pm:{}});
 try{
  const asked=await noPm.askOtp('5001',WEST,'2026-12-10','day');
  assert.equal(asked.status,201);assert.deepEqual(noPm.sent[0].logins,['nitish']);
  assert.equal((await noPm.verify(asked.body.otp.id,noPm.sent[0].otp)).status,200);
  assert.equal((await noPm.askOtp('5001',WEST,'2026-12-12')).status,409);
 }finally{await noPm.close();}
 // The Project Manager has no Telegram: the MIS head alone gets it, and the entry says who it went to.
 const one=await fixture({deliverTo:['nitish']});
 try{
  const asked=await one.askOtp('5001',WEST,'2026-12-10','day');
  assert.deepEqual(asked.body.otp.sentTo,['nitish']);
 }finally{await one.close();}
 // Nobody reachable: refused, naming both.
 const none=await fixture({deliverTo:[]});
 try{
  const asked=await none.askOtp('5001',WEST,'2026-12-10','day');
  assert.equal(asked.status,409);assert.match(asked.body.error,/Neither the Project Manager of Dudhichua East OC nor Nitish Tiwari has a Telegram or mobile registered/);
 }finally{await none.close();}
});

test('the message and the Fetch box say plainly which of the two it is',()=>{
 const m=dayWorkMessage({employeeId:'CMPL5001',name:'RAM',designation:'TIPPER DRIVER',from:EAST,to:WEST,date:'2026-12-10',requestedBy:'West Operator',door:'V942',otp:'123456'});
 assert.match(m,/OTP 123456/);assert.match(m,/Another date needs another OTP/);assert.doesNotMatch(m,/does not change back/);
 const box=readFileSync(new URL('../src/employee-id-lookup.jsx',import.meta.url),'utf8');
 assert.match(box,/Working here on this date only \(OTP\)/);assert.match(box,/Transferred here permanently \(OTP\)/);
 assert.match(box,/\/api\/log-books\/employee-day-work/);
});

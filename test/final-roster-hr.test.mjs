// HR Pulse's view-only Final Attendance Roster: key first, then the person's own Pulse-II rights and sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {registerFinalRosterHr,misSessionOfLogin,mayViewRoster,SIGN_IN_ONCE} from '../server/routes/final-roster-hr.mjs';

const admin=(extra={})=>({login:'office.hr',role:'super',permissions:{separateMisCredentials:true,adminLevel:'Admin',misDesktopAccess:['Employee master'],...extra}});
const call=async({session=admin(),scope={sites:[canonicalSiteName('Majri OC')]},key='k',login='office.hr',path='sites',query={month:'2026-12'}}={})=>{
 const routes={},seen=[];
 const roster={overview:async input=>{seen.push(input);return {sites:[]};},viewRoster:async input=>{seen.push(input);return {site:input.site,people:[]};}};
 registerFinalRosterHr({get:(p,...handlers)=>{routes[p]=handlers;},post(){}},{roster,sessionOf:async()=>session,getSiteScope:async()=>scope,key:()=>'k'});
 const headers={'x-hr-pulse-key':key,'x-hr-pulse-login':login};
 const req={query,get:name=>headers[name]},out={status:200,body:null,seen};
 const res={set(){},status(code){out.status=code;return res;},json(body){out.body=body;return res;}};
 const [guard,handler]=routes['/api/integrations/hr/final-roster/'+path];
 let passed=false;
 await guard(req,res,error=>{if(error)throw error;passed=true;});
 if(passed)await handler(req,res,error=>{throw error;});
 return out;
};

test('the key is needed, and a login with no live Pulse-II sign-in is asked to sign in once',async()=>{
 assert.equal((await call({key:'wrong'})).status,401);
 assert.equal((await call({login:''})).status,403);
 const none=await call({session:null});
 assert.equal(none.status,403);assert.equal(none.body.error,SIGN_IN_ONCE);assert.deepEqual(none.seen,[]);
});

test('only an Admin with the page in their MIS menus, for the sites of their login',async()=>{
 assert.equal(mayViewRoster(admin()),true);
 assert.equal(mayViewRoster(admin({misDesktopAccess:['Dashboard']})),false);
 assert.equal(mayViewRoster({...admin(),role:'normal'}),false);
 const sites=await call();
 assert.equal(sites.status,200);assert.deepEqual(sites.seen[0].scope,{sites:[canonicalSiteName('Majri OC')]});
 const own=await call({path:'site',query:{site:'Majri OC',month:'2026-12'}});
 assert.equal(own.status,200);assert.ok(own.body.marks.length>5);
 const other=await call({path:'site',query:{site:'Sasti OB',month:'2026-12'}});
 assert.equal(other.status,403);assert.deepEqual(other.seen,[]);
});

test('the session used is the first one Pulse still accepts, of that login only',async()=>{
 const pool={query:async()=>({rows:[{token:'old'},{token:'live'}]})},sessionStore={get:async token=>({login:'Office.HR',token})};
 const sessionOf=misSessionOfLogin({pool,sessionStore,validateSession:async(token,session)=>token==='live'?session:null});
 assert.equal((await sessionOf('office.hr')).token,'live');
 assert.equal(await sessionOf('someone.else'),null);
});

const post=async({session=admin(),path='lock',body={site:'Majri OC',month:'2026-11'},scope={sites:[canonicalSiteName('Majri OC')]},located=true,key='k'}={})=>{
 const routes={},seen=[];
 const act=name=>async input=>{seen.push([name,input]);return name==='requestUnlock'?{sentTo:['d'],channels:[]}:{site:input.site,month:input.month,roster:input.roster,final:input.final};};
 const roster={markFinal:act('markFinal'),lock:act('lock'),requestUnlock:act('requestUnlock'),verifyUnlock:act('verifyUnlock')};
 registerFinalRosterHr({get(){},post:(p,...handlers)=>{routes[p]=handlers;}},{roster,sessionOf:async()=>session,getSiteScope:async()=>scope,key:()=>'k',
  signInLocationGuard:async(req,res)=>{if(located)return false;res.status(428).json({error:'location'});return true;}});
 const headers={'x-hr-pulse-key':key,'x-hr-pulse-login':'office.hr'};
 const req={body,get:name=>headers[name]},out={status:200,body:null,seen,req};
 const res={set(){},status(code){out.status=code;return res;},json(answer){out.body=answer;return res;}};
 const [guard,handler]=routes['/api/integrations/hr/final-roster/'+path];
 let passed=false;
 await guard(req,res,error=>{if(error)throw error;passed=true;});
 if(passed)await handler(req,res,error=>{throw error;});
 return out;
};

test('the lock panel: as the person, for their own sites, and recorded in the Audit Trail',async()=>{
 const locked=await post();
 assert.equal(locked.status,200);
 assert.deepEqual(locked.seen,[['lock',{site:'Majri OC',month:'2026-11',login:'office.hr',name:undefined}]]);
 assert.match(locked.req.audit.action,/from HR Pulse/);
 const final=await post({path:'final',body:{site:'Majri OC',month:'2026-11',roster:2,final:false,reason:'entered by mistake'}});
 assert.equal(final.seen[0][1].final,false);
 for(const path of ['unlock','unlock/verify'])assert.equal((await post({path})).status,200);
});

test('the lock panel refuses a wrong key, another site, a login without the page and a sign-in with no location',async()=>{
 for(const [options,status] of [[{key:'x'},401],[{body:{site:'Sasti OB',month:'2026-11'}},403],[{session:admin({misDesktopAccess:['Dashboard']})},403],[{located:false},428]]){
  const out=await post(options);
  assert.equal(out.status,status);assert.deepEqual(out.seen,[]);
 }
});

test('a site is read through the kept view, and only the page\'s Refresh asks for a fresh one',async()=>{
 const opened=await call({path:'site',query:{site:'Majri OC',month:'2026-12'}});
 assert.deepEqual(opened.seen,[{site:'Majri OC',month:'2026-12',fresh:false}]);
 const refreshed=await call({path:'site',query:{site:'Majri OC',month:'2026-12',fresh:'1'}});
 assert.equal(refreshed.seen[0].fresh,true);
});

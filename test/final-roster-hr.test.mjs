// HR Pulse's view-only Final Attendance Roster: key first, then the person's own Pulse-II rights and sites.
import test from 'node:test';
import assert from 'node:assert/strict';
import {canonicalSiteName} from '../shared/site-location.mjs';
import {registerFinalRosterHr,misSessionOfLogin,mayViewRoster,SIGN_IN_ONCE} from '../server/routes/final-roster-hr.mjs';

const admin=(extra={})=>({login:'office.hr',role:'super',permissions:{separateMisCredentials:true,adminLevel:'Admin',misDesktopAccess:['Employee master'],...extra}});
const call=async({session=admin(),scope={sites:[canonicalSiteName('Majri OC')]},key='k',login='office.hr',path='sites',query={month:'2026-12'}}={})=>{
 const routes={},seen=[];
 const roster={overview:async input=>{seen.push(input);return {sites:[]};},siteRoster:async input=>{seen.push(input);return {site:input.site,people:[]};}};
 registerFinalRosterHr({get:(p,...handlers)=>{routes[p]=handlers;}},{roster,sessionOf:async()=>session,getSiteScope:async()=>scope,key:()=>'k'});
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

// HR Pulse › Dashboard › Working now (owner, 3 Dec 2026: "also show how many users are working on which site"; asked,
// he chose the logins signed in right now, in both softwares). Pulse-II gives HR Pulse's server its half: the logins
// whose session was seen in the last 3 minutes, with the key both servers share. The people below are made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createWorkingNowHr,registerWorkingNowHr,workingPlace,WORKING_NOW_SQL,WORKING_WINDOW_SECONDS} from '../server/routes/working-now-hr.mjs';

test('a login is placed as the User Sessions screen places it, with the sites HR Pulse can count by',()=>{
 assert.deepEqual(workingPlace({site:'Sasti OB',managerSites:'Majri OB'},'Manager'),{scope:'site',sites:['Sasti OB'],place:'Sasti OB'});
 assert.deepEqual(workingPlace({managerSites:'Sasti OB | Majri OB'},'Manager'),{scope:'several',sites:['Sasti OB','Majri OB'],place:'Sasti OB | Majri OB'});
 assert.deepEqual(workingPlace({managerSites:['Sasti OB']},'Manager'),{scope:'site',sites:['Sasti OB'],place:'Sasti OB'});
 assert.deepEqual(workingPlace({managerRegion:'WCL'},'Manager'),{scope:'several',sites:[],place:'WCL region'});
 assert.deepEqual(workingPlace({site:'Majri OB',adminLevel:'Super Admin'},'Super Admin'),{scope:'all',sites:[],place:'All locations'});
 assert.deepEqual(workingPlace({site:'Lalpeth OB',designation:'Director'},'Manager'),{scope:'all',sites:[],place:'All locations'});
 assert.deepEqual(workingPlace({},'Maintenance User'),{scope:'none',sites:[],place:'Not assigned'});
 assert.deepEqual(workingPlace(null,''),{scope:'none',sites:[],place:'Not assigned'});
});

const fixture=async()=>{
 const db=new PGlite();
 await db.exec(`CREATE TABLE auth_sessions (token UUID PRIMARY KEY,role TEXT NOT NULL,employee_name TEXT NOT NULL,login_name TEXT NOT NULL DEFAULT '',
   user_type TEXT NOT NULL DEFAULT '',assigned_role TEXT NOT NULL DEFAULT '',permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
   created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
  CREATE TABLE master_records (id BIGSERIAL PRIMARY KEY,master_name TEXT NOT NULL,record_data JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);
 const pool={query:(sql,params)=>db.query(sql,params)};
 let n=0;
 const session=({name,login='',role='user',assignedRole='',permissions={},secondsAgo=0})=>db.query(
  `INSERT INTO auth_sessions(token,role,employee_name,login_name,assigned_role,permissions,last_seen_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,NOW()-make_interval(secs=>$7::int))`,
  [`00000000-0000-4000-8000-${String(++n).padStart(12,'0')}`,role,name,login,assignedRole,JSON.stringify(permissions),secondsAgo]);
 const user=record=>db.query(`INSERT INTO master_records(master_name,record_data) VALUES('Users & employees',$1::jsonb)`,[JSON.stringify(record)]);
 return {db,pool,session,user};
};

test('the logins seen in the last 3 minutes, one line a login, each with its place',async()=>{
 const {pool,session,user}=await fixture();
 await user({login:'majri.operator',employee:'Majri Operator',site:'Majri OB'});
 await user({login:'wcl.manager',employee:'WCL Manager',managerSites:'Sasti OB | Majri OB'});
 await user({login:'sample.director',employee:'Sample Director',site:'Nagpur CO',designation:'Director'});
 await user({login:'region.manager',employee:'Region Manager',managerRegion:'NCL'});
 await session({name:'Majri Operator',login:'Majri.Operator',secondsAgo:20});
 // A second tab or phone of the same login is the same line, with the later time.
 await session({name:'Majri Operator',login:'majri.operator',secondsAgo:150});
 await session({name:'WCL Manager',login:'wcl.manager',assignedRole:'Manager',secondsAgo:60});
 await session({name:'Sample Director',login:'sample.director',secondsAgo:5});
 await session({name:'Region Manager',login:'region.manager',secondsAgo:90});
 // Not in Users & employees: counted, with no place.
 await session({name:'New Login',login:'new.login',secondsAgo:10});
 // An old login with no login name is known by its name.
 await session({name:'Old Style User',login:'',secondsAgo:30});
 // Left the software more than 3 minutes ago, and a Tender tracking session: not counted.
 await session({name:'Gone Home',login:'gone.home',secondsAgo:WORKING_WINDOW_SECONDS+30});
 await session({name:'Tender Reader',login:'tender.reader',permissions:{application:'Tender'},secondsAgo:5});
 const at=Date.parse('2026-12-03T04:00:00Z');
 const answer=await createWorkingNowHr({pool,now:()=>at}).logins();
 assert.equal(answer.asOf,'2026-12-03T04:00:00.000Z');
 assert.equal(answer.withinSeconds,180);
 assert.deepEqual(answer.logins.map(({lastSeenAt,...line})=>line),[
  {login:'majri.operator',name:'Majri Operator',scope:'site',sites:['Majri OB'],place:'Majri OB'},
  {login:'new.login',name:'New Login',scope:'none',sites:[],place:'Not assigned'},
  {login:'old style user',name:'Old Style User',scope:'none',sites:[],place:'Not assigned'},
  {login:'region.manager',name:'Region Manager',scope:'several',sites:[],place:'NCL region'},
  {login:'sample.director',name:'Sample Director',scope:'all',sites:[],place:'All locations'},
  {login:'wcl.manager',name:'WCL Manager',scope:'several',sites:['Sasti OB','Majri OB'],place:'Sasti OB | Majri OB'},
 ]);
 const age=line=>Date.now()-Date.parse(line.lastSeenAt);
 assert.ok(age(answer.logins[0])<60_000,'the later of the two sessions of one login');
 assert.ok(answer.logins.every(line=>age(line)<WORKING_WINDOW_SECONDS*1000+5000));
});

test('the route: the shared key and nothing else, a read that is not audited',async()=>{
 const routes=new Map(),app={get:(path,...handlers)=>routes.set('GET '+path,handlers)};
 let asked=0;
 registerWorkingNowHr(app,{working:{logins:async()=>{asked++;return {asOf:'now',withinSeconds:180,logins:[]};}},key:()=>'k'.repeat(40)});
 assert.deepEqual([...routes.keys()],['GET /api/integrations/hr/working-now']);
 const call=async(headers)=>{
  const [guard,handler]=routes.get('GET /api/integrations/hr/working-now');
  const res={statusCode:200,body:null,headers:{},set(name,value){res.headers[name]=value;return res;},status(code){res.statusCode=code;return res;},json(body){res.body=body;return res;}};
  const req={headers,get:name=>headers[name.toLowerCase()]};
  let passed=false;guard(req,res,()=>{passed=true;});
  if(passed)await handler(req,res,error=>{throw error;});
  return {req,res};
 };
 for(const headers of [{},{'x-hr-pulse-key':'wrong'},{'x-hr-pulse-key':'k'.repeat(39)},{authorization:'Bearer '+'k'.repeat(40)}]){
  const {req,res}=await call(headers);
  assert.equal(res.statusCode,401);assert.equal(req.audit,false);
 }
 assert.equal(asked,0);
 const {req,res}=await call({'x-hr-pulse-key':'k'.repeat(40)});
 assert.equal(res.statusCode,200);assert.deepEqual(res.body,{asOf:'now',withinSeconds:180,logins:[]});
 assert.equal(req.audit,false);assert.equal(res.headers['Cache-Control'],'private, no-store');
 assert.equal(asked,1);
 // No key set on this server: nobody gets the list.
 const closed=new Map();
 registerWorkingNowHr({get:(path,...handlers)=>closed.set(path,handlers)},{working:{logins:async()=>({})},key:()=>''});
 const res2={statusCode:200,set(){return res2;},status(code){res2.statusCode=code;return res2;},json(){return res2;}};
 closed.get('/api/integrations/hr/working-now')[0]({headers:{},get:()=>''},res2,()=>assert.fail('must not pass'));
 assert.equal(res2.statusCode,401);
});

test('it only reads, and Pulse-II serves it',()=>{
 assert.match(WORKING_NOW_SQL,/^SELECT /);
 assert.doesNotMatch(readFileSync(new URL('../server/routes/working-now-hr.mjs',import.meta.url),'utf8'),/\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|TRUNCATE)\b/);
 const server=readFileSync(new URL('../server.mjs',import.meta.url),'utf8');
 assert.match(server,/import \{createWorkingNowHr,registerWorkingNowHr\} from '\.\/server\/routes\/working-now-hr\.mjs';/);
 assert.match(server,/registerWorkingNowHr\(app,\{working:createWorkingNowHr\(\{pool\}\)\}\);/);
});

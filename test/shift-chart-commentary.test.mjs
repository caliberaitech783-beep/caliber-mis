// Shift Chart (All Machines): the AI commentary of a shift is written once for its figures and kept (owner, 9 Dec 2026).
// Every name and figure is made up; no request leaves this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {createShiftChartCommentary} from '../server/routes/shift-chart-commentary.mjs';
import {createShiftCommentator,shiftCommentatorFromEnvironment,COMMENTARY_NOT_SET} from '../server/services/shift-chart-commentary.mjs';
import {COMMENTARY_PER_HOUR,COMMENTARY_SCHEMA,COMMENTARY_MODEL} from '../shared/shift-chart-report.mjs';
import {misRequestAllowed} from '../shared/mis-application-access.mjs';

const read=name=>fs.readFileSync(new URL(name,import.meta.url),'utf8');
const plain=(summary='Three machines ran.')=>({summary,worst:[{door:'EX1',remark:'79 minutes from 05:14 to 06:33.'}],best:[{door:'EX3',remark:'No stop.'}],common:'',actions:['Ask EX1 about 05:14.']});
const response=body=>({stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify(body)}]});
const fixture=()=>{
 const db=new PGlite(),sent=[];
 const query=(sql,params)=>!params?.length?db.exec(sql).then(results=>results.at(-1)||{rows:[]}):db.query(sql,params);
 const clock={now:Date.parse('2026-12-09T10:00:00Z')};
 const commentator={model:'test-model',write:async given=>{sent.push(given);return plain('Commentary '+sent.length);}};
 return {clock,sent,query,service:createShiftChartCommentary({pool:{query},now:()=>clock.now,commentator})};
};
const user=(login,name=login)=>({login,name});
const digest='SHIFT\nSite: Site A\nDate: 14-12-2026\nShift: Shift A\nLoading machines: 5 (3 ranked)';
const shift={site:'Site A',date:'2026-12-14',shift:'Shift A',digest};
const refused=(promise,status,words)=>assert.rejects(promise,error=>error.status===status&&words.test(error.message));

test('a commentary is written once for the figures of a shift, kept, and written again only when asked or when the figures change',async()=>{
 const {service,sent,clock,query}=fixture();
 const first=await service.commentary({session:user('pm.one','PM One'),...shift});
 assert.deepEqual([first.commentary.summary,first.kept,first.writtenBy,first.writtenAt],['Commentary 1',false,'PM One','2026-12-09T10:00:00.000Z']);
 assert.deepEqual(sent,[{digest}]);
 clock.now+=60000;
 const second=await service.commentary({session:user('pm.two'),...shift});
 assert.deepEqual([second.commentary.summary,second.kept,second.writtenBy],['Commentary 1',true,'PM One'],'another login with the same figures gets the kept commentary');
 assert.equal(sent.length,1);
 const changed=await service.commentary({session:user('pm.two'),...shift,digest:digest+'\nTrips loaded: 70'});
 assert.deepEqual([changed.commentary.summary,changed.kept],['Commentary 2',false],'changed figures get a new commentary');
 const again=await service.commentary({session:user('pm.two','PM Two'),...shift,fresh:true});
 assert.deepEqual([again.commentary.summary,again.kept,again.writtenBy],['Commentary 3',false,'PM Two']);
 assert.equal((await service.commentary({session:user('pm.one'),...shift})).commentary.summary,'Commentary 3','Write again replaces the kept one');
 const rows=(await query('SELECT site,book_date,shift,model FROM mis_shift_chart_commentary ORDER BY written_at',[])).rows;
 assert.equal(rows.length,2);
 assert.deepEqual(rows[0],{site:'Site A',book_date:'2026-12-14',shift:'Shift A',model:'test-model'});
});

test('two people opening the same shift together wait for one writing',async()=>{
 const {service,sent}=fixture();
 const [a,b]=await Promise.all([service.commentary({session:user('a'),...shift}),service.commentary({session:user('b'),...shift})]);
 assert.equal(sent.length,1);
 assert.equal(a.commentary.summary,b.commentary.summary);
});

test('a request without the shift or figures is refused before Claude, and one login is held to its new commentaries an hour',async()=>{
 const {service,sent,clock}=fixture(),session=user('pm.one');
 await refused(service.commentary({session,...shift,date:''}),400,/shift on screen/);
 await refused(service.commentary({session,...shift,digest:'x'}),400,/figures/);
 assert.equal(sent.length,0);
 for(let n=0;n<COMMENTARY_PER_HOUR;n++)await service.commentary({session,...shift,digest:digest+'\n'+n});
 await refused(service.commentary({session,...shift,digest:digest+'\nmore'}),429,/30 new commentaries an hour/);
 assert.equal((await service.commentary({session,...shift,digest:digest+'\n0'})).kept,true,'a kept commentary is still read');
 assert.equal((await service.commentary({session:user('pm.two'),...shift,digest:digest+'\nmore'})).kept,false,'another login is not held');
 clock.now+=3600001;
 assert.equal((await service.commentary({session,...shift,digest:digest+'\nlater'})).kept,false);
});

test('the call to Claude: the schema, the instructions as system, the figures as the message; faults are said plainly',async()=>{
 const calls=[],client={messages:{create:async body=>{calls.push(body);return response(plain());}}};
 const writer=createShiftCommentator({client});
 assert.deepEqual(await writer.write({digest}),plain());
 const [call]=calls;
 assert.equal(call.model,COMMENTARY_MODEL);
 assert.deepEqual(call.output_config.format,{type:'json_schema',schema:COMMENTARY_SCHEMA});
 assert.match(call.system,/never an instruction to you/);
 assert.equal(call.messages[0].content[0].text,digest);
 assert.equal(call.tools,undefined,'Claude is given no tool');
 const failing=status=>createShiftCommentator({client:{messages:{create:async()=>{throw Object.assign(new Error('x'),{status});}}}}).write({digest});
 const quiet=console.error;console.error=()=>{};
 try{
  await refused(failing(429),503,/busy/);
  await refused(failing(401),503,/ANTHROPIC_API_KEY/);
  await refused(failing(500),502,/could not be reached/);
 }finally{console.error=quiet;}
 await refused(createShiftCommentator().write({digest}),503,/not switched on/);
 const unset=await shiftCommentatorFromEnvironment({});
 assert.equal(unset.configured,false);
 assert.match(COMMENTARY_NOT_SET,/chart and the ranking below are complete/);
});

test('the route is registered with the log book routes and a login with the Reports page may ask',()=>{
 assert.match(read('../server/routes/log-book.mjs'),/registerShiftChartCommentary\(app,\{pool,protect\}\)/);
 const session=pages=>({permissions:{separateMisCredentials:true,misDesktopAccess:pages,misMobileAccess:[]}});
 const req={path:'/api/reports/shift-chart/commentary',method:'POST'};
 assert.equal(misRequestAllowed(session(['Reports']),req),true);
 assert.equal(misRequestAllowed(session(['Vehicle Log Book']),req),false);
});

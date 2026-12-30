import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {registerAutomationCentre} from '../server/routes/automation-centre.mjs';
import {requireMisAdministrator} from '../shared/mis-admin-access.mjs';
import {misRequestAllowed,misPageAllowed} from '../shared/mis-application-access.mjs';
import {siteChannelKey,shiftReportSites} from '../shared/shift-report-summary.mjs';

const path='/api/automation-centre/my-channels';
const session={login:'operator',role:'super',permissions:{separateMisCredentials:true,adminLevel:'Admin'}};
test('MIS users can read their own channels without access to automation management',()=>{
 assert.ok(misPageAllowed(session,'Automation Centre'));
 assert.ok(misRequestAllowed(session,{method:'GET',path}));
 for(const method of ['POST','PUT','DELETE'])assert.equal(misRequestAllowed(session,{method,path}),false);
 for(const route of ['','/shift-report/people','/channel','/shift-report/marks'])
  assert.equal(misRequestAllowed(session,{method:'GET',path:'/api/automation-centre'+route}),false);
});

test('the channel response and Telegram lookups are limited to assigned sites',async t=>{
 const app=express(),checked=[];
 let profile={},joined=false;
 const settings=Object.fromEntries(shiftReportSites().map(({site},i)=>[siteChannelKey(site),
  {chatId:'-10012345'+i,inviteLink:'https://t.me/+site'+i,linkedBy:'private'}]));
 const pool={async query(sql,args){
  if(sql.includes('mis_telegram_links')){
   assert.deepEqual(args,['operator']);
   return {rows:[{chat_id:'mine'}]};
  }
  return {rows:[{setting_value:settings}]};
 }};
 registerAutomationCentre(app,{pool,requireAdministrator:requireMisAdministrator,
  requireSession(req,res,next){req.session=session;next();},
  async currentUserRecord(identity){assert.deepEqual(identity,{login:'operator'});return profile;},
  misTelegram:{async inChannel(id,me){assert.equal(me,'mine');checked.push(id);return joined;}}});
 const server=app.listen(0,'127.0.0.1');
 t.after(()=>server.close());
 await new Promise(resolve=>server.once('listening',resolve));
 const url='http://127.0.0.1:'+server.address().port;
 const read=async()=>{
  const res=await fetch(url+path+'?site=Majri%20OC&login=admin');
  assert.equal(res.status,200);
  assert.match(res.headers.get('cache-control'),/no-store/);
  return (await res.json()).channels;
 };
 for(const record of [{},{region:'WCL'},{managerRegion:'All'},{site:'Head Office'}]){
  profile=record;assert.deepEqual(await read(),[]);
 }
 assert.deepEqual(checked,[]);
 for(const {site} of shiftReportSites()){
  profile={site,managerSites:'Sasti OC | Majri OC'};
  const entry=settings[siteChannelKey(site)];
  assert.deepEqual(await read(),[{site,joined:false,inviteLink:entry.inviteLink}]);
  assert.deepEqual(checked.splice(0),[entry.chatId]);
 }
 profile={managerSites:'Sasti OC | Majri OC'};
 joined=true;
 settings[siteChannelKey('Majri OC')].lostAt='yesterday';
 assert.deepEqual(await read(),[{site:'Sasti OC',joined:true,inviteLink:''},{site:'Majri OC',joined:false,inviteLink:''}]);
 assert.equal((await fetch(url+'/api/automation-centre')).status,403);
 assert.equal((await fetch(url+'/api/automation-centre/switch',{method:'PUT'})).status,403);
});

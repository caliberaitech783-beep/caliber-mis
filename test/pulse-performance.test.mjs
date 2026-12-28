import test from 'node:test';
import assert from 'node:assert/strict';
import {pulsePerformanceHandler} from '../server/routes/pulse-performance.mjs';
import {createReportLane} from '../server/services/report-lane.mjs';

const grant = 'x'.repeat(43);
const authorized = {from:'2026-12-01',to:'2026-12-01',sites:['Majri OC']};
const response = () => ({
  statusCode:200, set(key,value){this[key]=value;}, status(value){this.statusCode=value;return this;},
  end(){}, json(body){this.body=body;},
});
const request = () => ({body:{grant,sites:['Sasti OC'],from:'2026-11-01'}});

test('Pulse grants are redeemed only with the fixed issuer and before each authorized cached read',async()=>{
  let checks=0,reads=0,sites=authorized.sites;
  const route=pulsePerformanceHandler({pool:{},lane:createReportLane(),fetchImpl:async(url,options)=>{
    checks++;
    assert.equal(url,'https://pulse.cmll.in/api/integrations/mis/performance/redeem');
    assert.equal(options.redirect,'error');
    assert.deepEqual(JSON.parse(options.body),{grant});
    return {ok:true,json:async()=>({...authorized,sites})};
  },read:async({from,to,sites})=>{
    reads++;
    assert.equal(from,authorized.from);
    assert.equal(to,authorized.to);
    return [{site:sites[0],totalTrips:2}];
  }});
  for(const expected of ['majri ob','majri ob','sasti ob']){
    sites=[expected];const req=request(),res=response();
    await route(req,res);
    assert.equal(res.statusCode,200);
    assert.deepEqual(req.logBookScope,{sites:[expected]});
    assert.ok(req.securitySession);
    assert.equal(res.body.readings[0].site,expected);
    assert.match(res['Cache-Control'],/no-store/);
  }
  assert.equal(checks,3);
  assert.equal(reads,2);
});

test('no monthly read for missing, rejected, expired, invalid or unscoped grants',async()=>{
  let reads=0;
  for(const [input,reply,status] of [
    ['',null,401],[grant,{ok:false,status:401},401],[grant,null,503],
    ...[{from:'2026-11-30'},{to:'2026-12-32'},{to:'2099-12-31'},{sites:[]},{sites:null},{sites:['']}]
      .map(override=>[grant,{ok:true,json:async()=>({...authorized,...override})},403]),
  ]){
    const req={body:{grant:input}},res=response();
    await pulsePerformanceHandler({fetchImpl:async()=>reply,read:async()=>{reads++;}})(req,res);
    assert.equal(res.statusCode,status);
    assert.equal(req.logBookScope,undefined);
  }
  assert.equal(reads,0);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {logBookEmployees} from '../shared/log-book-employees.mjs';
import {matchesSmartSearch} from '../shared/smart-search.mjs';
import {employeeAtLocation} from '../shared/log-book-access.mjs';

const driver={id:'1',caliberId:'CMPL19252',caliberCode:'CMLL87001',name:'Vikas Lakada',designation:'VOLVO DRIVER',site:'Jayant OB'};
const operator={id:'2',employeeId:'CMPL4321',name:'Drill Operator',designation:'PC- OPRATOR',site:'Jayant OB'};

test('DCH OB remains an MIS driver without an HR row and retains site and departure checks',()=>{
 const dummy={id:'12893',caliberId:'CMPL12893',caliberCode:'CMLL12893',name:'DCH OB',designation:'DATA ENTRY OPERATOR',department:'OFFICE STAFF',site:'DUDHICHUA OB',status:'Active',hrListed:false};
 const rows=logBookEmployees([dummy],'Dudhichua OC','2026-11-03');
 assert.equal(rows.length,1);
 for(const query of ['DCH OB','CMPL12893','CMLL12893'])assert.ok(matchesSmartSearch(query,rows[0].lookupLabel));
 assert.match(rows[0].lookupLabel,/Temporary Driver/);
 assert.equal(employeeAtLocation(dummy,'Dudhichua OC','2026-11-03'),true,'save validation accepts the same identity');
 assert.equal(logBookEmployees([dummy],'Dudhichua East OC','2026-11-03').length,0);
 for(const change of [{hrLeft:true},{status:'Resigned'},{caliberId:'CMPL12894',caliberCode:'CMLL12894'}])assert.equal(logBookEmployees([{...dummy,...change}],'Dudhichua OC','2026-11-03').length,0);
 assert.equal(dummy.designation,'DATA ENTRY OPERATOR','master designation is unchanged');
});

test('all log books offer drivers and operators at the selected site, with both IDs searchable',()=>{
 const rows=logBookEmployees([driver,operator,{...driver,id:'3',site:'Sasti OC'},
  {...driver,id:'4',designation:'HELPER'}, {...driver,id:'5',designation:'OPERATOR HELPER'},
  {...driver,id:'6',designation:'Lathe Operator'}, {...driver,id:'7',designation:'Driver Trainer'},
  {...driver,id:'8',hrLeft:true}, {...driver,id:'9',hrListed:false},
  {...driver,id:'10',status:'Resigned'}],'Jayant OB','2026-11-24');
 assert.deepEqual(rows.map(row=>row.id),['1','2']);
 for(const query of ['CMPL19252','CMLL87001','19252','87001','Vikas'])assert.ok(matchesSmartSearch(query,rows[0].lookupLabel),'search '+query);
 assert.match(rows[0].lookupLabel,/CMPL19252 \/ CMLL87001 · Vikas Lakada · VOLVO DRIVER/);
 assert.match(rows[1].lookupLabel,/CMPL4321 \/ CMLL4321/);
 assert.deepEqual(logBookEmployees([driver],''),[],'a site is required');
});

test('approved moves offer an employee only at the site on the card date',()=>{
 const moved={...driver,site:'Sasti OC',siteMoves:[{from:'Jayant OB',to:'Sasti OC',fromDate:'2026-11-25'}]};
 assert.equal(logBookEmployees([moved],'Jayant OB','2026-11-24').length,1);
 assert.equal(logBookEmployees([moved],'Sasti OC','2026-11-24').length,0);
 assert.equal(logBookEmployees([moved],'Jayant OB','2026-11-25').length,0);
 assert.equal(logBookEmployees([moved],'Sasti OC','2026-11-25').length,1);
});

test('matching numbers never silently choose between different employees',()=>{
 const rows=logBookEmployees([driver,{...driver,id:'11',name:'Vikas Sunil Lakada'}],'Jayant OB');
 assert.equal(rows.length,2);
 assert.deepEqual(rows.map(row=>row.id),['1','11']);
});

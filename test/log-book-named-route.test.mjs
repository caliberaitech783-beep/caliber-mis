import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {registerLogBooks} from '../server/routes/log-book.mjs';

test('named log-book endpoints never enter the generic log-book save route',async t=>{
 const app=express();app.use(express.json());
 const auth=(req,_res,next)=>{req.session={login:'test'};next()};
 registerLogBooks(app,{pool:{query:async()=>{throw Error('generic save route was reached')}},requireSession:auth,requireAdministrator:auth,getSiteScope:async()=>({sites:null})});
 app.post('/api/log-books/employee-lookup',(_req,res)=>res.json({route:'employee-lookup'}));
 const server=app.listen(0,'127.0.0.1');
 await new Promise(resolve=>server.on('listening',resolve));
 t.after(()=>{server.closeAllConnections();server.close()});
 const response=await fetch(`http://127.0.0.1:${server.address().port}/api/log-books/employee-lookup`,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{route:'employee-lookup'});
});

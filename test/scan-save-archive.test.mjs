import test from 'node:test';
import assert from 'node:assert/strict';
import {createSaveArchive} from '../server/services/scan-save-archive.mjs';

test('slow archives return pending while one shared storage job continues',async()=>{
 let finish,calls=0;
 const pending={status:'pending'},archive=createSaveArchive(async()=>{calls++;return new Promise(resolve=>{finish=resolve})},{timeoutMs:10,pending});
 assert.deepEqual(await Promise.all([archive({id:'one'}),archive({id:'one'})]),[pending,pending]);
 assert.equal(calls,1);
 const waiting=archive({id:'one'});finish({status:'saved'});
 assert.deepEqual(await waiting,{status:'saved'});
});

test('fast archives keep their result and storage failures do not fail a committed save',async()=>{
 const fast=createSaveArchive(async()=>({status:'saved'}));
 assert.deepEqual(await fast({id:'one'}),{status:'saved'});
 const broken=createSaveArchive(async()=>{throw Error('storage unavailable')});
 assert.deepEqual(await broken({id:'two'}),{status:'pending'});
});

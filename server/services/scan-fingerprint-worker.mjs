// Worker thread for scan-fingerprint-pool.mjs: one fingerprint, or one comparison, at a time.
import {parentPort} from 'node:worker_threads';
import {fingerprintScanImage} from './scan-fingerprint.mjs';
import {closestIndex} from './scan-fingerprint-pool.mjs';

// A job is a fingerprint ({image}) or the closest of the cards already uploaded ({closest}).
parentPort.on('message',async({id,image,closest})=>{
 try{
  if(closest){parentPort.postMessage({id,result:closestIndex(closest.fingerprint,closest.fingerprints,closest.settings)});return;}
  parentPort.postMessage({id,result:await fingerprintScanImage(Buffer.from(image.buffer,image.byteOffset,image.byteLength))});
 }
 catch(error){parentPort.postMessage({id,error:error?.message||String(error)});}
});

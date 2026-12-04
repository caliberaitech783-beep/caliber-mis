// Worker thread of the OT & Multiple Duties step reading (ot-steps-engine.mjs): one engine, its joined readings held
// between presses. An answer's bytes are handed to the main thread, not copied.
import {parentPort} from 'node:worker_threads';
import {createOtStepsEngine} from './ot-steps-engine.mjs';

const engine=createOtStepsEngine();
// Readings unused for hours are let go even when nobody presses.
setInterval(()=>engine.prune(),60000);
parentPort.on('message',({id,op,input})=>{
 try{
  const result=engine[op](input);
  parentPort.postMessage({id,result},result?.body instanceof Uint8Array?[result.body.buffer]:[]);
 }catch(error){parentPort.postMessage({id,error:error?.message||String(error),status:error?.status});}
});

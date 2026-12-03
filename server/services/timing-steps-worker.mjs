// Worker thread of the Trip Timing & Gap and Loading (Chart) step reading (timing-steps-engine.mjs): one engine, its
// readings and site-days held between presses. An answer's bytes are handed to the main thread, not copied.
import {parentPort} from 'node:worker_threads';
import {createTimingEngine} from './timing-steps-engine.mjs';

const engine=createTimingEngine();
// Readings and site-days unused for hours are let go even when nobody presses.
setInterval(()=>engine.prune(),60000);
parentPort.on('message',({id,op,input})=>{
 try{
  const result=engine[op](input);
  parentPort.postMessage({id,result},result?.body instanceof Uint8Array?[result.body.buffer]:[]);
 }catch(error){parentPort.postMessage({id,error:error?.message||String(error),status:error?.status});}
});

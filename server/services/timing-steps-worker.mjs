// Worker thread of the Trip Timing & Gap and Loading (Chart) step reading (timing-steps-engine.mjs): one engine, its
// readings held between presses until a changed card replaces them.
import {parentPort} from 'node:worker_threads';
import {createTimingEngine} from './timing-steps-engine.mjs';

const engine=createTimingEngine();
parentPort.on('message',({id,op,input})=>{
 try{parentPort.postMessage({id,result:engine[op](input)});}
 catch(error){parentPort.postMessage({id,error:error?.message||String(error),status:error?.status});}
});

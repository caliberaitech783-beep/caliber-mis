// One run of the Shift wise report summary's figures on its own thread (server/rules/shift-report-figures.mjs), so the
// cards and the Employee Master of a locked batch are never unpacked on the thread that answers requests. A thread is
// started for one batch and ends with it: a batch is locked a few dozen times a day.
import {parentPort,workerData} from 'node:worker_threads';
import {shiftReportFigures} from '../rules/shift-report-figures.mjs';

try{parentPort.postMessage({result:shiftReportFigures(workerData)});}
catch(error){parentPort.postMessage({error:String(error?.message||error).slice(0,300)});}

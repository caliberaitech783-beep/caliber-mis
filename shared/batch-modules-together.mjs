// VLB, LMV, DLB and ELB of one batch are worked together (owner, 7 Dec 2026, "MIS Discussion Points & Solutions",
// Sl. No. 6: "only one batch will be created, but the four internal modules ... should be allowed to work in tandem").
// Before this a batch moved VLB open -> Lock VLB -> LMV -> DLB -> ELB, one after another, so one user worked and the
// others of the site waited. Now, while the batch is open:
// - VLB, LMV, DLB and ELB cards are added and changed in every open stage, by hand or by scan, by different users
//   at the same time. A VLB card changed after Lock VLB updates the batch's machine trips at once.
// - Close batch does Lock VLB, Lock LMV and Lock DLB itself, with their checks. The lock buttons stay, for a site
//   that wants to fix its trips first; nobody has to press them.
// - No batch waits for an older batch of the site to lock a stage.
// Not changed: one batch at a time (what may be created or reopened is decided as before), a closed batch is
// reopened before its cards change, and the hard rule at Close: every VLB, ELB and LMV machine of the site needs an
// answer (shared/batch-coverage-stop.mjs), with an ELB for every loading machine.
// It is what the November locking pause did (shared/batch-lock-pause.mjs), made permanent and with DLB.
// The Azure setting BATCH_MODULES_TOGETHER=off brings the stage order back (a setting change restarts the app).
import {batchLockPause,batchLockPauseNote} from './batch-lock-pause.mjs';

const OFF=['0','off','false','no'];
export const batchModulesTogether=(env=process.env)=>!OFF.includes(String(env?.BATCH_MODULES_TOGETHER||'').trim().toLowerCase());

// The stages stop nobody: the modules are worked together, or the old locking pause still runs.
export const batchStagesFree=(env=process.env,now=new Date())=>batchModulesTogether(env)||batchLockPause(env,now).active;

export const MODULES_TOGETHER_NOTE='VLB, LMV, DLB and ELB are worked together in this batch: different users can add and change their cards at the same time while the batch is open. Close batch locks VLB, LMV and DLB itself, and waits until every VLB, ELB and LMV machine of the site has an answer.';

// What the batch page is told: {active, until, endsAt, together, note}.
export function batchStagesFreeInfo(env=process.env,now=new Date()){
 if(batchModulesTogether(env))return {active:true,until:null,endsAt:null,together:true,note:MODULES_TOGETHER_NOTE};
 const pause=batchLockPause(env,now);
 return {...pause,together:false,note:batchLockPauseNote(pause)};
}

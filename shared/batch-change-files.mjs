// Owner, 12 Dec 2026: any change to MIS batch work needs a Telegram Approve from Mohit Chadda, Dhruv, Stupal or Anoop before it
// goes live. Batch work means VLB / ELB / LMV / DLB batches, card scanning and reading, card auto-save, lock and
// close, the batch list and the card checks. It is decided by the files a change touches, not by its title.
//
// A file counts when it is app code (server/, shared/, src/) and its name speaks of that work. Reports and
// dashboards that only read batches do not count (they change most days and were not asked for); tests and
// documents never count. server.mjs is not listed: nearly every change touches it, and the batch routes live in
// their own files.
const APP_CODE=/^(?:server|shared|src)\//;
const BATCH_WORDS=/(?:^|[\/._-])(?:vlb|elb|lmv|dlb)(?=[\/._-])|scan|batch|log-?book|trip-card|card-|-card|auto-save/i;
const NOT_BATCH=/report|dashboard|batch-change-/i;

export function isBatchChangeFile(path){
 const file=String(path||'').trim().replaceAll('\\','/');
 if(!APP_CODE.test(file))return false;
 const name=file.slice(file.indexOf('/')+1);
 return BATCH_WORDS.test(name)&&!NOT_BATCH.test(name);
}

export const batchChangeFiles=files=>[...new Set((files||[]).map(f=>String(f||'').trim().replaceAll('\\','/')).filter(isBatchChangeFile))];

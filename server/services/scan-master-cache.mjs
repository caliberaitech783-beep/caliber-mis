// Card reading and the scan-entry read match every card against the master lists. The Employee master
// alone is about 20,000 records / 44 MB (11 Nov 2026), and it was read from the database for every
// card: the transfer held a connection for seconds and unpacking it froze the server, which filled the
// 10-connection pool for everyone.
//
// The lists are now read once per master-data revision. Every insert, update or delete on
// master_records bumps data_revisions('master-data') through a trigger, so one tiny query tells whether
// the copy in memory is still current. Use this only with a connection that is not inside a transaction
// that writes masters: the revision is read before the lists, so a change made while they load just
// makes the next read reload.
export const MASTER_SQL="SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY id";
const REVISION_SQL="SELECT revision FROM data_revisions WHERE revision_key='master-data'";

// A master change used to reload every list, the 35-44 MB Employee master too, even when only a few
// Equipment rows changed (19 Dec 2026: "master-matching" took 4.5 to 5.4 s of an Open scan batch read right
// after a change). Before a load the lists are fingerprinted one master at a time (row ids, versions and
// positions; no record data is read). A list whose fingerprint is the one kept is not read again. A changed,
// added or deleted row changes its list's fingerprint, so the answer is exactly what a full read gives.
const FINGERPRINT_SQL="SELECT master_name,md5(string_agg(id::text||':'||xmin::text||':'||ctid::text,',' ORDER BY id)) AS fp FROM master_records WHERE master_name=ANY($1::text[]) GROUP BY master_name";
const byId=(a,b)=>{const x=String(a.id),y=String(b.id);return x.length!==y.length?x.length-y.length:x<y?-1:x>y?1:0;};

async function readFingerprints(client,names){
 try{
  const result=await client.query(FINGERPRINT_SQL,[names]);
  if(!Array.isArray(result?.rows))return null;
  const map=new Map(names.map(name=>[name,'']));
  for(const row of result.rows){if(typeof row?.fp!=='string'||!names.includes(row.master_name))return null;map.set(row.master_name,row.fp);}
  return map;
 }catch{return null;}
}

export function createMasterCache(){
 const entries=new Map(),parts=new Map();
 let hits=0,loads=0,reused=0;
 async function load(client,names,again){
  // The first load of a list on this server reads it whole, as before (no extra statement); from the second
  // load on, the fingerprints say which lists really changed.
  const fps=again?await readFingerprints(client,names):null;
  if(!fps){
   const rows=(await client.query(MASTER_SQL,[names])).rows;
   // A full read here stands as the copy of no list: the next load reads the fingerprints and keeps them.
   return rows;
  }
  const changed=names.filter(name=>parts.get(name)?.fp!==fps.get(name));
  const fresh=new Map(changed.map(name=>[name,[]]));
  if(changed.length)for(const row of (await client.query(MASTER_SQL,[changed])).rows)fresh.get(row.master_name)?.push(row);
  const rows=[];
  for(const name of names){
   if(changed.includes(name)){parts.set(name,{fp:fps.get(name),rows:fresh.get(name)});rows.push(...fresh.get(name));}
   else{reused++;rows.push(...parts.get(name).rows);}
  }
  return rows.sort(byId);
 }
 async function readMasters(client,names){
  let revision=null;
  try{revision=(await client.query(REVISION_SQL)).rows[0]?.revision??null;}catch{revision=null;}
  // Without a revision there is nothing to check a copy against, so read directly (older databases, tests).
  if(revision===null)return client.query(MASTER_SQL,[names]);
  const key=JSON.stringify([...names].sort()),stamp=String(revision);
  let entry=entries.get(key);
  if(entry?.revision===stamp)hits++;
  else{
   loads++;
   const rows=load(client,[...new Set(names)],Boolean(entry));
   entry={revision:stamp,rows};entries.set(key,entry);
   rows.catch(()=>{if(entries.get(key)===entry)entries.delete(key);});
  }
  // Callers may replace a row's record_data (aliases, LMV categories); each gets its own row objects.
  return {masterRevision:stamp,rows:(await entry.rows).map(row=>({...row}))};
 }
 readMasters.stats=()=>({hits,loads,cached:entries.size,reused});
 return readMasters;
}

export const readScanMasters=createMasterCache();

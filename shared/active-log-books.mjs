import {SITE_ALIASES} from './site-location.mjs';

const literal=value=>"'"+value.replaceAll("'","''")+"'";
const siteSql=value=>{
 const normalized=`trim(regexp_replace(regexp_replace(lower(${value}), '[^a-z0-9]+', ' ', 'g'), '\\moc\\M', 'ob', 'g'))`;
 return `(CASE ${normalized} ${[...SITE_ALIASES].map(([from,to])=>`WHEN ${literal(from)} THEN ${literal(to)}`).join(' ')} ELSE ${normalized} END)`;
};
const shiftCodes={1:'S1',2:'S2',3:'S3',I:'S1',II:'S2',III:'S3',A:'S1',B:'S2',C:'S3',S1:'S1',S2:'S2',S3:'S3',DAY:'D',NIGHT:'N',D:'D',N:'N'};
const shiftOf=field=>`CASE regexp_replace(regexp_replace(upper(trim(COALESCE(mis_log_books.data->>${literal(field)},''))), '^SHIFT\\s*|\\s*SHIFT$', '', 'g'), '[ ._-]', '', 'g') ${Object.entries(shiftCodes).map(([key,value])=>`WHEN ${literal(key)} THEN ${literal(value)}`).join(' ')} END`;
const shiftSql=`COALESCE(${['bookShiftCode','cardShift','batchShift','shiftName','manualShift','shiftPeriod'].map(shiftOf).join(',')},'')`;
// Active-operation visibility, not deletion: retained cards remain available to recovery.
// Exact ownership wins over a replacement with the same site/date/shift.
// fewCards: the same cards for a question that finds only a few (fewCardsReader below).
const policies=new WeakMap();
export async function activeLogBookFilter(pool,{fewCards=false}={}){
 const pick=kept=>fewCards?kept.few:kept.all;
 if(policies.has(pool))return pick(policies.get(pool));
 const tables=['mis_vlb_batches','mis_vlb_batch_entries','mis_vlb_batch_fleet','mis_elb_batch_entries','mis_dlb_batch_entries'];
 const available=(await pool.query('SELECT name,to_regclass(name)::text AS present,(SELECT array_agg(attname::text) FROM pg_attribute WHERE attrelid=to_regclass(name) AND attnum>0 AND NOT attisdropped) AS columns FROM unnest($1::text[]) AS name',[[...tables,'mis_log_books']])).rows;
 const has=name=>available.some(row=>row.name===name&&row.present);
 const clauses=["mis_log_books.deleted_at IS NULL","COALESCE(mis_log_books.data->>'permanentlyDeleted','false')<>'true'"];
 if(!has('mis_vlb_batches'))return clauses.join(' AND ');
 const few=[...clauses];
 const columns=name=>available.find(row=>row.name===name)?.columns;
 const batchColumns=columns('mis_vlb_batches');
 const inactive='('+['deleted_at','archived_at','purged_at'].map(field=>!batchColumns?`to_jsonb(b)->>'${field}' IS NOT NULL`:batchColumns.includes(field)?`b.${field} IS NOT NULL`:'FALSE').join(' OR ')+')';
 // Read the timestamp column directly. Serializing a whole card to JSON just
 // to read created_at also serialized its trip grids and retained attachments.
 const createdAt=(table,alias)=>{const names=columns(table);return !names?`(to_jsonb(${alias})->>'created_at')::timestamptz`:names.includes('created_at')?`${alias}.created_at::timestamptz`:'NULL::timestamptz';};
 const linked=tables.slice(1).filter(has);
 const links=linked.map(table=>`SELECT e.logbook_id FROM ${table} e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id IS NOT NULL`);
 // Uncorrelated ID sets let PostgreSQL hash the links once, rather than scan
 // the fleet table once per card (older schemas have no logbook_id index there).
 const ownBatchActive=`COALESCE(mis_log_books.data->>'batchId','') NOT IN (SELECT b.id::text FROM mis_vlb_batches b WHERE ${inactive})`;
 clauses.push(ownBatchActive);few.push(ownBatchActive);
 if(links.length)clauses.push(`mis_log_books.id NOT IN (${links.map(sql=>sql+' AND '+inactive).join(' UNION ALL ')})`);
 // The list above reads every batch entry ever saved, however few cards are asked for. For a few cards each link table
 // is asked about that card alone, through its logbook_id index: a scalar subquery, which PostgreSQL never turns back
 // into a list of the whole table.
 const linkOf=(table,condition='')=>`COALESCE((SELECT TRUE FROM ${table} e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=mis_log_books.id${condition} LIMIT 1),FALSE)`;
 for(const table of linked)few.push('NOT '+linkOf(table,' AND '+inactive));
 // EXISTS can use each link's logbook_id index when its ownership set is too
 // large for work_mem. IN (UNION of every link) can fall back to repeatedly
 // scanning a materialized history for every card.
 const linkedOwner=linked.map(table=>`EXISTS (SELECT 1 FROM ${table} e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id=mis_log_books.id)`);
 const ownerOf=links=>["COALESCE(mis_log_books.data->>'batchId','') IN (SELECT b.id::text FROM mis_vlb_batches b)",...links].join(' OR ');
 // Resolve legacy ownership at the time of the save. A replacement cannot
 // claim the original's cards; a restored original is active again. A card
 // imported before its first batch belongs to that first matching batch.
 const code='card_scope.shift';
 const sameShift=`(b.shift=${code} OR (mis_log_books.book_type IN ('lmv','dlb') AND (( ${code}='D' AND b.shift='S1') OR (${code}='N' AND b.shift='S3'))))`;
 const scope=`b.book_date=mis_log_books.book_date AND ${siteSql('b.site')}=card_scope.site AND ${sameShift}`;
 const cardAt='card_scope.saved_at',batchAt=createdAt('mis_vlb_batches','b');
 // Hash membership sets once; CASE guarantees legacy matching is skipped for
 // known owners and dates without inactive batches. Exact owners
 // and linked deleted cards have already been excluded above.
 if(['site','book_date','shift'].every(column=>available.find(row=>row.name==='mis_vlb_batches')?.columns?.includes(column))){
  const legacy=hasOwner=>`(CASE WHEN mis_log_books.book_date NOT IN (SELECT b.book_date FROM mis_vlb_batches b WHERE ${inactive} AND b.book_date IS NOT NULL) THEN TRUE WHEN (${hasOwner}) THEN TRUE ELSE COALESCE((SELECT NOT ${inactive} FROM mis_vlb_batches b CROSS JOIN LATERAL (SELECT ${shiftSql} AS shift,${siteSql("COALESCE(NULLIF(mis_log_books.data->>'location',''),mis_log_books.site)")} AS site,${createdAt('mis_log_books','mis_log_books')} AS saved_at) card_scope WHERE ${scope} ORDER BY CASE WHEN b.shift=${code} THEN 0 ELSE 1 END,CASE WHEN ${batchAt}<=${cardAt} THEN 0 ELSE 1 END,CASE WHEN ${batchAt}<=${cardAt} THEN ${batchAt} END DESC,${batchAt} ASC,b.id LIMIT 1),TRUE) END)`;
  clauses.push(legacy(ownerOf(linkedOwner)));few.push(legacy(ownerOf(linked.map(table=>linkOf(table)))));
 }
 const kept={all:clauses.join(' AND '),few:few.join(' AND ')};if(tables.every(has))policies.set(pool,kept);return pick(kept);
}

// Opt-in adapter for operational readers. Recovery/audit/backup readers keep
// their original connection. DDL and writes pass through unchanged.
const readers=new WeakMap(),wrapped=new WeakSet();
const reserved=new Set('WHERE JOIN LEFT RIGHT INNER OUTER FULL CROSS ON USING GROUP ORDER LIMIT OFFSET UNION INTERSECT EXCEPT FOR WINDOW HAVING RETURNING FETCH TABLESAMPLE NATURAL'.split(' '));
function sqlTokens(sql){
 const out=[];let i=0;
 while(i<sql.length){
  if(/\s/.test(sql[i])){i++;continue;}
  if(sql.startsWith('--',i)){const end=sql.indexOf('\n',i);i=end<0?sql.length:end+1;continue;}
  if(sql.startsWith('/*',i)){let depth=1;i+=2;while(i<sql.length&&depth){if(sql.startsWith('/*',i)){depth++;i+=2;}else if(sql.startsWith('*/',i)){depth--;i+=2;}else i++;}continue;}
  if(sql[i]==="'"){i++;while(i<sql.length){if(sql[i]==="'"){if(sql[i+1]==="'"){i+=2;continue;}i++;break;}if(sql[i]==='\\')i+=2;else i++;}continue;}
  const dollar=sql.slice(i).match(/^\$(?:[a-zA-Z_][\w]*)?\$/);
  if(dollar){const end=sql.indexOf(dollar[0],i+dollar[0].length);i=end<0?sql.length:end+dollar[0].length;continue;}
  if(sql[i]==='"'){const start=i++;let word='';while(i<sql.length){if(sql[i]==='"'){if(sql[i+1]==='"'){word+='"';i+=2;continue;}i++;break;}word+=sql[i++];}out.push({word,start,end:i,quoted:true});continue;}
  const match=sql.slice(i).match(/^[a-zA-Z_][\w$]*/);
  if(match){out.push({word:match[0],start:i,end:i+match[0].length});i+=match[0].length;continue;}
  out.push({word:sql[i],start:i,end:i+1});i++;
 }
 return out;
}
export function operationalBookSql(sql,predicate){
 const tokens=sqlTokens(sql),first=tokens[0]?.word.toUpperCase();
 if(!['SELECT','WITH'].includes(first))return sql;
 if(tokens.some((t,i)=>!t.quoted&&(['INSERT','DELETE','ALTER','CREATE','DROP','TRUNCATE'].includes(t.word.toUpperCase())||(t.word.toUpperCase()==='UPDATE'&&tokens[i-1]?.word.toUpperCase()!=='FOR'))))return sql;
 const edits=[];
 for(let i=0;i<tokens.length-1;i++){
  if(!['FROM','JOIN'].includes(tokens[i].word.toUpperCase())||tokens[i].quoted)continue;
  const table=tokens[i+1];if(table.word!=='mis_log_books')continue;
  if(tokens[i+2]?.word==='.')continue;
  const next=tokens[i+2],alias=next&&(next.word.toUpperCase()==='AS'||next.quoted||(/^[a-zA-Z_]\w*$/.test(next.word)&&!reserved.has(next.word.toUpperCase())));
  edits.push({start:table.start,end:table.end,text:`(SELECT mis_log_books.* FROM mis_log_books WHERE ${predicate})${alias?'':' AS mis_log_books'}`});
 }
 for(const edit of edits.reverse())sql=sql.slice(0,edit.start)+edit.text+sql.slice(edit.end);
 return sql;
}
export function activeBookReader(database){
 if(!database||wrapped.has(database))return database;
 if(readers.has(database))return readers.get(database);
 const query=async(...args)=>{
  const input=args[0],sql=typeof input==='string'?input:input?.text;
  if(typeof sql==='string'&&/\b(?:FROM|JOIN)\s+mis_log_books\b/i.test(sql)&&/^\s*(?:SELECT|WITH)\b/i.test(sql)){
   // Check the statement before asking for schema capabilities: writes and
   // migrations must not gain any extra query or change their transaction.
   if(operationalBookSql(sql,'TRUE')!==sql){
    const predicate=await activeLogBookFilter(database),text=operationalBookSql(sql,predicate);
    args[0]=typeof input==='string'?text:{...input,text,name:undefined};
   }
  }
  return database.query(...args);
 };
 const proxy=new Proxy(database,{get(target,key){
  if(key==='query')return(...args)=>{const callback=typeof args.at(-1)==='function'?args.pop():null;const result=query(...args);if(callback){result.then(value=>callback(null,value),error=>callback(error));return;}return result;};
  if(key==='connect'&&typeof target.connect==='function')return callback=>{const result=Promise.resolve(target.connect()).then(client=>activeBookReader(client));if(callback){result.then(client=>callback(null,client,client.release.bind(client)),error=>callback(error));return;}return result;};
  const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value;
 }});
 readers.set(database,proxy);wrapped.add(proxy);return proxy;
}
// The same active cards as activeBookReader, for a question that names one machine, person or card number and so finds
// only a few cards (17 Dec 2026: the check of a card auto-save asks several, and each read every batch entry). Never for
// a report, a list or a join of many cards: there the one-time list of activeBookReader is faster.
export function fewCardsReader(database){
 if(!database||wrapped.has(database))return database;
 return {query:async(sql,args)=>{
  if(operationalBookSql(sql,'TRUE')===sql)return database.query(sql,args);
  return database.query(operationalBookSql(sql,await activeLogBookFilter(database,{fewCards:true})),args);
 }};
}

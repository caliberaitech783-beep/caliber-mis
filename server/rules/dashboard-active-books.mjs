import {SITE_ALIASES} from '../../shared/site-location.mjs';

const literal=value=>"'"+value.replaceAll("'","''")+"'";
const siteSql=value=>{
 const normalized=`trim(regexp_replace(regexp_replace(lower(${value}), '[^a-z0-9]+', ' ', 'g'), '\\moc\\M', 'ob', 'g'))`;
 return `(CASE ${normalized} ${[...SITE_ALIASES].map(([from,to])=>`WHEN ${literal(from)} THEN ${literal(to)}`).join(' ')} ELSE ${normalized} END)`;
};
const shiftCodes={1:'S1',2:'S2',3:'S3',I:'S1',II:'S2',III:'S3',A:'S1',B:'S2',C:'S3',S1:'S1',S2:'S2',S3:'S3',DAY:'D',NIGHT:'N',D:'D',N:'N'};
const shiftOf=field=>`CASE regexp_replace(regexp_replace(upper(trim(COALESCE(mis_log_books.data->>${literal(field)},''))), '^SHIFT\\s*|\\s*SHIFT$', '', 'g'), '[ ._-]', '', 'g') ${Object.entries(shiftCodes).map(([key,value])=>`WHEN ${literal(key)} THEN ${literal(value)}`).join(' ')} END`;
const shiftSql=`COALESCE(${['bookShiftCode','cardShift','batchShift','shiftName'].map(shiftOf).join(',')},'')`;
// Dashboard visibility, not deletion: retained cards remain available to recovery.
// Exact ownership wins over a replacement with the same site/date/shift.
export async function dashboardActiveBooks(pool){
 const tables=['mis_vlb_batches','mis_vlb_batch_entries','mis_vlb_batch_fleet','mis_elb_batch_entries','mis_dlb_batch_entries'];
 const available=(await pool.query('SELECT name,to_regclass(name)::text AS present FROM unnest($1::text[]) AS name',[tables])).rows;
 const has=name=>available.some(row=>row.name===name&&row.present);
 const clauses=["COALESCE(mis_log_books.data->>'permanentlyDeleted','false')<>'true'"];
 if(!has('mis_vlb_batches'))return clauses.join(' AND ');
 const inactive=`(b.deleted_at IS NOT NULL OR b.archived_at IS NOT NULL OR to_jsonb(b)->>'purged_at' IS NOT NULL)`;
 const linked=tables.slice(1).filter(has);
 const links=linked.map(table=>`SELECT e.logbook_id FROM ${table} e JOIN mis_vlb_batches b ON b.id=e.batch_id WHERE e.logbook_id IS NOT NULL`);
 // Uncorrelated ID sets let PostgreSQL hash the links once, rather than scan
 // the fleet table once per card (older schemas have no logbook_id index there).
 clauses.push(`NOT EXISTS (SELECT 1 FROM mis_vlb_batches b WHERE b.id::text=mis_log_books.data->>'batchId' AND ${inactive})`);
 if(links.length)clauses.push(`mis_log_books.id NOT IN (${links.map(sql=>sql+' AND '+inactive).join(' UNION ')})`);
 const hasOwner=`EXISTS (SELECT 1 FROM mis_vlb_batches b WHERE b.id::text=mis_log_books.data->>'batchId')${links.length?' OR mis_log_books.id IN ('+links.join(' UNION ')+')':''}`;
 // Legacy LMV cards have no batch ID. A later replacement must not revive
 // cards saved before deletion of their site/date/shift batch.
 const scope=`b.book_date=mis_log_books.book_date AND ${siteSql('b.site')}=${siteSql("COALESCE(NULLIF(mis_log_books.data->>'location',''),mis_log_books.site)")} AND b.shift=(${shiftSql})`;
 clauses.push(`(mis_log_books.book_type<>'lmv' OR (${hasOwner}) OR (NOT EXISTS (SELECT 1 FROM mis_vlb_batches b WHERE ${scope} AND ${inactive} AND (to_jsonb(b)->>'created_at' IS NULL OR to_jsonb(mis_log_books)->>'created_at' IS NULL OR (to_jsonb(b)->>'created_at')::timestamptz<=(to_jsonb(mis_log_books)->>'created_at')::timestamptz) AND (to_jsonb(mis_log_books)->>'created_at' IS NULL OR (to_jsonb(mis_log_books)->>'created_at')::timestamptz<=COALESCE(b.deleted_at,(to_jsonb(b)->>'purged_at')::timestamptz,b.archived_at))) AND (NOT EXISTS (SELECT 1 FROM mis_vlb_batches b WHERE ${scope}) OR EXISTS (SELECT 1 FROM mis_vlb_batches b WHERE ${scope} AND NOT ${inactive}))))`);
 return clauses.join(' AND ');
}

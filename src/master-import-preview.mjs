// Import preview for the master pages: every row read from the file is checked against the master before
// anything is saved, so the user can filter it (New / Already in master / Problem), search it and tick
// exactly the rows to import.
export const IMPORT_FILTERS=[
  {value:'all',label:'All rows'},
  {value:'new',label:'New'},
  {value:'existing',label:'Already in master'},
  {value:'problem',label:'Problem'},
];
const keyText=value=>String(value??'').replace(/\s+/g,' ').trim().toUpperCase();

/** fields: the master's [key,label,type] list; the first field is the record's identity (it is the required one). */
export function previewImportRows(records=[],existing=[],fields=[]){
  const idKey=fields[0]?.[0];
  const known=new Set(existing.map(record=>keyText(record?.[idKey])).filter(Boolean));
  const seen=new Map();
  return records.map((record,index)=>{
    const id=keyText(record?.[idKey]);
    let status='new',reason='';
    if(!id){status='problem';reason=`${fields[0]?.[1]||'First column'} is empty`;}
    else if(seen.has(id)){status='problem';reason=`Repeats row ${seen.get(id)+1} of the file`;}
    else if(known.has(id)){status='existing';reason='Already in master';}
    if(id&&!seen.has(id))seen.set(id,index);
    return {row:index+1,record,status,reason};
  });
}
/** New rows are ticked at first; rows already in the master and problem rows are not. */
export const defaultImportSelection=preview=>new Set(preview.filter(item=>item.status==='new').map(item=>item.row));

export function filterImportPreview(preview=[],filter='all',query='',fields=[]){
  const words=String(query||'').toLowerCase().split(/\s+/).filter(Boolean);
  return preview.filter(item=>{
    if(filter!=='all'&&item.status!==filter)return false;
    if(!words.length)return true;
    const text=[item.reason,...fields.map(([key])=>item.record?.[key])].map(value=>String(value??'')).join(' ').toLowerCase();
    return words.every(word=>text.includes(word));
  });
}
export function importPreviewCounts(preview=[]){
  const counts={all:preview.length,new:0,existing:0,problem:0};
  for(const item of preview)counts[item.status]++;
  return counts;
}
/** Rows sent to the master: ticked rows only, never a problem row. */
export const selectedImportRecords=(preview=[],selected=new Set())=>preview.filter(item=>selected.has(item.row)&&item.status!=='problem').map(item=>item.record);

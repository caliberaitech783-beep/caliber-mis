// The same list twice in a step view goes over once (review of 3 Dec 2026). Loading's shownEntries is itemEntries when
// no strip is picked, Overlaps' listed is slotPairs when no box is picked, and a step list with no chip is the lines it
// lists: on "All sites → All dates → All categories → All machines" that doubled tens of megabytes. The second place
// says where the first is ({$same:'itemEntries'} or {$same:'shifts.rows'}); restoreView, on the screen, puts it back.
const sameAs=value=>value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.$same==='string'&&Object.keys(value).length===1?value.$same:null;

export function packView(view){
 if(!view||typeof view!=='object'||Array.isArray(view))return view;
 const seen=new Map(),out={};
 for(const [key,value] of Object.entries(view)){
  if(Array.isArray(value)&&seen.has(value)){out[key]={$same:seen.get(value)};continue;}
  out[key]=value;
  if(Array.isArray(value))seen.set(value,key);
  else if(value&&typeof value==='object'&&Array.isArray(value.rows)&&!seen.has(value.rows))seen.set(value.rows,key+'.rows');
 }
 return out;
}

export function restoreView(view){
 if(!view||typeof view!=='object'||Array.isArray(view))return view;
 const out={...view};
 for(const [key,value] of Object.entries(view)){
  const path=sameAs(value);
  if(!path)continue;
  const [head,tail]=path.split('.');
  out[key]=tail?out[head]?.[tail]:out[head];
 }
 return out;
}

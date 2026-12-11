// Site Sheet vs Trip Card: the summary of a check with a Sr. No., a list behind every figure, and the corrections made
// from those lists (owner, 6 Dec 2026).
//   "can u give me drill down option in this", then "give the option to correct names of either the sheet or the
//    software and give the option sheet correct or pulse-2 correct and then give 1 select or multiple correct and like
//    wise for each point ... also give sr no", then of "No EMP. ID · Give the ID": "give with mohit chadda otp".
// A correction is kept with the saved check (fixes: {key: entry}); nothing is written into the stored sheet, into
// Employee Master or into attendance. When a saved check is opened, the stored sheet is read through its fixes
// (applySheetFixes) and compared as usual, so a corrected line leaves the lists by itself:
//   name|ROW<n>   "Pulse-II correct": the name of that row is read as Pulse-II writes it. {name, old}
//   hr|ROW<n>     "Sheet correct": the name in Pulse-II is wrong. Employee Master is changed only in HR Pulse (owner,
//                 23 Nov 2026), so the line is marked for HR and counted apart ("waiting in HR Pulse", not left); once
//                 HR Pulse is corrected the minute copy brings the name and the line drops off. {want, now}
//   id|ROW<n>     "Give the ID" for a line with no EMP. ID, only with the OTP of Mohit Chadda: the line is
//                 then compared day by day as that person. {id, name}
//   add|<number>  "Pulse-II correct" for a person with duties here who is not in the sheet: a line is read for the
//                 person with P on the duty dates. {id, name, designation, dates}
// "Sheet correct" for a person who is not in the sheet changes attendance, so it is the Make Absent of
// shared/site-sheet-otp-change.mjs with the same OTP; it is not a fix of the sheet.
// Server: server/routes/site-sheet-checks.mjs (fixes, fixes/back, give-id). Screen: src/site-sheet-summary.jsx.
import {employeeNumber} from './hr-employee-master.mjs';
import {formatDisplayDateTime} from './date-time-format.mjs';
import {CORRECTION_KINDS,dmy,markKind} from './attendance-sheet-check.mjs';

export const FIX_KINDS=['name','hr','id','add'];
export const FIX_BATCH_MAX=200,FIXES_MAX=5000,GIVE_ID_REASON_MIN=10;
// Owner, 6 Dec 2026, of Give the ID: "give with mohit chadda otp". The same day he ruled the Undo and the Delete OTP of this
// screen to Mohit Chadda alone, so this one goes to him alone too.
export const GIVE_ID_OTP_LOGINS=Object.freeze(['mohitchadda']);
export const GIVE_ID_OTP_NAME='Mohit Chadda';
export const FIX_KEY=/^(?:(?:name|hr|id)\|ROW\d{1,7}|add\|\d{1,12})$/;
// The row of a line read for a person who is not in the sheet: far past any row of a real sheet, the same every time.
export const ADDED_ROW=1000000;
export const fixKey=(kind,at)=>kind==='add'?'add|'+String(at).replace(/\D+/g,''):kind+'|ROW'+Number(at);
export const NAME_KINDS=['name-other','name-fuller','name-spelling'];
const text=value=>String(value??'').trim();
const many=(n,one,more=one+'s')=>n+' '+(n===1?one:more);

// The stored sheet as its fixes read it. The stored sheet itself is never changed.
export function applySheetFixes(sheet,fixes){
 const list=Object.entries(fixes||{}).filter(([key,fix])=>FIX_KEY.test(key)&&fix);
 if(!sheet||!list.length)return sheet;
 const people=sheet.people.map(person=>({...person})),byRow=new Map(people.map(person=>[Number(person.row),person]));
 const taken=new Set(people.map(person=>person.number).filter(Boolean));
 let noId=[...(sheet.noId||[])];
 for(const [key,fix] of list){
  const [kind,at]=key.split('|'),row=Number(at.replace('ROW',''));
  if(kind==='name'){const person=byRow.get(row);if(person&&text(fix.name)){person.sheetName=person.name;person.name=text(fix.name);}}
  if(kind==='id'){
   const line=noId.find(held=>Number(held.row)===row),number=employeeNumber(fix.id);
   if(!line||!number||taken.has(number)||!Array.isArray(line.marks)||line.marks.length!==sheet.dates.length)continue;
   people.push({row:line.row,sr:'',id:text(fix.id),number,name:line.name,designation:text(line.designation),marks:line.marks,givenId:true});
   taken.add(number);noId=noId.filter(held=>held!==line);
  }
  if(kind==='add'){
   const number=employeeNumber(fix.id)||at,dates=new Set(Array.isArray(fix.dates)?fix.dates:[]);
   if(taken.has(number))continue;
   people.push({row:ADDED_ROW+Number(at),sr:'',id:text(fix.id),number,name:text(fix.name),designation:text(fix.designation),marks:sheet.dates.map(date=>dates.has(date)?'P':'-'),added:true});
   taken.add(number);
  }
 }
 people.sort((a,b)=>a.row-b.row);
 return {...sheet,people,noId};
}
// Does a fix need Pulse-II read again? A given ID and an added person are people the first read did not ask for.
export const fixNeedsRead=key=>/^(?:id|add)\|/.test(String(key));

// The name lines marked "Sheet correct" whose name still differs: they wait for HR Pulse.
export const hrWaitingKeys=(result,fixes)=>new Set((result?.corrections||[]).filter(fix=>NAME_KINDS.includes(fix.kind)&&Number(fix.row)>0&&fixes?.[fixKey('hr',fix.row)]).map(fix=>fixKey('hr',fix.row)));

// What a fix says, for the lists, the audit line and the Excel.
export function fixWords(key,fix){
 const kind=String(key).split('|')[0],by=fix?.by?' · '+fix.by:'';
 if(kind==='name')return 'Pulse-II correct: sheet name "'+text(fix.old)+'" read as "'+text(fix.name)+'"'+by;
 if(kind==='hr')return 'Sheet correct: HR Pulse to change "'+text(fix.now)+'" to "'+text(fix.want)+'"'+by;
 if(kind==='id')return 'EMP. ID given with OTP: '+text(fix.id)+(fix.pulseName?' '+text(fix.pulseName):'')+by;
 if(kind==='add')return 'Pulse-II correct: '+text(fix.id)+' '+text(fix.name)+' read as in the sheet, P on '+many((fix.dates||[]).length,'duty date')+by;
 return '';
}
export const fixRowLabel=key=>{const at=String(key).split('|')[1]||'';return /^ROW/.test(at)?'Row '+at.slice(3):'No. '+at;};

// Give the ID, Fetch (owner, 6 Dec 2026: "fetch option not given", "no detail of driver given from the sheet or from
// pulse-2"): what the sheet says of a line with no EMP. ID, and what Employee Master says of the ID typed.
//   sheet: the stored sheet; line: its noId line. Marks are counted over every date of the sheet.
export function noIdLineFacts(sheet,line){
 const marks=Array.isArray(line?.marks)?line.marks:null,dates=sheet?.dates||[],on=kind=>marks?dates.filter((_,index)=>markKind(marks[index])===kind):[];
 const present=on('present'),absent=on('absent');
 return {row:Number(line?.row)||0,name:text(line?.name),designation:text(line?.designation),marks:Boolean(marks),dates:dates.length,present:present.length,absent:absent.length,
  other:marks?dates.length-present.length-absent.length:0,firstP:present[0]||'',lastP:present.at(-1)||''};
}
export const noIdLineWords=facts=>[facts.name,facts.designation,facts.marks?'P '+many(facts.present,'day')+', A '+many(facts.absent,'day')+' of '+many(facts.dates,'date'):''].filter(Boolean).join(' · ');
// person: one line of sheetPeopleAnswer ({found,name,designation,siteLabel,atSite,working,left}).
export const personStatus=person=>!person?.found?'Not in Employee Master':person.left?'HR marks LEFT':!person.working?"Not on HR's list":person.atSite?'Working at this site':'Held at another site';
export const personWords=person=>[text(person?.name),text(person?.designation),text(person?.siteLabel)||'No site',personStatus(person)].filter(Boolean).join(' · ');

// The OTP message of "Give the ID".
// sheetLine / pulseLine (6 Dec 2026): what the sheet says of the line and what Employee Master says of the person, so
// the Director sees whose ID is given to which line.
export const giveIdOtpText=({site,book,period,checkId,row,sheetName,id,pulseName='',sheetLine='',pulseLine='',requestedBy,reason,otp,minutes})=>[
 'Pulse-II Site Sheet vs Trip Card','Give the EMP. ID to a line of the sheet that has none',
 [site,book,period,'saved check no. '+checkId].filter(Boolean).join(' · '),
 'Row '+row+' of the sheet'+(sheetName?': '+sheetName:''),...(sheetLine?['In the sheet: '+sheetLine]:[]),'EMP. ID to give: '+id+(pulseName?' ('+pulseName+' in Pulse-II)':''),...(pulseLine?['In Pulse-II: '+pulseLine]:[]),
 'The line is then compared day by day with the trip cards of this person. Nothing changes in Pulse-II attendance.',
 'Asked by: '+requestedBy,'Why: '+reason,'','OTP: '+otp,`Valid ${minutes} minutes, single use. Give it only if this ID belongs to this line.`].join('\n');

// ---- The summary -------------------------------------------------------------------------------------------------
// The lines of the count table, each with its Sr. No. and the key of the list it opens. A kind is a line only when the
// check found it, so the Sr. No. counts the lines shown.
export function summaryLines(result,{name='',isAll=true,otherBook=0}={}){
 if(!result)return [];
 const notJudged=result.totals.people-result.totals.judged;
 const lines=[
  {key:'people',label:'Employees in the '+name+' sheet',count:result.totals.people},
  {key:'judged',label:'Compared day by day with '+name+' trip cards (drivers and operators, or anyone with a duty on '+name+' in Pulse-II)',count:result.totals.judged},
  ...(notJudged>0?[{key:'notJudged',label:'Not compared day by day (the reason is on each line)',count:notJudged}]:[]),
  {key:'dates',label:'Dates compared (locked in Pulse-II)',count:result.dates.judged.length},
  {key:'pending',label:'Dates not locked in Pulse-II yet',count:result.dates.pending.length},
  ...Object.entries(CORRECTION_KINDS).filter(([kind])=>result.counts[kind]>0).map(([kind,label])=>({key:'kind:'+kind,kind,label,count:result.counts[kind]})),
  ...(isAll?[]:[{key:'otherBook',label:'Marked P in this sheet, belongs to another log book: its trip cards are there, or by designation (people, listed apart, not a correction)',count:otherBook}]),
 ];
 return lines.map((line,index)=>({...line,sr:index+1}));
}
// What the list of a line offers: 'names' (Sheet correct / Pulse-II correct), 'id' (Give the ID with the OTP),
// 'absent' (a person not in the sheet: Pulse-II correct, or Sheet correct = Make Absent with the OTP), '' (a list only).
export const summaryAction=key=>NAME_KINDS.includes(String(key).slice(5))?'names':key==='kind:no-id'?'id':key==='kind:not-in-sheet'?'absent':'';

const present=mark=>markKind(mark)==='present';
// The list behind one line. view: siteSheetView(). Every list has exactly as many rows as the figure pressed.
//   opens: 'person' (a row opens that person day by day), 'date' (the people of that date), 'duties' (the duties of a
//   person who is not in the sheet), '' (the last step).
export function summaryList(key,view){
 const result=view?.result;
 if(!result)return null;
 const col=(k,label)=>({key:k,label}),lines=view.allLines||[],judged=new Set(result.dates.judged);
 if(key==='people'||key==='judged'||key==='notJudged'){
  const mismatches=new Map();for(const line of lines)mismatches.set(line.row,(mismatches.get(line.row)||0)+1);
  const keep=key==='people'?()=>true:key==='judged'?row=>row.judge:row=>!row.judge;
  return {opens:'person',columns:[col('rowLabel','Row in sheet'),col('id','EMP. ID'),col('name','Name in sheet'),col('pulseName','Name in Pulse-II'),col('designation','Designation'),col('sheetP','P days in the sheet'),
    col('pulseP','Days with a trip card'),col('mismatches','Mismatches'),col('corrections','Corrections'),col('remark','Remark')],
   rows:result.rows.filter(keep).map(row=>({key:'row-'+row.row,row:row.row,rowLabel:row.added?'Not in sheet (read as P)':String(row.row),id:row.id,name:row.name,pulseName:row.pulse?.name||'',designation:row.designation||row.pulse?.designation||'',
    sheetP:row.cells.filter(cell=>judged.has(cell.date)&&present(cell.mark)).length,pulseP:row.judge?row.pulseP:'',mismatches:mismatches.get(row.row)||0,corrections:row.corrections,remark:row.remark||''}))};
 }
 if(key==='dates'){
  const of=(date,kind)=>lines.filter(line=>line.date===date&&line.kind===kind).length;
  // "Sheet VTC, no VTC Training entry" (V in a site sheet is VTC; owner, 6 Dec 2026) is a column only when the check
  // found such a line, as on the steps: a sheet with no V lists its dates as before. It counts in Mismatches.
  const vtc=lines.some(line=>line.kind==='vtc');
  return {opens:'date',columns:[col('dateLabel','Date'),col('sheetP','Sheet P (people compared)'),col('withCard','With a trip card here'),col('card','Trip card, sheet not P'),col('noCard','Sheet P, no trip card'),col('away','Sheet P, card at another site'),col('uncounted','Sheet P, card not counted'),...(vtc?[col('vtc','Sheet VTC, no VTC entry')]:[]),col('total','Mismatches')],
   rows:result.dates.judged.map(date=>{
    const cells=result.rows.filter(row=>row.judge).map(row=>row.cells.find(cell=>cell.date===date)).filter(Boolean);
    const counts={card:of(date,'card'),noCard:of(date,'noCard'),away:of(date,'away'),uncounted:of(date,'uncounted'),...(vtc?{vtc:of(date,'vtc')}:{})};
    return {key:'date-'+date,date,dateLabel:dmy(date),sheetP:cells.filter(cell=>present(cell.mark)).length,withCard:cells.filter(cell=>cell.duties?.length).length,...counts,total:counts.card+counts.noCard+counts.away+counts.uncounted+(counts.vtc||0)};
   })};
 }
 if(key==='pending')return {opens:'',columns:[col('dateLabel','Date'),col('sheetP','P marks of the sheet waiting'),col('note','Why not compared')],
  rows:result.dates.pending.map(date=>({key:'pending-'+date,date,dateLabel:dmy(date),sheetP:result.rows.filter(row=>present(row.cells.find(cell=>cell.date===date)?.mark)).length,
   note:'Every batch of this date is not closed and locked yet. It is compared once the date is locked on Attendance approval.'}))};
 if(String(key).startsWith('kind:')){
  const kind=key.slice(5),numberOf=new Map((result.notInSheet||[]).map(person=>[person.id,person.number]));
  const rows=result.corrections.filter(fix=>fix.kind===kind).map((fix,index)=>({...fix,key:kind+'-'+(fix.row||fix.id||'x')+'-'+(fix.date||'')+'-'+index,rowLabel:fix.row?String(fix.row):'',dateLabel:/^\d{4}-\d{2}-\d{2}$/.test(String(fix.date))?dmy(fix.date):fix.date,number:numberOf.get(fix.id)||''}));
  if(kind==='not-in-sheet')return {opens:'duties',rows,columns:[col('id','EMP. ID'),col('pulseName','Name in Pulse-II'),col('designation','Designation'),col('pulseSays','Pulse-II says'),col('dateLabel','Dates'),col('books','Trip cards / log books')]};
  if(kind==='no-id')return {opens:'',rows,columns:[col('rowLabel','Row in sheet'),col('name','Name in sheet'),col('designation','Designation in sheet'),col('sheetP','P days in sheet'),col('sheetA','A days in sheet'),col('correction','Correction required')]};
  if(NAME_KINDS.includes(kind))return {opens:'person',rows,columns:[col('rowLabel','Row in sheet'),col('id','EMP. ID'),col('name','Name in sheet'),col('pulseName','Name in Pulse-II'),col('designation','Designation')]};
  return {opens:rows.some(row=>row.row)?'person':'',rows,columns:[col('rowLabel','Row in sheet'),col('id','EMP. ID'),col('name','Name in sheet'),col('pulseName','Name in Pulse-II'),col('dateLabel','Date'),col('sheetSays','Sheet says'),col('pulseSays','Pulse-II says'),col('correction','Correction required')]};
 }
 return null;
}
// The duties here of a person who is not in the sheet, as lines the Director OTP change takes (blue: trip card, sheet not P).
export const dutyLinesOf=(view,number)=>(view?.cards||[]).filter(card=>String(card.number)===String(number)).map(card=>({row:'',id:card.employeeId,name:'',pulseName:card.name,designation:'',kind:'card',date:card.date,shift:card.shift,
 sheetSays:'Not in the sheet',pulseSays:'Duty in '+(card.shiftLabel||card.shift),books:card.books,equipment:card.doors,site:view.result.site,logBooks:card.logBooks,batches:card.batches}));
// People of the site whose name is close to the name of a line with no EMP. ID, and who are not in the sheet already.
export function idCandidates(view,sheetName,sitePeople=[]){
 const taken=new Set((view?.result?.rows||[]).map(row=>row.number).filter(Boolean));
 const words=name=>text(name).toUpperCase().replace(/[^A-Z]+/g,' ').trim().split(' ').filter(word=>word.length>1);
 const want=words(sheetName);
 return (sitePeople||[]).filter(person=>!taken.has(String(person.number))).map(person=>({number:String(person.number),name:text(person.name),designation:text(person.designation),shared:words(person.name).filter(word=>want.includes(word)).length}))
  .filter(person=>person.shared>0).sort((a,b)=>b.shared-a.shared||a.name.localeCompare(b.name)).slice(0,12);
}
// One more sheet of the Excel when a correction was made: what the sheet is read as, and what waits for HR Pulse.
export function fixesSheet(result,fixes){
 const list=Object.entries(fixes||{}).filter(([key,fix])=>FIX_KEY.test(key)&&fix);
 if(!list.length)return null;
 const title=result.site+' · Corrections made on screen (the sheet as it is read, and names for HR Pulse)';
 return {name:'Sheet corrections',title,plainSerial:true,
  headerRows:[title,'"Pulse-II correct": the sheet is read with the corrected name or line; the site\'s own file is not changed. "Sheet correct": the name is to be corrected in HR Pulse Employee Master; it then reaches Pulse-II by itself.'],
  columns:['Line','What','Correction','By','When'].map(label=>({label})),
  rows:list.map(([key,fix])=>[fixRowLabel(key),({name:'Name: Pulse-II correct',hr:'Name: Sheet correct (for HR Pulse)',id:'EMP. ID given (OTP)',add:'Not in sheet: Pulse-II correct'})[key.split('|')[0]],fixWords(key,{...fix,by:''}),text(fix.by),formatDisplayDateTime(fix.at,'')])};
}

// Site Sheet vs Trip Card: the result of a change made with the Director OTP, as ONE PDF with the English pages first and
// the Hindi pages after them (owner, 6 Dec 2026).
//   "also once it is done, plz give me pdf in english and hindi and also send to all the 19 telegram people"
// Asked, he chose: the result after every change (not a one-time note), in one PDF, English then Hindi. It goes to every
// login that has connected the MIS Telegram bot (19 on that day), whatever its site: he was told that every site's
// people then see every other site's changes, and chose it.
// No rupee figure is in it. Salary is personal, and this PDF goes to people who may not see it.
// The words are here so they can be checked without drawing a PDF; server/services/pay-list-pdf.mjs draws them
// (buildSheetChangeResultPdf), server/routes/hr-attendance-change.mjs sends them (sheetVerify).
import {formatDisplayDateTime} from './date-time-format.mjs';
import {sanctionedByOf,sanctionStamp} from './sanction-results.mjs';
import {SHEET_CHANGE_SOURCE,SHEET_TONE_HEX,sheetChangeTone,sheetOpLines} from './site-sheet-otp-change.mjs';
import {decisionLabel} from './roster-sheet-decision.mjs';

const text=value=>String(value??'').trim();
const dmy=date=>{const d=text(date).slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?`${d.slice(8,10)}-${d.slice(5,7)}-${d.slice(0,4)}`:d;};
const when=value=>formatDisplayDateTime(value)+' IST';
const slug=value=>text(value).replace(/[^A-Za-z0-9]+/g,'-').replace(/^-|-$/g,'');
const SHIFT={S1:'A',S2:'B',S3:'C',D:'Day',N:'Night'};
const WAS={present:'A → P',absent:'P → A'};

// row: the used request of mis_site_sheet_otp_changes. Its ops are what the OTP did: [{mark:'present'|'absent'|'card',
// where:'here'|'away',kind,undo?,site,date,shift,person,employeeId,name}]. A purple line is one line of the result: its
// other change (the duty at the other site, not counted, or counted again when taken back) names the other site on that
// line (sheetOpLines).
export function sheetResultRecord(row){
 // A decision for the Final Attendance Roster (15 Dec 2026) is a line 'decide'; taken back, a line 'card' that was 'decide'.
 const lines=sheetOpLines(row?.ops).map(({op,other,alone})=>({date:text(op.date),shift:text(op.shift),employeeId:text(op.employeeId),name:text(op.name),
  mark:op.mark==='undo-decision'?'card':op.mark,kind:op.kind||'',undo:op.mark==='undo-decision'?'decide':op.undo||'',decision:op.decision||'',where:op.where||'here',
  awaySite:text(alone?op.site:other?.site),otherSite:alone})).sort((a,b)=>a.date.localeCompare(b.date)||a.employeeId.localeCompare(b.employeeId,undefined,{numeric:true}));
 const count=mark=>lines.filter(l=>l.mark===mark).length;
 return {kind:'site-sheet-change',requestId:row.id,site:text(row.site),reason:text(row.reason),lines,counts:{present:count('present'),absent:count('absent'),...(count('decide')?{decided:count('decide')}:{}),back:count('card')},
  askedBy:row.requested_name||row.requested_by,askedLogin:row.requested_by,askedAt:row.requested_at,sentTo:[...(row.sent_to||[])],enteredBy:text(row.used_by),
  sanctionedAt:row.used_at,sanctionedBy:sanctionedByOf(row.sent_to)};
}

const WORDS={
 en:{
  title:`Pulse-II · ${SHEET_CHANGE_SOURCE} · attendance changed`,
  present:n=>`${n} made Present`,absent:n=>`${n} made Absent`,decided:n=>`${n} decided for the Final Attendance Roster`,back:n=>`${n} taken back`,
  by:'Sanctioned by',byValue:name=>`The OTP of ${name}`,on:'Sanctioned on',sent:'OTP sent to',entered:'OTP entered by',asked:'Asked by',askedValue:(name,at)=>`${name} on ${at}`,
  change:'Change',changeValue:c=>[c.present?`${c.present} line${c.present===1?'':'s'} made Present (A → P)`:'',c.absent?`${c.absent} line${c.absent===1?'':'s'} made Absent (P → A)`:'',c.decided?`${c.decided} line${c.decided===1?'':'s'} decided for the Final Attendance Roster`:'',c.back?`${c.back} change${c.back===1?'':'s'} taken back`:''].filter(Boolean).join(', '),
  reference:'Reference',reason:'Reason',
  notes:{
   present:'Made Present (A → P): a Present entry is made in Pulse-II. No trip card is made; no trips and no OT are added.',
   absent:'Made Absent (P → A): the trip card stays with its trips and hours; only its attendance is not counted.',
   away:'Trip card at another site (purple): the person is made present at this site and that duty is not counted at the other site, so the person is present once on that date.',
   back:'Taken back: attendance is again what the trip cards say.',
   salary:'A roster already locked for salary and a salary already saved keep their figures until they are locked and saved again.',
   colours:'Colours: orange / black, red / black and purple / black = made Present. Blue / green = made Absent. One colour = the change was taken back.',
  },
  notesDecided:'Decided for the Final Attendance Roster only: the trip cards, the register and the reports stay as they were. P + OT is double duty: one day and one OT day. Remove OT keeps the day present without its OT. Teal is a line where only the double duty differed.',
  decide:{P:'A → P',POT:'→ P + OT',A:'→ A',NOOT:'P + OT → P'},madeAway:'Made A here (present at the sheet\'s site)',
  table:'Lines changed',columns:['Sr','Date','Shift','Employee ID','Name','Colour','Change'],continued:'continued',
  awayTable:'Made Present here: the duty at the other site is not counted',awayColumns:['Sr','Date','Employee ID','Name','Other site'],
  backAwayTable:'Taken back: the duty at the other site is counted again',
  was:way=>`Back: was ${way}`,otherSite:'Not counted (present at the sheet\'s site)',
  tone:{orange:'Orange',pink:'Red',purple:'Purple',blue:'Blue',cyan:'Teal',black:'black',green:'green'},
 },
 hi:{
  decided:n=>`${n} फ़ाइनल अटेंडेंस रोस्टर के लिए तय`,
  notesDecided:'सिर्फ़ फ़ाइनल अटेंडेंस रोस्टर के लिए तय किया गया: ट्रिप कार्ड, रजिस्टर और रिपोर्ट जैसे थे वैसे ही हैं। P + OT डबल ड्यूटी है: एक दिन और एक OT दिन। OT हटाने पर दिन प्रेज़ेंट रहता है, उसका OT नहीं। फ़िरोज़ी वह लाइन है जिसमें सिर्फ़ डबल ड्यूटी का फ़र्क था।',
  decide:{P:'A → P',POT:'→ P + OT',A:'→ A',NOOT:'P + OT → P'},madeAway:'यहाँ A किया गया (शीट की साइट पर प्रेज़ेंट)',
  title:'Pulse-II · साइट शीट बनाम ट्रिप कार्ड · हाज़िरी बदली गई',
  present:n=>n===1?'1 प्रेज़ेंट किया गया':`${n} प्रेज़ेंट किए गए`,absent:n=>n===1?'1 एब्सेंट किया गया':`${n} एब्सेंट किए गए`,back:n=>n===1?'1 वापस लिया गया':`${n} वापस लिए गए`,
  by:'मंज़ूरी',byValue:name=>`${name} के OTP से`,on:'मंज़ूरी का समय',sent:'OTP भेजा गया',entered:'OTP दर्ज किया',asked:'किसने माँगा',askedValue:(name,at)=>`${name} · ${at}`,
  change:'बदलाव',changeValue:c=>[c.present?`${c.present} लाइन प्रेज़ेंट (A → P)`:'',c.absent?`${c.absent} लाइन एब्सेंट (P → A)`:'',c.back?(c.back===1?'1 बदलाव वापस लिया गया':`${c.back} बदलाव वापस लिए गए`):''].filter(Boolean).join(', '),
  reference:'संदर्भ',reason:'कारण',
  notes:{
   present:'प्रेज़ेंट किया गया (A → P): Pulse-II में प्रेज़ेंट एंट्री बनती है। कोई ट्रिप कार्ड नहीं बनता; ट्रिप और OT नहीं जुड़ते।',
   absent:'एब्सेंट किया गया (P → A): ट्रिप कार्ड अपनी ट्रिप और घंटों के साथ वैसा ही रहता है; सिर्फ़ उसकी हाज़िरी नहीं गिनी जाती।',
   away:'ट्रिप कार्ड दूसरी साइट पर (बैंगनी): व्यक्ति को इस साइट पर प्रेज़ेंट किया गया है और दूसरी साइट की वह ड्यूटी नहीं गिनी जाती, इसलिए उस तारीख को हाज़िरी एक ही बार गिनी जाती है।',
   back:'वापस लिया गया: हाज़िरी फिर वैसी है जैसी ट्रिप कार्ड बताते हैं।',
   salary:'जिस महीने का रोस्टर सैलरी के लिए लॉक हो चुका है या जिसकी सैलरी सेव हो चुकी है, उसके आँकड़े दोबारा लॉक और सेव करने तक नहीं बदलते।',
   colours:'रंग: नारंगी / काला, लाल / काला और बैंगनी / काला = प्रेज़ेंट किया गया। नीला / हरा = एब्सेंट किया गया। एक रंग = बदलाव वापस लिया गया।',
  },
  table:'बदली गई लाइनें',columns:['क्र.','तारीख','शिफ्ट','कर्मचारी ID','नाम','रंग','बदलाव'],continued:'जारी',
  awayTable:'यहाँ प्रेज़ेंट किया गया: दूसरी साइट की ड्यूटी नहीं गिनी जाती',awayColumns:['क्र.','तारीख','कर्मचारी ID','नाम','दूसरी साइट'],
  backAwayTable:'वापस लिया गया: दूसरी साइट की ड्यूटी फिर गिनी जाती है',
  was:way=>`वापस: पहले ${way}`,otherSite:'नहीं गिनी गई (शीट की साइट पर प्रेज़ेंट)',
  tone:{orange:'नारंगी',pink:'लाल',purple:'बैंगनी',blue:'नीला',cyan:'फ़िरोज़ी',black:'काला',green:'हरा'},
 },
};
export const SHEET_RESULT_LANGUAGES=Object.freeze(['en','hi']);

// One language of the result, as buildSanctionPdf draws it: {title,subtitle,facts,notes,tables,continued}. A cell of the Colour
// column is {chip:[left,right],text}: two squares in the two colours (one colour twice for a change taken back).
export function sheetResultPart(record,language){
 const w=WORDS[language]||WORDS.en,c=record.counts,lines=record.lines;
 const parts=[c.present?w.present(c.present):'',c.absent?w.absent(c.absent):'',c.decided?w.decided(c.decided):'',c.back?w.back(c.back):''].filter(Boolean);
 const colour=line=>{const tone=sheetChangeTone(line);return {chip:[SHEET_TONE_HEX[tone.from],SHEET_TONE_HEX[tone.to]],text:tone.back?w.tone[tone.from]:`${w.tone[tone.from]} / ${w.tone[tone.to]}`};};
 const decideWord=line=>line.where==='away'?w.madeAway:w.decide[line.decision]||decisionLabel(line.decision);
 const changed=line=>line.mark==='card'?w.was(line.undo==='decide'?decideWord(line):WAS[line.undo]||WAS.present):line.mark==='decide'?decideWord(line):line.otherSite?w.otherSite:WAS[line.mark]||text(line.mark);
 const away=lines.filter(l=>(l.mark==='present'||l.mark==='decide')&&l.awaySite),backAway=lines.filter(l=>l.mark==='card'&&l.awaySite);
 const awayColumns=[{label:w.awayColumns[0],width:26},{label:w.awayColumns[1],width:58},{label:w.awayColumns[2],width:70},{label:w.awayColumns[3]},{label:w.awayColumns[4],width:170}];
 const awayRows=list=>list.map((line,i)=>[i+1,dmy(line.date),line.employeeId,line.name,line.awaySite]);
 const has=test=>lines.some(test);
 return {
  title:w.title,subtitle:`${record.site} · ${parts.join(' · ')}`,continued:w.continued,
  facts:[[w.by,w.byValue(record.sanctionedBy)],[w.on,when(record.sanctionedAt)],[w.sent,(record.sentTo||[]).join(', ')||'—'],[w.entered,record.enteredBy||'—'],
   [w.asked,w.askedValue(`${record.askedBy}${record.askedLogin&&record.askedLogin!==record.askedBy?` (${record.askedLogin})`:''}`,record.askedAt?when(record.askedAt):'—')],
   [w.change,w.changeValue(c)],[w.reference,String(record.requestId||'—')]],
  notes:[...(record.reason?[`${w.reason}: ${record.reason}`]:[]),
   ...(has(l=>l.mark==='present'&&!l.awaySite)?[w.notes.present]:[]),...(has(l=>l.mark==='absent')?[w.notes.absent]:[]),...(away.length?[w.notes.away]:[]),
   ...(c.decided?[w.notesDecided]:[]),...(c.back?[w.notes.back]:[]),w.notes.salary,w.notes.colours],
  tables:[
   {title:w.table,columns:[{label:w.columns[0],width:26},{label:w.columns[1],width:58},{label:w.columns[2],width:36},{label:w.columns[3],width:70},{label:w.columns[4]},{label:w.columns[5],width:98},{label:w.columns[6],width:92}],
    rows:lines.map((line,i)=>[i+1,dmy(line.date),SHIFT[line.shift]||line.shift,line.employeeId,line.name,colour(line),changed(line)])},
   ...(away.length?[{title:w.awayTable,columns:awayColumns,rows:awayRows(away)}]:[]),
   ...(backAway.length?[{title:w.backAwayTable,columns:awayColumns,rows:awayRows(backAway)}]:[]),
  ],
 };
}
export const sheetResultParts=record=>Object.fromEntries(SHEET_RESULT_LANGUAGES.map(language=>[language,sheetResultPart(record,language)]));
export const sheetResultFooter=record=>`${SHEET_CHANGE_SOURCE} · ${record.site}`;
export const sheetResultFileName=record=>`Site-Sheet-Change-${slug(record.site)}-${sanctionStamp(record.sanctionedAt)}.pdf`;
// The Telegram caption of the result PDF, English then Hindi (Telegram shows at most 1024 letters).
export function sheetResultCaption(record){
 const c=record.counts,en=WORDS.en,hi=WORDS.hi,counts=w=>[c.present?w.present(c.present):'',c.absent?w.absent(c.absent):'',c.decided?w.decided(c.decided):'',c.back?w.back(c.back):''].filter(Boolean).join(' · ');
 const reason=record.reason.length>160?record.reason.slice(0,157).trimEnd()+'…':record.reason;
 return [`Pulse-II ${SHEET_CHANGE_SOURCE} · ${record.site}`,counts(en),`Sanctioned by the OTP of ${record.sanctionedBy} on ${formatDisplayDateTime(record.sanctionedAt)}`,`Asked by ${record.askedBy}`,
  ...(reason?[`Reason: ${reason}`]:[]),'For information: the work is done.','',
  `साइट शीट बनाम ट्रिप कार्ड · ${record.site}`,counts(hi),`${record.sanctionedBy} के OTP से मंज़ूर`,'जानकारी के लिए: काम हो गया है। पूरी सूची PDF में है (English, फिर हिंदी)।'].join('\n').slice(0,1024);
}

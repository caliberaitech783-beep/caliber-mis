// Send a PDF on the MIS bot. Owner, 5 Dec 2026: "plz send a pdf to all on telegram what is made and how it will
// operate in detail". The bot had no way to send a document to people, and he chose a lasting tool over forwarding
// the PDF himself: Mohit Chadda or Manish Chadda pick people who have connected Telegram, attach one PDF and a caption,
// and each person gets it from the MIS bot as a document (the MIS Telegram outbox, one row per person).
import {randomUUID} from 'node:crypto';
import {CORRECTION_OTP_LOGINS} from '../../shared/roster-correction.mjs';

// The same two people who give the critical OTPs (shared/roster-correction.mjs).
export const SEND_PDF_LOGINS=CORRECTION_OTP_LOGINS;
// Every person's copy is kept in the outbox until it is sent, so one PDF stays small: 5 MB is a 100-page guide.
export const SEND_PDF_MAX_BYTES=5*1024*1024;
export const SEND_PDF_MAX_PEOPLE=200;
// Telegram shows a caption of at most 1024 characters; the outbox sends a longer one without it.
export const SEND_PDF_CAPTION_MAX=900;
export const SEND_PDF_WAIT_SECONDS=30;

const lower=value=>String(value??'').trim().toLowerCase();
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
export const canSendPdf=login=>SEND_PDF_LOGINS.includes(lower(login));

// The name the person sees in Telegram: letters, digits, space, dot, dash and underscore; always ending in .pdf.
export function pdfFileName(value){
 const base=String(value??'').split(/[\\/]/).pop().replace(/\.pdf$/i,'').replace(/[^\p{L}\p{M}\p{N} ._-]+/gu,'-').replace(/\s+/g,' ').replace(/\s*-[\s-]*/g,'-').trim().replace(/^[.\- ]+|[.\- ]+$/g,'').slice(0,110);
 return (base||'Pulse-II')+'.pdf';
}

// The caption as typed: no control characters but new lines, at most SEND_PDF_CAPTION_MAX characters.
export function pdfCaption(value,fileName){
 const text=String(value??'').replace(/\r\n?/g,'\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g,' ').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
 if(text.length>SEND_PDF_CAPTION_MAX)fail(400,`The message is ${text.length} characters; Telegram shows at most ${SEND_PDF_CAPTION_MAX} with a PDF.`);
 return text||String(fileName||'Pulse-II.pdf').replace(/\.pdf$/i,'');
}

// The attached file as the screen sends it: base64, with or without a "data:application/pdf;base64," start.
export function decodePdf(value){
 const text=String(value??'').replace(/^data:[^,]*,/,'').replace(/\s+/g,'');
 if(!text)fail(400,'Attach a PDF file.');
 if(!/^[A-Za-z0-9+/]+={0,2}$/.test(text))fail(400,'The attached file could not be read. Attach it again.');
 if(text.length>Math.ceil(SEND_PDF_MAX_BYTES/3)*4+4)fail(400,`The PDF is larger than ${SEND_PDF_MAX_BYTES/1024/1024} MB. Send a smaller PDF.`);
 const buffer=Buffer.from(text,'base64');
 if(buffer.length>SEND_PDF_MAX_BYTES)fail(400,`The PDF is larger than ${SEND_PDF_MAX_BYTES/1024/1024} MB. Send a smaller PDF.`);
 if(buffer.subarray(0,5).toString('latin1')!=='%PDF-')fail(400,'This file is not a PDF. Attach a PDF file.');
 return buffer;
}

// pool: mis_telegram_links and master_records. approvers(): Masters › Attendance Approval lines ([{level,scope,login}]),
// shown beside each name so the sender can pick Level 1 to 4. sendPdf({logins,buffer,filename,caption,eventKey}) queues
// one copy per person and answers the logins it queued (server.mjs sendSanctionResultPdf).
export function createTelegramSendPdf({pool,approvers=async()=>[],sendPdf,now=()=>Date.now()}){
 const lastSent=new Map();
 async function linkedPeople(){
  let rows;
  try{rows=(await pool.query(`SELECT l.login_name,(SELECT m.record_data->>'employee' FROM master_records m WHERE m.master_name='Users & employees' AND lower(trim(m.record_data->>'login'))=l.login_name ORDER BY m.id DESC LIMIT 1) AS employee FROM mis_telegram_links l`)).rows;}
  catch{rows=(await pool.query('SELECT login_name FROM mis_telegram_links')).rows;}
  return rows.map(row=>({login:lower(row.login_name),name:String(row.employee||'').trim()})).filter(person=>person.login);
 }
 async function people(){
  const lines=await Promise.resolve(approvers()).catch(()=>[]),roles=new Map();
  for(const line of Array.isArray(lines)?lines:[]){
   const login=lower(line?.login),level=Number(line?.level);
   if(!login||![1,2,3,4].includes(level))continue;
   const role=roles.get(login)||{levels:new Set(),sites:new Set()};
   role.levels.add(level);if(line.scope)role.sites.add(String(line.scope));roles.set(login,role);
  }
  return (await linkedPeople()).map(person=>{const role=roles.get(person.login);return {...person,levels:role?[...role.levels].sort():[],sites:role?[...role.sites].sort():[]};})
   .sort((a,b)=>(a.levels[0]||9)-(b.levels[0]||9)||(a.name||a.login).localeCompare(b.name||b.login));
 }
 async function send({login,logins,caption,fileName,pdf}){
  const sender=lower(login);
  if(!canSendPdf(sender))fail(403,'Only Mohit Chadda or Manish Chadda can send a PDF on Telegram.');
  const wanted=[...new Set((Array.isArray(logins)?logins:[]).map(lower).filter(Boolean))];
  if(!wanted.length)fail(400,'Pick at least one person.');
  if(wanted.length>SEND_PDF_MAX_PEOPLE)fail(400,`Pick at most ${SEND_PDF_MAX_PEOPLE} people at a time.`);
  const buffer=decodePdf(pdf),name=pdfFileName(fileName),text=pdfCaption(caption,name);
  const last=lastSent.get(sender);
  if(last&&now()-last<SEND_PDF_WAIT_SECONDS*1000)fail(429,`A PDF was sent less than ${SEND_PDF_WAIT_SECONDS} seconds ago. Wait a moment, then send again.`);
  const {rows}=await pool.query('SELECT login_name FROM mis_telegram_links WHERE login_name=ANY($1::text[])',[wanted]);
  const linked=new Set(rows.map(row=>lower(row.login_name))),to=wanted.filter(person=>linked.has(person)),notLinked=wanted.filter(person=>!linked.has(person));
  if(!to.length)fail(409,'None of the people picked has connected Telegram, so the PDF was not sent.');
  const id=randomUUID();
  lastSent.set(sender,now());
  const sentTo=await sendPdf({logins:to,buffer,filename:name,caption:text,eventKey:`send-pdf:${id}`});
  return {id,fileName:name,bytes:buffer.length,caption:text,sentTo,notLinked,notSent:to.filter(person=>!sentTo.includes(person))};
 }
 return {people,send};
}

export function registerTelegramSendPdf(app,{sender,requireSession}){
 const wrap=fn=>async(req,res,next)=>{try{res.set('Cache-Control','no-store');await fn(req,res);}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error);}};
 const who=req=>lower(req.session?.login||req.session?.name);
 app.get('/api/telegram-pdf/people',requireSession,wrap(async(req,res)=>{
  req.audit=false;
  if(!canSendPdf(who(req)))fail(403,'Only Mohit Chadda or Manish Chadda can send a PDF on Telegram.');
  res.json({people:await sender.people(),limits:{maxBytes:SEND_PDF_MAX_BYTES,maxPeople:SEND_PDF_MAX_PEOPLE,captionMax:SEND_PDF_CAPTION_MAX,waitSeconds:SEND_PDF_WAIT_SECONDS}});
 }));
 app.post('/api/telegram-pdf/send',requireSession,wrap(async(req,res)=>{
  const body=req.body||{};
  const result=await sender.send({login:who(req),logins:body.logins,caption:body.caption,fileName:body.fileName,pdf:body.pdf});
  req.audit={eventType:'Integration',module:'Telegram',action:'PDF sent on Telegram',targetType:'Telegram',targetReference:result.id,
   reason:`${result.fileName} to ${result.sentTo.length} ${result.sentTo.length===1?'person':'people'}`,changedFields:[],
   details:{fileName:result.fileName,bytes:result.bytes,sentTo:result.sentTo,notLinked:result.notLinked,notSent:result.notSent}};
  res.json(result);
 }));
}

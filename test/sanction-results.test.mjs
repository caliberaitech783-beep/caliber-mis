// Who is told that a critical OTP was sanctioned, and the result PDF (owner, 5 Dec 2026: "OTP to Mohit and Manish only";
// the result to them, Rohit Karade and each site's Site HR, Office HR and RHR, as information that the work is done).
// Made-up people.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {getDocument} from 'pdfjs-dist/legacy/build/pdf.mjs';
import {SANCTION_RESULT_NAMED_LOGINS,sitesOfScope,sanctionResultLogins,sanctionedByOf,sanctionStamp,holidayResultRecord,correctionResultRecord,
 holidayResultFileName,correctionResultFileName,holidayResultCaption,correctionResultCaption} from '../shared/sanction-results.mjs';
import {CORRECTION_OTP_LOGINS,CORRECTION_OTP_NAME,otpPeopleNames} from '../shared/roster-correction.mjs';
import {PH_OTP_LOGINS} from '../shared/ph-master.mjs';
import {buildHolidayResultPdf,buildCorrectionResultPdf} from '../server/services/pay-list-pdf.mjs';

const pdfText=async buffer=>{
 const task=getDocument({data:new Uint8Array(buffer),isEvalSupported:false,verbosity:0,standardFontDataUrl:fileURLToPath(new URL('../node_modules/pdfjs-dist/standard_fonts/',import.meta.url))+'/'});
 const pdf=await task.promise,pages=[];
 for(let n=1;n<=pdf.numPages;n++)pages.push((await (await pdf.getPage(n)).getTextContent()).items.map(item=>item.str).join(' '));
 await task.destroy();return pages;
};

// Masters › Attendance Approval (Trip Cards).
const APPROVERS=[
 {level:1,scope:'Majri OC',login:'Majri.Site'},{level:2,scope:'Majri OC',login:'majri.office'},
 {level:1,scope:'Sasti OC',login:'sasti.site'},{level:2,scope:'Sasti OC',login:'sasti.office'},
 {level:3,scope:'WCL',login:'rhr.wcl'},{level:3,scope:'NCL',login:'rhr.ncl'},{level:1,scope:'Jayant OC',login:'jayant.site'},
 {level:1,scope:'*',login:'all.sites.hr'},{level:2,scope:'WCL',login:'wcl.office'},{level:4,scope:'*',login:'rahulchadda'}];

test('the OTP: Mohit Chadda and Manish Chadda only, for every critical OTP',()=>{
 assert.deepEqual([[...CORRECTION_OTP_LOGINS],[...PH_OTP_LOGINS],CORRECTION_OTP_NAME],[['mohitchadda','manishchadda'],['mohitchadda','manishchadda'],'Mohit Chadda / Manish Chadda']);
 assert.equal(otpPeopleNames(['ManishChadda','rhr.wcl']),'Manish Chadda');
 assert.equal(otpPeopleNames(['mohitchadda','manishchadda','mohitchadda']),'Mohit Chadda / Manish Chadda');
 assert.equal(otpPeopleNames(['rhr.wcl']),'');
 assert.deepEqual([sanctionedByOf(['mohitchadda']),sanctionedByOf(['mohitchadda','manishchadda']),sanctionedByOf([])],['Mohit Chadda','Mohit Chadda / Manish Chadda','Mohit Chadda / Manish Chadda'],'an older request names only who it went to');
});

test('who gets the result: the named three always; a site\'s own Site HR and Office HR; the RHR of its region; never the asker',()=>{
 assert.deepEqual([...SANCTION_RESULT_NAMED_LOGINS],['mohitchadda','manishchadda','rohitkarade']);
 assert.deepEqual(sanctionResultLogins(APPROVERS,['Majri OC']),['mohitchadda','manishchadda','rohitkarade','majri.site','majri.office','rhr.wcl'],
  'not another site, not an All sites or region line at Level 1 or 2, not Level 4');
 assert.deepEqual(sanctionResultLogins(APPROVERS,['majri ob'],{askedBy:'MAJRI.SITE'}),['mohitchadda','manishchadda','rohitkarade','majri.office','rhr.wcl'],'the asker is left out; a site key works');
 assert.deepEqual(sanctionResultLogins(APPROVERS,['Majri OC'],{askedBy:'manishchadda'}),['mohitchadda','manishchadda','rohitkarade','majri.site','majri.office','rhr.wcl'],'a named person who asked still gets it');
 assert.deepEqual(sanctionResultLogins(APPROVERS,['Majri OC','Jayant OC','Majri OC']),['mohitchadda','manishchadda','rohitkarade','majri.site','majri.office','rhr.wcl','jayant.site','rhr.ncl'],'every site once');
 assert.deepEqual(sanctionResultLogins([],['Majri OC']),['mohitchadda','manishchadda','rohitkarade'],'nobody set in Masters: the named three');
 assert.deepEqual(sanctionResultLogins(null,[]),['mohitchadda','manishchadda','rohitkarade']);
 assert.deepEqual(sitesOfScope('WCL'),['Sasti OC','Majri OC','Dhoptala OC (2nd)','Gauri Pauni OC (2nd)','Lalpeth OC']);
 assert.equal(sitesOfScope('*').length,8);
 assert.deepEqual([sitesOfScope('majri ob'),sitesOfScope(''),sitesOfScope('Somewhere New')],[['Majri OC'],[],['Somewhere New']]);
});

const holidayRow={id:'4d1c2b3a-0000-4000-8000-000000000001',action:'add',name:'Guru Nanak Jayanti',reason:'',items:[{date:'2026-11-24',scope:'Majri OC'},{date:'2026-11-24',scope:'NCL'}],
 requested_by:'hr.one',requested_name:'HR One',requested_at:'2026-12-05T01:20:00Z',sent_to:['mohitchadda','manishchadda'],used_by:'Manish Chadda',used_at:'2026-12-05T01:34:10Z'};

test('a PH Master result: the dates, every site it covers, the sanction, the file name and the caption',async()=>{
 const record=holidayResultRecord(holidayRow);
 assert.deepEqual(record.holidays.map(h=>[h.date,h.scopeLabel,h.sites.length]),[['24-11-2026','Majri OC',1],['24-11-2026','Region NCL',3]]);
 assert.deepEqual(record.sites,['Majri OC','Jayant OC','Dudhichua OC','Dudhichua East OC']);
 assert.deepEqual([record.sanctionedBy,record.askedBy,record.askedLogin,record.enteredBy],['Mohit Chadda / Manish Chadda','HR One','hr.one','Manish Chadda']);
 assert.equal(sanctionStamp(record.sanctionedAt),'2026-12-05-0704');
 assert.equal(holidayResultFileName(record),'PH-Master-Guru-Nanak-Jayanti-added-2026-12-05-0704.pdf');
 assert.equal(holidayResultFileName({...record,action:'remove'}),'PH-Master-Guru-Nanak-Jayanti-removed-2026-12-05-0704.pdf');
 const caption=holidayResultCaption(record);
 assert.match(caption,/^Pulse-II PH Master · holiday added\nGuru Nanak Jayanti\n24-11-2026 · Majri OC\n24-11-2026 · Region NCL\nSanctioned by the OTP of Mohit Chadda \/ Manish Chadda on .+\nAsked by HR One\nFor information: the work is done\.$/);
 const pdf=await buildHolidayResultPdf(record);
 assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
 const [page]=await pdfText(pdf);
 for(const text of ['PH Master','holiday added','Guru Nanak Jayanti','24-11-2026','Majri OC','Region NCL','Dudhichua East OC','Mohit Chadda / Manish Chadda','HR One','Manish Chadda'])assert.ok(page.includes(text),text);
 const removed=await pdfText(await buildHolidayResultPdf(holidayResultRecord({...holidayRow,action:'remove',reason:'Entered on the wrong date'})));
 assert.ok(removed[0].includes('holiday removed')&&removed[0].includes('Entered on the wrong date'),'a removal shows why');
});

test('an Absent to Present result: every day and person in date order, the reasons and remarks, the sanction',async()=>{
 const record=correctionResultRecord({requestId:'b1',source:'Final Attendance Roster',site:'Majri OC',
  items:[{date:'2026-11-13',employeeId:'CMPL8812',name:'Ramesh Driver',reason:'Punch missed',remark:'Seen by the Shift In-charge'},
   {date:'2026-11-12',employeeId:'CMPL8812',name:'Ramesh Driver',reason:'Punch missed',remark:'Seen by the Shift In-charge'},
   {date:'2026-11-12',employeeId:'CMPL2602',name:'Anita Wankhede',reason:'Machine down',remark:'Seen by the Shift In-charge'}],
  askedBy:'HR One',askedLogin:'hr.one',askedAt:'2026-12-02T06:00:00Z',sentTo:['mohitchadda','manishchadda'],enteredBy:'mohitchadda',sanctionedAt:'2026-12-02T06:59:00Z'});
 assert.deepEqual(record.items.map(i=>[i.date,i.employeeId]),[['12-11-2026','CMPL2602'],['12-11-2026','CMPL8812'],['13-11-2026','CMPL8812']]);
 assert.deepEqual([record.reasons,record.remarks,record.sanctionedBy],[['Machine down','Punch missed'],['Seen by the Shift In-charge'],'Mohit Chadda / Manish Chadda']);
 assert.equal(correctionResultFileName(record),'Absent-to-Present-Majri-OC-2026-12-02-1229.pdf');
 const caption=correctionResultCaption(record);
 assert.match(caption,/^Pulse-II Absent → Present · Majri OC\n3 days made Present \(Final Attendance Roster\)\n12-11-2026 · CMPL2602 Anita Wankhede\n[\s\S]*Sanctioned by the OTP of Mohit Chadda \/ Manish Chadda on [\s\S]*For information: the work is done\.$/);
 const [page]=await pdfText(await buildCorrectionResultPdf(record));
 for(const text of ['Majri OC','3 days','Final Attendance Roster','CMPL2602','Anita Wankhede','CMPL8812','13-11-2026','Punch missed','Machine down','Mohit Chadda / Manish Chadda','HR One'])assert.ok(page.includes(text),text);
 // HR Pulse: one day, with its shift and duty times.
 const hr=correctionResultRecord({requestId:'h1',source:'HR Pulse attendance change',site:'Sasti OC',items:[{date:'2026-11-27',shift:'S2',employeeId:'CMPL102',name:'Driver Two',times:'06:00 - 14:00',reason:'Punched, card not made'}],
  askedBy:'Meena',askedLogin:'meena.hr',sentTo:['mohitchadda','manishchadda'],enteredBy:'meena.hr',sanctionedAt:'2026-11-27T06:10:00Z'});
 const [one]=await pdfText(await buildCorrectionResultPdf(hr));
 for(const text of ['HR Pulse attendance change','S2','06:00 - 14:00','Driver Two'])assert.ok(one.includes(text),text);
 assert.ok(correctionResultCaption(hr).length<=1024);
 const many=correctionResultRecord({...record,items:Array.from({length:40},(_,i)=>({date:'2026-11-'+String(1+(i%28)).padStart(2,'0'),employeeId:'CMPL'+(9000+i),name:'PERSON '+i,reason:'Punch missed'}))});
 assert.match(correctionResultCaption(many),/… and 35 more\n/);
});

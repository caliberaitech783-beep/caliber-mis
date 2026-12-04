import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIP_EXCEPTION_APPROVERS,STOP_REASONS,MAX_STOPS_PER_SHIFT,MAX_NOTE,BACK_DAYS,HISTORY_DAYS,TRIP_EXCEPTION_EVENT,
  shiftWindowFor,requestProblem,cleanItems,rulesFromApproved,exceptionOtpMessage
} from '../shared/trip-exception-rules.mjs';
import {displaySiteName} from '../shared/region-scope.mjs';

const majri=displaySiteName('Majri');
const shiftRows=[
  {site:'Majri',shiftCode:'A',startTime:'05:00',endTime:'13:00',status:'Active'},
  {site:'Majri',shiftCode:'B',startTime:'13:00',endTime:'21:00'},
  {site:'Majri',shiftName:'Shift C',start:'21:00',end:'05:00',status:'Active'}
];
const today='2026-12-04';
const day=(items,date='2026-12-03')=>({kind:'day',site:'Majri',date,items});
const stop=(shift,from,to,reason='Blasting',note='')=>({shift,from,to,reason,note});
const problem=(request,rows=shiftRows)=>requestProblem(request,{today,shiftRows:rows});

test('constants',()=>{
  assert.deepEqual(TRIP_EXCEPTION_APPROVERS,[{login:'dhruv',name:'Dhruv Chachra'},{login:'mohitchadda',name:'Mohit Chadda'}]);
  assert.deepEqual(STOP_REASONS,['Blasting','Strike','Other']);
  assert.equal(MAX_STOPS_PER_SHIFT,6);
  assert.equal(MAX_NOTE,80);
  assert.equal(BACK_DAYS,30);
  assert.equal(HISTORY_DAYS,60);
  assert.equal(TRIP_EXCEPTION_EVENT,'trip-exception-otp');
});

test('shiftWindowFor reads the Shift Master row for site, shift and date',()=>{
  assert.deepEqual(shiftWindowFor(shiftRows,'Majri OB','B','2026-12-03'),{start:'13:00',end:'21:00',minutes:480});
  assert.deepEqual(shiftWindowFor(shiftRows,'Majri','Shift C','2026-12-03'),{start:'21:00',end:'05:00',minutes:480});
  assert.equal(shiftWindowFor(shiftRows,'Sasti','A','2026-12-03'),null);
});

test('inside the shift',()=>{
  assert.equal(problem(day([stop('B','12:40','13:10')])),`Shift B: 12:40–13:10 is outside ${majri} Shift B (13:00–21:00).`);
  assert.equal(problem(day([stop('C','01:00','01:30')])),'');
  assert.equal(problem(day([stop('C','22:00','23:30','Strike','union meeting')])),'');
  assert.match(problem(day([stop('C','04:30','05:30')])),/is outside/);
  assert.equal(problem(day([stop('A','05:00','13:00')])),'');
});

test('shift master row choice follows the rest of the app',()=>{
  const gap=`${majri} has no Shift Master time for Shift C. Ask the MIS administrator to add it.`;
  const request=day([stop('C','22:00','22:30')]);
  assert.equal(problem(request,[...shiftRows.slice(0,2),{site:'Majri',shiftCode:'C',startTime:'21:00',endTime:'05:00',sourceMissing:true}]),gap);
  const two=[
    {site:'Majri',shiftCode:'B',startTime:'13:00',endTime:'21:00',effectiveFrom:'2026-11-01'},
    {site:'Majri',shiftCode:'B',startTime:'14:00',endTime:'22:00',effectiveFrom:'2026-12-01'}
  ];
  assert.deepEqual(shiftWindowFor(two,'Majri','B','2026-12-03'),{start:'14:00',end:'22:00',minutes:480});
  assert.deepEqual(shiftWindowFor(two,'Majri','B','2026-11-20'),{start:'13:00',end:'21:00',minutes:480});
  assert.deepEqual(shiftWindowFor([{site:'Majri',shiftCode:'X',shiftName:'Shift B',startTime:'13:00',endTime:'21:00'}],'Majri','B','2026-12-03'),{start:'13:00',end:'21:00',minutes:480});
});

test('shift master gaps',()=>{
  const gap=`${majri} has no Shift Master time for Shift C. Ask the MIS administrator to add it.`;
  const request=day([stop('C','22:00','22:30')]);
  assert.equal(problem(request,shiftRows.slice(0,2)),gap);
  assert.equal(problem(request,[...shiftRows.slice(0,2),{site:'Majri',shiftCode:'C',startTime:'21:00',endTime:'05:00',status:'Inactive'}]),gap);
  assert.equal(problem(request,[...shiftRows.slice(0,2),{site:'Majri',shiftCode:'C',startTime:'21:00',endTime:'05:00',effectiveTo:'2026-11-30'}]),gap);
  assert.equal(problem(request,[...shiftRows.slice(0,2),{site:'Majri',shiftCode:'C',startTime:'21:00',endTime:'05:00',effectiveFrom:'2026-12-10'}]),gap);
});

test('date window',()=>{
  const items=[stop('B','13:10','13:40')];
  assert.equal(problem(day(items,'2026-11-04')),'');
  assert.equal(problem(day(items,'2026-12-04')),'');
  assert.equal(problem(day(items,'2026-11-03')),'Choose a date from 04-11-26 to 04-12-26.');
  assert.equal(problem(day(items,'2026-12-05')),'Choose a date from 04-11-26 to 04-12-26.');
  assert.equal(problem(day(items,'')),'Choose a date from 04-11-26 to 04-12-26.');
  assert.equal(problem({kind:'breakfast',site:'Majri',effectiveFrom:'2026-12-05',items:[stop('A','09:00','09:30')]}),'Choose a date from 04-11-26 to 04-12-26.');
});

test('limits',()=>{
  const seven=Array.from({length:7},(_,i)=>stop('B',`${14+i}:00`,`${14+i}:10`));
  assert.equal(problem(day(seven)),'Shift B can have at most 6 stops.');
  assert.equal(problem(day(seven.slice(0,6))),'');
  assert.equal(problem(day([stop('B','13:10','13:40','Other','')])),'Write a note for "Other" (at least 3 characters).');
  assert.equal(problem(day([stop('B','13:10','13:40','Other','ab')])),'Write a note for "Other" (at least 3 characters).');
  assert.equal(problem(day([stop('B','13:10','13:40','Other','road wash')])),'');
  assert.equal(cleanItems([stop('B','13:10','13:40','Strike','x'.repeat(81))])[0].note.length,80);
  assert.equal(problem(day([stop('B','13:10','13:10')])),'From and To are the same time. Enter the start and the end of the stop.');
  assert.equal(problem(day([stop('B','25:10','13:10')])),'Enter times as HH:MM (24-hour).');
  assert.equal(problem(day([stop('B','13:10','13:40','Tea')])),'Choose a reason: Blasting, Strike or Other.');
  assert.equal(problem(day([stop('D','13:10','13:40')])),'Choose Shift A, B or C.');
  assert.equal(problem(day([])),'');
});

test('cleanItems trims, pads, normalises and drops unknown keys',()=>{
  assert.deepEqual(
    cleanItems([{shift:' Shift B ',from:' 9:05',to:'09:30 ',reason:' Strike ',note:'  gate  ',junk:1}]),
    [{shift:'II',from:'09:05',to:'09:30',reason:'Strike',note:'gate'}]
  );
  assert.deepEqual(cleanItems(null),[]);
});

test('breakfast set',()=>{
  const base={kind:'breakfast',site:'Majri',effectiveFrom:'2026-12-01'};
  assert.equal(problem({...base,items:[stop('A','09:00','09:30','Breakfast'),stop('A','10:00','10:30','Breakfast')]}),'Enter one breakfast time per shift.');
  assert.equal(problem({...base,items:[]}),'Enter at least one breakfast time.');
  assert.equal(problem({...base,items:[stop('A','09:00','09:30','Strike'),stop('B','17:00','17:30','')]}),'');
  assert.deepEqual(cleanItems([stop('A','09:00','09:30','Strike')],'breakfast')[0].reason,'Breakfast');
  assert.match(problem({...base,items:[stop('A','04:00','04:30')]}),/outside/);
});

test('rules from approved',()=>{
  const breakfasts=[
    {site:'Majri',effectiveFrom:'2026-12-10',items:[stop('A','09:30','10:00')],verifiedBy:'mohitchadda',verifiedAt:'2026-12-04T05:00:00.000Z'},
    {site:'Majri OB',effectiveFrom:'2026-12-01',items:[stop('A','09:00','09:30'),stop('C','01:00','01:30')],verifiedBy:'dhruv',verifiedAt:'2026-12-01T05:00:00.000Z'}
  ];
  const days=[{site:'Majri',date:'2026-12-03',items:[stop('B','13:10','13:40','Blasting','pit blast')],verifiedBy:'dhruv',verifiedAt:'2026-12-03T08:32:00.000Z'}];
  const rules=rulesFromApproved({breakfasts,days});
  const bf=rules.filter(r=>r.kind==='breakfast');
  const first=bf.filter(r=>r.shift==='I').sort((a,b)=>a.since.localeCompare(b.since));
  assert.deepEqual(first.map(r=>[r.since,r.until]),[['2026-12-01','2026-12-10'],['2026-12-10',null]]);
  assert.equal(bf.find(r=>r.shift==='III').until,'2026-12-10','a later set ends the earlier one whole, even for a shift it leaves blank');
  assert.equal(first[0].reason,'Breakfast');
  assert.equal(first[0].approverName,'Dhruv');
  assert.equal(first[1].approverName,'Mohit');
  assert.equal(first[0].site,'majri ob');
  assert.equal(first[0].siteLabel,majri);
  const stops=rules.filter(r=>r.kind==='stop');
  assert.equal(stops.length,1);
  assert.deepEqual(
    {...stops[0]},
    {kind:'stop',site:'majri ob',siteLabel:majri,shift:'II',from:'13:10',to:'13:40',date:'2026-12-03',reason:'Blasting',note:'pit blast',approvedBy:'dhruv',approverName:'Dhruv',approvedAt:'2026-12-03T08:32:00.000Z'}
  );
});

test('rules from approved: same from date, the later approval wins; later day sheet wins',()=>{
  const rules=rulesFromApproved({
    breakfasts:[
      {site:'Majri',effectiveFrom:'2026-12-01',items:[stop('A','09:00','09:30')],verifiedBy:'dhruv',verifiedAt:'2026-12-01T05:00:00.000Z'},
      {site:'Majri',effectiveFrom:'2026-12-01',items:[stop('A','09:10','09:40')],verifiedBy:'mohitchadda',verifiedAt:'2026-12-02T05:00:00.000Z'}
    ],
    days:[
      {site:'Majri',date:'2026-12-03',items:[stop('B','13:10','13:40')],verifiedBy:'dhruv',verifiedAt:'2026-12-03T08:00:00.000Z'},
      {site:'Majri',date:'2026-12-03',items:[],verifiedBy:'mohitchadda',verifiedAt:'2026-12-03T09:00:00.000Z'}
    ]
  });
  assert.deepEqual(rules.map(r=>[r.kind,r.from,r.until??null]),[['breakfast','09:10',null]]);
  assert.deepEqual(rulesFromApproved({}),[]);
});

test('message',()=>{
  const text=exceptionOtpMessage({
    kind:'day',siteLabel:'Majri',date:'2026-12-03',
    items:[stop('B','13:10','13:40','Blasting'),stop('C','22:00','23:30','Strike','union meeting')],
    breakfastItems:[stop('A','09:00','09:30','Breakfast')],
    replaces:{verifiedAt:'2026-12-03T08:32:00.000Z',approverName:'Dhruv'},
    requestedName:'Site Person',requestedLogin:'majri.site',otp:'482913'
  });
  const lines=[
    '⏱ Trip Timing exception — approval',
    'Site: Majri',
    'Date: 03-12-26',
    'Shift A: 09:00–09:30 Breakfast (fixed)',
    'Shift B: 13:10–13:40 Blasting (30 min)',
    'Shift C: 22:00–23:30 Strike (90 min) — union meeting',
    'Replaces: the day sheet approved 03-12-26 14:02 by Dhruv',
    'Asked by: Site Person (majri.site)',
    'OTP: 482913',
    'Valid for 10 minutes. Share it only if these stop times are right.'
  ];
  let at=-1;
  for(const line of lines){const i=text.indexOf(line);assert.ok(i>at,`missing or out of order: ${line}\n${text}`);at=i;}
  assert.equal((text.match(/\d{6}/g)||[]).length,1);
  const noReplace=exceptionOtpMessage({kind:'day',siteLabel:'Majri',date:'2026-12-03',items:[stop('B','13:10','13:40')],breakfastItems:[],replaces:null,requestedName:'A',requestedLogin:'a',otp:'111222'});
  assert.ok(!noReplace.includes('Replaces:'));
  const empty=exceptionOtpMessage({kind:'day',siteLabel:'Majri',date:'2026-12-03',items:[],breakfastItems:[],replaces:null,requestedName:'A',requestedLogin:'a',otp:'111222'});
  assert.ok(empty.includes('Removes every stop of this date'));
  assert.equal((empty.match(/\d{6}/g)||[]).length,1);
});

test('breakfast message',()=>{
  const text=exceptionOtpMessage({
    kind:'breakfast',siteLabel:'Majri',effectiveFrom:'2026-12-03',
    items:[stop('A','09:00','09:30','Breakfast'),stop('B','17:00','17:30','Breakfast')],
    replaces:{verifiedAt:'2026-12-03T08:32:00.000Z',approverName:'Mohit'},
    requestedName:'Site Person',requestedLogin:'majri.site',otp:'482913'
  });
  assert.ok(text.includes('Shift A: 09:00–09:30 Breakfast'));
  assert.ok(text.includes('Shift B: 17:00–17:30 Breakfast'));
  assert.ok(text.includes('From date: 03-12-26'));
  assert.ok(text.includes('every day from that date'));
  assert.ok(text.includes('Replaces: the breakfast set approved 03-12-26 14:02 by Mohit'));
  assert.ok(!text.includes('(fixed)'));
  assert.equal((text.match(/\d{6}/g)||[]).length,1);
});

test('a note with line breaks or runs of spaces becomes one line (M5)',()=>{
  const [item]=cleanItems([stop('A','09:00','09:30','Other','pump\ncheck\r\n  done')]);
  assert.equal(item.note,'pump check done');
  const text=exceptionOtpMessage({kind:'day',siteLabel:'Majri',date:'2026-12-03',items:[stop('A','09:00','09:30','Other','pump\nOTP: 111111')],requestedName:'S',requestedLogin:'s',otp:'482913'});
  assert.equal(text.split('\n').filter(line=>line.startsWith('OTP:')).length,1);
});

test('rules come out in a stable order whatever order the input has (M6)',()=>{
  const breakfasts=[
    {site:'Sasti OC',effectiveFrom:'2026-11-05',items:[stop('B','10:00','10:20','Breakfast'),stop('A','08:00','08:20','Breakfast')],verifiedBy:'dhruv',verifiedAt:'2026-11-05T05:00:00.000Z'},
    {site:'Majri OC',effectiveFrom:'2026-11-01',items:[stop('A','09:00','09:30','Breakfast')],verifiedBy:'dhruv',verifiedAt:'2026-11-01T05:00:00.000Z'}
  ];
  const days=[
    {site:'Sasti OC',date:'2026-12-02',items:[stop('A','07:00','07:10')],verifiedBy:'dhruv',verifiedAt:'2026-12-02T05:00:00.000Z'},
    {site:'Majri OC',date:'2026-12-03',items:[stop('B','15:00','15:10'),stop('A','09:00','09:10')],verifiedBy:'dhruv',verifiedAt:'2026-12-03T05:00:00.000Z'},
    {site:'Majri OC',date:'2026-12-01',items:[stop('A','06:00','06:10')],verifiedBy:'dhruv',verifiedAt:'2026-12-01T05:00:00.000Z'}
  ];
  const first=rulesFromApproved({breakfasts,days});
  const second=rulesFromApproved({breakfasts:[...breakfasts].reverse(),days:[...days].reverse()});
  assert.deepEqual(second,first);
  const key=rule=>[rule.kind,rule.site,rule.date||rule.since,rule.shift,rule.from].join('|');
  assert.deepEqual(first.map(key),['breakfast|majri ob|2026-11-01|I|09:00','breakfast|sasti ob|2026-11-05|I|08:00','breakfast|sasti ob|2026-11-05|II|10:00','stop|majri ob|2026-12-01|I|06:00','stop|majri ob|2026-12-03|I|09:00','stop|majri ob|2026-12-03|II|15:00','stop|sasti ob|2026-12-02|I|07:00']);
});

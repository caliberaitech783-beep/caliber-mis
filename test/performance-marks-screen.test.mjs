// Performers · Marks out of 100 (owner, 10 Dec 2026): the screen. Step 1 sites, Step 2 dates, Step 3 equipment
// categories, Step 4 the good and the bad performers, Step 5 one person. Every door, name and site here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {normalise,operationReports,reportRecords} from '../src/operations-report-model.mjs';
import * as marks from '../shared/performance-marks-report.mjs';
import {siteLabels,DELAY_LIMIT} from '../shared/trip-timing-report.mjs';
import {IDLE_LIMIT} from '../shared/loading-machine-report.mjs';
import {isDurationColumn} from '../src/duration-sort.mjs';

const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
const source=read('../src/performance-marks-report.jsx');
async function screen(){
 const code=(await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function').replaceAll('export const','const'),'performance-marks-report.jsx',{jsx:{runtime:'classic'}})).code;
 const environment={React,useMemo:React.useMemo,useState:React.useState,StepBackButton:({label})=>React.createElement('button',{'data-back':label},label),...marks,siteLabels,DELAY_LIMIT,IDLE_LIMIT};
 return new Function(...Object.keys(environment),code+';return {PerformanceMarksReport,siteColumns,categoryColumns,performerColumns,makeUpColumns,cardColumns,dateLines,marksText}')(...Object.values(environment));
}
// The shared report table, drawn plainly: its title, its column headings and every cell as its Excel value.
const Section=({title,description,rows=[],columns=[],controls,rowClassName,emptyMessage})=>React.createElement('section',{'data-title':title},
 React.createElement('h2',null,title),React.createElement('p',null,description),controls,
 React.createElement('table',null,React.createElement('thead',null,React.createElement('tr',null,columns.map(c=>React.createElement('th',{key:c.key},c.label)))),
  React.createElement('tbody',null,rows.length?rows.map((r,i)=>React.createElement('tr',{key:i,className:rowClassName?.(r)||undefined},columns.map(c=>React.createElement('td',{key:c.key},String(c.value(r)))))):React.createElement('tr',null,React.createElement('td',null,emptyMessage)))));

const hm=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const shiftI={shiftId:1,shiftName:'Shift I',shiftHours:8,masterShiftStart:'05:00',bookShiftCode:'S1'};
const DATES=['2026-12-01','2026-12-02','2026-12-03','2026-12-04','2026-12-05'];
const run=(n,step,take)=>Array.from({length:n},(_,i)=>({equipmentName:'EX1',loadingTime:hm(310+i*step),unloadingTime:hm(310+i*step+take),tripCount:1}));
let serial=0;
const asset=(id,door,site,kind,group)=>({id:String(id),door,site,kind,group,name:'SAMPLE '+door});
const person=(n,name)=>({id:'CMPL9'+String(n).padStart(4,'0'),name:'SAMPLE '+name});
const vlb=(site,date,a,p,trips)=>({id:++serial,book_no:'VLB'+serial,book_type:'vehicle',data:{bookDate:date,location:site,assetId:a.id,door:a.door,employeeName:p.name,caliberId:p.id,timeMode:'with',trips,...shiftI}});
const elb=(site,date,a,p,closingHmr=106)=>({id:++serial,book_no:'ELB'+serial,book_type:'equipment',data:{bookDate:date,location:site,assetId:a.id,door:a.door,assetName:a.name,employeeName:p.name,caliberId:p.id,openingHmr:100,closingHmr,breakdownHours:0,trips:[],...shiftI}});
const V1=asset(1,'V1','Site A','vehicle','VOLVO TIPPERS'),V2=asset(2,'V2','Site A','vehicle','VOLVO TIPPERS'),S1=asset(3,'S1','Site A','vehicle','SCANIA TIPPERS'),V3=asset(4,'V3','Site A','vehicle','VOLVO TIPPERS'),
 GR1=asset(5,'GR1','Site A','equipment','Grader'),DZ1=asset(6,'DZ1','Site C','equipment','Dozer');
const assets=[V1,V2,S1,V3,GR1,DZ1];
const A=person(1,'ARUN'),B=person(2,'BALU'),C=person(3,'CHAND'),E=person(5,'ESHAN'),G=person(6,'GRADER MAN'),Z=person(7,'DOZER MAN');
const records=normalise(DATES.flatMap((date,i)=>[
 vlb('Site A',date,V1,A,run(24,19,10)),vlb('Site A',date,V2,B,run(18,25,10)),vlb('Site A',date,S1,C,run(12,34,20)),
 ...(i<1?[vlb('Site A',date,V3,E,run(10,45,10))]:[]),
 elb('Site A',date,GR1,G),elb('Site C',date,DZ1,Z),
]));
const props={records,assets,pulseBreakdowns:[],tripExceptions:[],filters:{from:'2026-12-01',to:'2026-12-05'},period:'2026-12-01 to 2026-12-05',ReportSection:Section};
const titles=html=>[...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map(m=>m[1].replaceAll('&amp;','&'));
const sectionOf=(html,title)=>html.split('<section').find(part=>part.includes('<h2>'+title))||'';
const draw=async(initial,extra={})=>{const {PerformanceMarksReport}=await screen();return renderToStaticMarkup(React.createElement(PerformanceMarksReport,{...props,...extra,initial}));};

test('the report is on the list of Trips & Productivity and reads every kind of log book',()=>{
 assert.deepEqual(operationReports.find(r=>r.id==='marks'),{id:'marks',title:'Performers · Marks out of 100',group:'Trips & Productivity'});
 const rows=[{kind:'vehicle'},{kind:'equipment'},{kind:'lmv'},{kind:'dlb'}];
 assert.deepEqual(reportRecords('marks',rows).map(r=>r.kind),['vehicle','equipment','lmv','dlb']);
 assert.deepEqual(reportRecords('loading',rows).map(r=>r.kind),['vehicle','equipment']);
});

test('Step 1 alone at first: one line per site and the line of all sites',async()=>{
 const html=await draw(null);
 assert.deepEqual(titles(html),['Step 1 · Marks out of 100 · All sites · 01-12-2026 to 05-12-2026']);
 const step=sectionOf(html,'Step 1');
 assert.match(step,/<td>Site A<\/td><td>2<\/td><td>5<\/td><td>5<\/td><td>4<\/td><td>1<\/td>/);
 assert.match(step,/<td>Site C<\/td><td>1<\/td><td>1<\/td><td>1<\/td><td>1<\/td><td>0<\/td>/);
 assert.match(step,/class="tt-total"><td>All sites<\/td><td>3<\/td><td>6<\/td><td>6<\/td>/);
});

test('a site pressed: Step 2 its dates with the From and To boxes, Step 3 every equipment category',async()=>{
 const html=await draw({site:'Site A'});
 assert.deepEqual(titles(html),['Step 1 · Marks out of 100 · All sites · 01-12-2026 to 05-12-2026','Step 2 · Dates · Site A · 01-12-2026 to 05-12-2026','Step 3 · Equipment categories · Site A · 01-12-2026 to 05-12-2026']);
 assert.match(sectionOf(html,'Step 1'),/class="report-row-picked"><td>Site A/);
 const dates=sectionOf(html,'Step 2');
 assert.match(dates,/From date<input type="date"[^>]*value="2026-12-01"/);assert.match(dates,/To date<input type="date"[^>]*value="2026-12-05"/);
 assert.match(dates,/5 dates · a person is ranked with 3 shifts or more/);
 assert.match(dates,/<td>01-12-2026<\/td><td>5<\/td><td>5<\/td><td>1<\/td>/);assert.match(dates,/<td>All dates<\/td><td>21<\/td><td>5<\/td><td>5<\/td>/);
 const step=sectionOf(html,'Step 3');
 assert.match(step,/<td>Grader<\/td><td>Judged on hours<\/td><td>1<\/td><td>1<\/td><td>1<\/td><td>0<\/td><td>100\.0<\/td>/);
 assert.match(step,/<td>Volvo and Scania Tippers<\/td><td>Judged on trips<\/td><td>4<\/td><td>4<\/td><td>3<\/td><td>1<\/td>/);
 assert.match(step,/<td>All categories<\/td>/);
 assert.ok(!step.includes('<td>Volvo Tippers')&&!step.includes('<td>Scania Tippers'),'Volvo and Scania are one category');
});

test('a category pressed: the good list best first, the bad list worst first, and the not ranked',async()=>{
 const html=await draw({site:'Site A',category:marks.MERGED_TIPPERS});
 assert.deepEqual(titles(html).slice(3),['Step 4 · Top 200 good performers · Volvo and Scania Tippers · Site A','Step 4 · Top 200 bad performers · Volvo and Scania Tippers · Site A','Step 4 · Not ranked · Volvo and Scania Tippers · Site A']);
 assert.match(sectionOf(html,'Step 3'),/class="report-row-picked"><td>Volvo and Scania Tippers/);
 const good=sectionOf(html,'Step 4 · Top 200 good'),bad=sectionOf(html,'Step 4 · Top 200 bad'),rest=sectionOf(html,'Step 4 · Not ranked');
 assert.match(good,/<th>Rank<\/th><th>Caliber ID<\/th><th>Name<\/th><th>Door no\.<\/th><th>Shifts<\/th><th>Marks out of 100<\/th><th>Trips \(40\)<\/th><th>Loading to unloading \(25\)<\/th><th>Unloading to loading \(15\)<\/th><th>On time \(20\)<\/th>/);
 assert.match(good,/<td>1<\/td><td>CMPL90001<\/td><td>SAMPLE ARUN<\/td><td>V1<\/td><td>5<\/td><td>100\.0<\/td>[\s\S]*<td>2<\/td><td>CMPL90002<\/td><td>SAMPLE BALU/);
 assert.ok(!good.includes('SAMPLE CHAND'),'three ranked: the good list holds two');
 assert.match(bad,/<td>3<\/td><td>CMPL90003<\/td><td>SAMPLE CHAND<\/td><td>S1<\/td>/);assert.ok(!bad.includes('SAMPLE ARUN'));
 assert.match(rest,/SAMPLE ESHAN[\s\S]*Fewer than 3 shifts in the dates/);assert.match(rest,/<th>Why not ranked<\/th>/);
 assert.match(html,/3 of 4 people are ranked, 1 are not/);
});

test('a person pressed: Step 5 how the marks were judged, then the shifts',async()=>{
 const line=marks.performers(records,{assets,from:'2026-12-01',to:'2026-12-05',pulseBreakdowns:[]}).find(l=>l.name==='SAMPLE CHAND');
 const html=await draw({site:'Site A',category:marks.MERGED_TIPPERS,person:line.id});
 assert.deepEqual(titles(html).slice(6),['Step 5 · How the marks were judged · SAMPLE CHAND · CMPL90003','Step 5 · Shifts of SAMPLE CHAND · 01-12-2026 to 05-12-2026']);
 const made=sectionOf(html,'Step 5 · How the marks'),shifts=sectionOf(html,'Step 5 · Shifts');
 assert.match(made,/rank 3 of 3/);
 assert.match(made,/<td>Trips against the best of the same shift<\/td><td>60 trips against 120 by the best of the same shifts<\/td><td>50%<\/td><td>20\.0<\/td><td>40<\/td>/);
 assert.match(made,/<td>Loading to unloading within 15 minutes<\/td><td>0 of 60 timed trips within 15 minutes<\/td><td>0%<\/td><td>0\.0<\/td><td>25<\/td>/);
 assert.match(made,/class="tt-total"><td>Marks out of 100<\/td>[\s\S]*<td>100<\/td>/);
 assert.match(shifts,/<td>01-12-2026<\/td><td>Shift I<\/td><td>S1<\/td><td>VLB\d+<\/td><td>12<\/td><td>24<\/td><td>12<\/td>/);
 assert.match(html,/class="report-row-picked"><td>3<\/td><td>CMPL90003/);
 assert.match(html,/data-back="Back to Volvo and Scania Tippers"/);
});

test('a login of one site opens its site by itself; other dates read at the top start again at Step 1',async()=>{
 const one=await draw(null,{records:records.filter(r=>r.location==='Site C')});
 assert.equal(titles(one).length,3);assert.match(one,/Step 3 · Equipment categories · Site C/);
 const stale=await draw({loaded:'2026-11-01|2026-11-30',from:'2026-11-01',to:'2026-11-30',site:'Site A',category:'Grader'});
 assert.equal(titles(stale).length,1);
});

test('when Pulse cannot be read the screen says breakdowns are not taken out',async()=>{
 assert.match(await draw(null,{pulseBreakdownsError:'Pulse did not answer'}),/role="status"[^>]*>Pulse could not be read just now \(Pulse did not answer\)/);
});

test('no column of the report is taken for a time column, and the marks sort as numbers',async()=>{
 const {siteColumns,categoryColumns,performerColumns,makeUpColumns,cardColumns,marksText}=await screen();
 const all=[...siteColumns,...categoryColumns,...['trips','loading','hours'].flatMap(type=>[...performerColumns(type,{reason:true}),...cardColumns[type]]),...makeUpColumns];
 assert.deepEqual(all.filter(c=>isDurationColumn(c.label,c.key)).map(c=>c.key),[]);
 for(const type of ['trips','loading','hours']){
  const columns=performerColumns(type);
  assert.deepEqual(columns.slice(6).map(c=>c.key),marks.PARTS[type].map(p=>'part-'+p.key));
  assert.ok(['rank','marks',...marks.PARTS[type].map(p=>'part-'+p.key)].every(key=>typeof columns.find(c=>c.key===key).sortValue==='function'));
  assert.equal(new Set(columns.map(c=>c.key)).size,columns.length);assert.equal(new Set(cardColumns[type].map(c=>c.key)).size,cardColumns[type].length);
 }
 assert.equal(marksText(100),'100.0');assert.equal(marksText(77.8),'77.8');assert.equal(marksText(null),'—');
});

test('the report is wired into Reports and is Sr 10 of the Dashboard, after Sr 9 Drivers from Other Sites',()=>{
 const reports=read('../src/operations-reports.jsx'),dashboard=read('../src/log-book-dashboard.jsx');
 assert.match(reports,/import PerformanceMarksReport from '\.\/performance-marks-report\.jsx';/);
 assert.match(reports,/id==='marks'\?<PerformanceMarksReport /);
 assert.match(reports,/OPERATIONS_LOGBOOKS_ONLY=new Set\(\['timing','loading','shift-chart','marks','shift-edge'\]\)/);
 assert.match(reports,/BROWSER_ONLY=new Set\(\['shift-chart','marks','shift-edge'\]\)/);
 assert.match(dashboard,/\{sr:9,name:'Drivers from Other Sites'\},\{sr:10,name:'Performers · Marks out of 100'\},\{sr:12,name:'Shift Loss & Tipper Match'\}\]/);
 assert.match(dashboard,/<SrPanel sr=\{10\} chosen=\{sr\} opened=\{opened\}>[\s\S]{0,200}reportId="marks"/);
});

test('a card the rules cannot read does not take the page down: the screen says so in a line',async()=>{
 const broken=[{kind:'vehicle',bookDate:'2026-12-01',id:1,get location(){throw new Error('unreadable card');}}];
 const html=await draw(null,{records:broken});
 assert.match(html,/role="alert"[^>]*>The marks could not be worked out \(unreadable card\)\. Press Refresh; if it stays, tell the MIS team\./);
 assert.deepEqual(titles(html),['Step 1 · Marks out of 100 · All sites · 01-12-2026 to 05-12-2026'],'Step 1 stays, empty');
});

test('the notes say which log books the report does not read yet',async()=>{
 const html=await draw(null);
 assert.match(html,/<li>Read from the VLB and ELB cards\. Drill machines \(DLB book\) and light vehicles \(LMV book\) are not in this report yet\.<\/li>/);
});

import {compactLogBookLabel,tripSerialNumber} from '../shared/log-book-labels.mjs';
import {meterCorrectionReport} from '../shared/scan-meter-history.mjs';
import {machineSummary} from '../shared/trip-card-rules.mjs';
import {secondOperatorFields,conversionFields,cardOperatorsLabel} from '../shared/one-elb-card-per-person.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {transformWithOxc} from 'vite';
import {SortableHeader,sortRowsBlanksLast} from './helpers/sortable-table-stub.mjs';
import {ActionsTable} from './helpers/actions-table-stub.mjs';

const source=readFileSync(new URL('../src/saved-log-books.jsx',import.meta.url),'utf8');
const {code}=await transformWithOxc(source.replace(/^import .*;\r?\n/gm,'').replaceAll('export default function','function').replaceAll('export function','function'),'saved-log-books.jsx',{jsx:{runtime:'classic'}});
function harness(){
  const slots=[];let cursor=0;
  const useState=initial=>{const index=cursor++;if(!(index in slots))slots[index]=typeof initial==='function'?initial():initial;return [slots[index],value=>{slots[index]=typeof value==='function'?value(slots[index]):value}]};
  const scope={ActionsTable,secondOperatorFields,conversionFields,compactLogBookLabel,tripSerialNumber,meterCorrectionReport,machineSummary,SmartSelect: "select",React,useState,useRef:value=>useState(()=>({current:value}))[0],useEffect:()=>{},LogBookSectionTabs:()=>null,PulseTripVerification:()=>null,SortableHeader,sortRowsBlanksLast};
  const components=new Function(...Object.keys(scope),code+';return {SavedLogBooks,SavedLogBookDetails,savedLogBookQuery}')(...Object.values(scope));
  return {...components,slots,render(kind='vehicle'){cursor=0;return components.SavedLogBooks({kind,session:{token:'test'}})}};
}
const nodes=(tree,predicate)=>{const found=[];const visit=node=>{if(Array.isArray(node))return node.forEach(visit);if(!React.isValidElement(node))return;if(predicate(node))found.push(node);visit(node.props.children)};visit(tree);return found};

test('saved details display exact stored values, preserve zero, and ELB excludes vehicle fields',()=>{
  const {SavedLogBookDetails}=harness();
  const record={id:1,book_no:'CAL/ELB/281026/001',data:{jobCardNo:'JOB-71',caliberId:'CMPL123',employeeName:'Operator Test',openingHmr:0,closingHmr:8,totalWorkingHmr:8,remark:'Checked values'}};
  const html=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record,kind:'equipment'}));
  assert.match(html,/JOB-71/);assert.match(html,/CMPL123/);assert.match(html,/Operator Test/);assert.match(html,/<dd>0<\/dd>/);assert.match(html,/Checked values/);assert.match(html,/without a source scan/);
  assert.doesNotMatch(html,/KMR|Individual trips|<input|<select/);
  const vlb=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{kind:'vehicle',record:{...record,data:{...record.data,openingKmr:0,closingKmr:14,trips:[{equipmentName:'V69',loadingTime:'07:36',unloadingTime:'07:46',tripCount:1}],scanCardId:'card'}},imageUrl:'blob:test'}));
  assert.match(vlb,/07:36/);assert.match(vlb,/07:46/);assert.match(vlb,/src="blob:test"/);
});

test('saved MWS and its export recalculate loading trips instead of trusting an old stored total',()=>{
 const {SavedLogBookDetails}=harness(),ReportSection=()=>null;
 const record={book_no:'VLB-OLD',data:{machineSummary:[{equipmentName:'V19',tripCount:3}],trips:[
  {equipmentName:'V19',loadingTime:'',unloadingTime:'05:10',tripCount:1},
  {equipmentName:'V19',loadingTime:'05:30',unloadingTime:'',tripCount:1},
  {equipmentName:'V19',loadingTime:'06:00',unloadingTime:'06:20',tripCount:1},
 ]}};
 const tree=SavedLogBookDetails({record,kind:'vehicle',ReportSection});
 const exported=nodes(tree,node=>node.props.category==='saved-logbook-machines');
 assert.deepEqual(exported[0].props.rows,[{equipmentName:'V19',tripCount:2}]);
 const html=renderToStaticMarkup(tree);
 assert.match(html,/Machine-wise summary<\/h3>.*?<td>V19<\/td><td>2<\/td>/);
 assert.match(html,/05:10/,'the unloading record remains visible');
 assert.equal(record.data.machineSummary[0].tripCount,3,'viewing does not rewrite stored history');
});

test('saved screen preserves filters in pagination queries, selects the clicked record and hides stale images',()=>{
  const app=harness();app.render();
  const rows=[{id:1,book_no:'VLB-1',data:{scanCardId:'one'}},{id:2,book_no:'VLB-2',data:{scanCardId:'two'}}];
  app.slots[2]=rows;app.slots[3]='100';app.slots[6]=rows[0];app.slots[7]='blob:first';app.slots[10]=1;
  const tree=app.render();
  const details=nodes(tree,node=>node.type===app.SavedLogBookDetails)[0];assert.equal(details.props.imageUrl,'blob:first');
  const viewButtons=nodes(tree,node=>node.type==='button'&&[].concat(node.props.children).join('')==='View VLB');viewButtons[1].props.onClick();
  const next=nodes(app.render(),node=>node.type===app.SavedLogBookDetails)[0];assert.equal(next.props.record.id,2);assert.equal(next.props.imageUrl,'','previous image is never shown for the new record');
  const query=app.savedLogBookQuery({search:'EMP100',location:'Sasti OC',from:'2026-10-01',to:'2026-10-28'},'100');
  const parsed=new URLSearchParams(query);assert.equal(parsed.get('before'),'100');assert.equal(parsed.get('location'),'Sasti OC');assert.equal(parsed.get('search'),'EMP100');assert.equal(parsed.get('from'),'2026-10-01');
});

test('saved list sorts the loaded books by a clicked heading, blanks last, served order until then',()=>{
  const app=harness();app.render();
  app.slots[2]=[{id:1,book_no:'VLB-10',data:{bookDate:'2026-11-12',door:'V-10',caliberId:'C20'}},{id:2,book_no:'VLB-9',data:{bookDate:'2026-11-03',door:'',caliberId:'C3'}},{id:3,book_no:'VLB-100',data:{bookDate:'2026-11-07',door:'V-9'}}];
  const order=()=>nodes(app.render(),node=>node.type==='tr'&&node.props['aria-selected']!==undefined).map(node=>node.key);
  const heading=key=>nodes(app.render(),node=>node.type===SortableHeader&&node.props.sortKey===key)[0];
  assert.deepEqual(order(),['1','2','3'],'opens in the order served');
  assert.deepEqual(nodes(app.render('equipment'),node=>node.type===SortableHeader).map(node=>node.props.label),['Book NO','Date','Location','Equipment','Employee ID','Operator']);
  heading('bookNo').props.onSort('bookNo');assert.deepEqual(order(),['2','1','3'],'VLB-9 < VLB-10 < VLB-100');
  heading('bookDate').props.onSort('bookDate');assert.deepEqual(order(),['2','3','1']);
  heading('bookDate').props.onSort('bookDate');assert.deepEqual(order(),['1','3','2'],'second click: high to low');
  heading('door').props.onSort('door');assert.deepEqual(order(),['3','1','2'],'V-9 < V-10, blank door last');
  heading('caliberId').props.onSort('caliberId');assert.deepEqual(order(),['2','1','3'],'C3 < C20, missing ID last');
});



// One person, one ELB card (owner, 4 Dec 2026): an old card that holds a second operator shows him on its saved values.
test('an old ELB with a second operator shows him, the handover HMR and each person\'s hours',()=>{
  const {SavedLogBookDetails}=harness();
  const record={id:2,book_no:'CAL/ELB/06-11-26/034',data:{caliberId:'CMPL6734',employeeName:'MONU KUMAR',openingHmr:4430.7,closingHmr:4436,totalWorkingHmr:5.3,
   operatorSplit:{secondOperatorId:8,secondOperatorName:'RUDAL KUMAR',secondOperatorCaliberId:'CMPL6770',handoverHmr:4433,firstHours:2.3,secondHours:3,totalHours:5.3}}};
  const html=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record,kind:'equipment'}));
  assert.match(html,/RUDAL KUMAR · CMPL6770/);assert.match(html,/<dd>4433<\/dd>/);assert.match(html,/First operator 2.30 h · Second operator 3.00 h/);
  const single=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record:{...record,data:{...record.data,operatorSplit:undefined}},kind:'equipment'}));
  assert.doesNotMatch(single,/RUDAL|4433/);
});

// The conversion of the old cards (owner, 5 Dec 2026): the old card names its relief card, the relief card the old card.
test("a converted ELB and its relief card name each other on their saved values",()=>{
  const {SavedLogBookDetails}=harness();
  const at='2026-12-05T10:00:00.000Z';
  const first={id:2,book_no:'CAL/ELB/06-11-26/034',data:{caliberId:'CMPL6734',employeeName:'MONU KUMAR',openingHmr:4430.7,closingHmr:4434,totalWorkingHmr:3.3,
   secondOperatorConversion:{at,by:'mohitchadda',relief:{id:'900',bookNo:'CAL/ELB/06-11-26/951'},previous:{closingHmr:4436,totalWorkingHmr:5.3,operatorSplit:{secondOperatorId:8,secondOperatorName:'RUDAL KUMAR',secondOperatorCaliberId:'CMPL6770',handoverHmr:4434}}}}};
  const html=renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record:first,kind:'equipment'}));
  assert.match(html,/Relief card \(second operator\)/);assert.match(html,/CAL\/ELB\/06-11-26\/951 · RUDAL KUMAR · CMPL6770/);assert.match(html,/Closing HMR 4436 · 5\.30 h on this card/);assert.match(html,/05 Dec 2026, 15:30 IST by mohitchadda/);
  const relief={id:900,book_no:'CAL/ELB/06-11-26/951',data:{caliberId:'CMPL6770',employeeName:'RUDAL KUMAR',openingHmr:4434,closingHmr:4436,totalWorkingHmr:2,
   secondOperatorConversion:{at,by:'mohitchadda',from:{id:'2',bookNo:'CAL/ELB/06-11-26/034',firstOperator:'MONU KUMAR',firstOperatorCaliberId:'CMPL6734'}}}};
  assert.match(renderToStaticMarkup(React.createElement(SavedLogBookDetails,{record:relief,kind:'equipment'})),/Relief card of<\/dt><dd>CAL\/ELB\/06-11-26\/034 \(first operator MONU KUMAR\)/);
});

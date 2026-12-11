import {assetForSiteOnDate} from '../shared/equipment-transfer-history.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import React from 'react';import {transformWithOxc} from 'vite';
import {searchSiteDoors,doorLabel} from '../src/door-search.mjs';
import {exactTypedOption} from '../shared/typed-option-selection.mjs';
test('typing filters the site list and arrow/Enter chooses the master ID rather than free text',async()=>{
 const source=fs.readFileSync(new URL('../src/door-combobox.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
 const {code}=await transformWithOxc(source,'door-combobox.jsx',{jsx:{runtime:'classic'}});
 const state=[];let cursor=0,value='';const scope={React,ChevronDown:()=>null,searchSiteDoors,doorLabel,exactTypedOption,useId:()=> 'door-test',useRef:()=>({current:{focus(){},setCustomValidity(){},querySelector(){return null}}}),useEffect:()=>{},useState:initial=>{const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],next=>{state[i]=typeof next==='function'?next(state[i]):next}];}};
 const Component=new Function(...Object.keys(scope),code+';return DoorCombobox;')(...Object.values(scope));
 const records=[{id:'s2',door:'S2',kind:'vehicle',site:'Dhoptala OC'},{id:'s12',door:'S12',kind:'vehicle',site:'Dhoptala OB'},{id:'v1',door:'V1',kind:'vehicle',site:'Dhoptala OC'},{id:'other',door:'S99',kind:'vehicle',site:'Sasti OC'}];
 const render=(location='Dhoptala OC')=>{cursor=0;return Component({records,kind:'vehicle',location,value,onSelect:id=>{value=id}})};
 const find=(node,predicate)=>{if(!React.isValidElement(node))return [];return [...(predicate(node)?[node]:[]),...React.Children.toArray(node.props.children).flatMap(child=>find(child,predicate))];};
 let tree=render();find(tree,n=>n.type==='input')[0].props.onChange({target:{value:'s'}});tree=render();
 assert.deepEqual(find(tree,n=>n.props.role==='option').map(n=>n.props.children.props.children),['S2','S12']);
 find(tree,n=>n.type==='input')[0].props.onKeyDown({key:'ArrowDown',preventDefault(){}});tree=render();find(tree,n=>n.type==='input')[0].props.onKeyDown({key:'Enter',preventDefault(){}});assert.equal(value,'s2');
 assert.equal(find(render(),n=>n.type==='input')[0].props.value,'S2');
 value='';tree=render();find(tree,n=>n.type==='input')[0].props.onChange({target:{value:'1'}});tree=render();const exactEnter={key:'Enter',currentTarget:{dataset:{}},preventDefault(){this.defaultPrevented=true}};find(tree,n=>n.type==='input')[0].props.onKeyDown(exactEnter);assert.equal(value,'v1');assert.equal(exactEnter.currentTarget.dataset.enterCommitted,'true');
 assert.equal(find(render(''),n=>n.type==='input')[0].props.disabled,true);
});

// The button asked for a small letter "d" (/d/) instead of a digit (/\d/) from 2 Nov to 23 Nov 2026,
// so "V9999" never offered the pairing dialog and "dozer" (no number at all) did.
test('a typed door with a number and no match offers to map it to a Pulse record',async()=>{
 const source=fs.readFileSync(new URL('../src/door-combobox.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
 const {code}=await transformWithOxc(source,'door-combobox.jsx',{jsx:{runtime:'classic'}});
 const state=[];let cursor=0;const asked=[];const scope={React,ChevronDown:()=>null,searchSiteDoors,doorLabel,exactTypedOption,useId:()=> 'door-map',useRef:()=>({current:{focus(){},setCustomValidity(){},querySelector(){return null}}}),useEffect:()=>{},useState:initial=>{const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],next=>{state[i]=typeof next==='function'?next(state[i]):next}];}};
 const Component=new Function(...Object.keys(scope),code+';return DoorCombobox;')(...Object.values(scope));
 const records=[{id:'v1',door:'V1',kind:'vehicle',site:'Dhoptala OC'}];
 const render=(onUnmatched=written=>asked.push(written))=>{cursor=0;return Component({records,kind:'vehicle',location:'Dhoptala OC',value:'',onSelect(){},onUnmatched})};
 const find=(node,predicate)=>{if(!React.isValidElement(node))return [];return [...(predicate(node)?[node]:[]),...React.Children.toArray(node.props.children).flatMap(child=>find(child,predicate))];};
 const type=value=>{find(render(),n=>n.type==='input')[0].props.onChange({target:{value}});return find(render(),n=>n.props.className==='equipment-combobox-map');};
 const offered=type('V9999');
 assert.equal(offered.length,1,'a number, no match: offer the pairing');
 offered[0].props.onClick();assert.deepEqual(asked,['V9999']);
 assert.equal(type('dozer').length,0,'no number written, nothing to pair');
 assert.equal(type('V').length,0);
 assert.equal(type('V1').length,0,'a real door at the site needs no pairing');
 find(render(null),n=>n.type==='input')[0].props.onChange({target:{value:'V9999'}});
 assert.equal(find(render(null),n=>n.props.className==='equipment-combobox-map').length,0,'only where the form can pair');
});

// E51 moved on 10 December and was accepted on 11 December. Exercise the actual selector.
test('E51 selector uses entry date at both sites despite later approval',async()=>{
 const source=fs.readFileSync(new URL('../src/door-combobox.jsx',import.meta.url),'utf8').replace(/^import .*;\r?\n/gm,'').replace('export default function','function');
 const {code}=await transformWithOxc(source,'door-combobox.jsx',{jsx:{runtime:'classic'}});
 const state=[];let cursor=0;
 const scope={React,ChevronDown:()=>null,searchSiteDoors,doorLabel,exactTypedOption,assetForSiteOnDate,useId:()=> 'dated-door',useRef:()=>({current:{focus(){},setCustomValidity(){},querySelector(){return null}}}),useEffect:()=>{},useState:initial=>{const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],next=>{state[i]=typeof next==='function'?next(state[i]):next}];}};
 const Component=new Function(...Object.keys(scope),code+';return DoorCombobox;')(...Object.values(scope));
 const records=[{id:'51',door:'E51- MH34BZ5365',kind:'vehicle',site:'Sasti OC',transferHistory:[{equipmentMasterId:'51',source:'Gauri Pauni OC (2nd)',destination:'Sasti OC',transferDate:'2026-12-10',status:'Completed',sourceApprovedAt:'2026-12-11T10:00:00+05:30',destinationAcceptedAt:'2026-12-11T11:20:28+05:30'}]}];
 const find=(node,predicate)=>!React.isValidElement(node)?[]:[...(predicate(node)?[node]:[]),...React.Children.toArray(node.props.children).flatMap(child=>find(child,predicate))];
 const offered=(location,bookDate)=>{state.length=0;const render=()=>{cursor=0;return Component({records,kind:'vehicle',location,bookDate,value:'',onSelect(){}})};find(render(),n=>n.type==='input')[0].props.onFocus();return find(render(),n=>n.props.role==='option').map(n=>n.props.children.props.children);};
 for(const status of ['Completed','Awaiting source approval','Awaiting destination MIS verification','Awaiting destination PM acceptance']){
 records[0].site=status==='Completed'?'Sasti OC':'Gauri Pauni OC (2nd)';records[0].transferHistory[0].status=status;
 for(let d=1;d<=10;d++)assert.deepEqual(offered('Gauri Pauni OC (2nd)','2026-12-'+String(d).padStart(2,'0')),['E51- MH34BZ5365']);
 assert.deepEqual(offered('Gauri Pauni OC (2nd)','2026-12-11'),[]);
 assert.deepEqual(offered('Sasti OC','2026-12-09'),[]);
 for(const date of ['2026-12-10','2026-12-11','2027-01-01'])assert.deepEqual(offered('Sasti OC',date),['E51- MH34BZ5365']);
 }
});

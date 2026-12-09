// Two cards of one vehicle in one shift (owner, 7 Dec 2026, Sl. No. 7; shared/shift-card-order.mjs): both cards are
// shown side by side with what was entered or scanned, the user gives each its number (first, second) and saves.
// Close batch waits for it when the system cannot be sure of the order by itself.
import React,{useState} from 'react';
import './shift-card-order.css';
import {orderJoins} from '../shared/shift-card-order.mjs';

const shown=value=>value===null||value===undefined||value===''?'—':String(value);
const ROWS=[['Book number','bookNo'],['Trip card no.','cardNo'],['Driver ID','driverId'],['Driver','driverName'],['Opening HMR','openingHmr'],['Closing HMR','closingHmr'],['Opening KMR','openingKmr'],['Closing KMR','closingKmr'],['First trip time','firstTime'],['Last trip time','lastTime'],['Trips','trips'],['Entered by','source']];
const when=value=>{const date=new Date(value);return Number.isNaN(date.getTime())?'':date.toLocaleString('en-IN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});};

function Group({group,stops,disabled,onSave}){
 // numbers[card id] = the number chosen; it starts from the order marked, or the order worked out from the trip times.
 const [numbers,setNumbers]=useState(()=>Object.fromEntries(group.cards.map((card,index)=>[card.id,group.marked||group.suggested?index+1:''])));
 const count=group.cards.length,chosen=group.cards.map(card=>Number(numbers[card.id])||0);
 const complete=chosen.every(Boolean)&&new Set(chosen).size===count;
 const ordered=complete?[...group.cards].sort((a,b)=>numbers[a.id]-numbers[b.id]):null;
 const joins=ordered?orderJoins(ordered):null;
 const changed=!group.marked||group.cards.some((card,index)=>Number(numbers[card.id])!==index+1);
 const unsaved=group.marked&&changed;
 // The order the trip times give, when it is not the order now chosen and the readings meet in it.
 const tripCards=group.tripOrder?group.tripOrder.map(id=>group.cards.find(card=>card.id===id)).filter(Boolean):null;
 const hint=tripCards&&tripCards.length===count&&(!ordered||tripCards.some((card,index)=>ordered[index].id!==card.id))&&orderJoins(tripCards)?tripCards:null;
 const state=unsaved?'Marked · unsaved change, not saved yet':group.marked?'Marked':group.needsOrder?(stops?'To be marked before Close batch':'Not marked'):'Order taken from the trip times';
 return <div className={'shift-card-order-group'+(group.needsOrder?' shift-card-order-open':'')}>
  <h3>{group.door||'Machine '+group.assetId} · {count} cards <span>{state}</span></h3>
  <div className="logbook-table-wrap"><table className="logbook-table shift-card-order-table">
   <thead><tr><th>Check against the cards</th>{group.cards.map(card=><th key={card.id}>{card.bookNo}</th>)}</tr></thead>
   <tbody>
    {ROWS.slice(1).map(([label,key])=><tr key={key}><th scope="row">{label}</th>{group.cards.map(card=><td key={card.id}>{shown(card[key])}</td>)}</tr>)}
    <tr className="shift-card-order-pick"><th scope="row">Number in this shift *</th>{group.cards.map(card=><td key={card.id}><select aria-label={'Number of '+card.bookNo} value={numbers[card.id]} disabled={disabled} onChange={event=>{const picked=event.target.value?Number(event.target.value):'';setNumbers(current=>{const next={...current,[card.id]:picked};const other=picked?group.cards.find(item=>item.id!==card.id&&Number(current[item.id])===picked):null;if(other)next[other.id]=current[card.id]||'';else if(picked&&count===2){const rest=group.cards.find(item=>item.id!==card.id);if(rest&&!(Number(current[rest.id])>0&&Number(current[rest.id])!==picked))next[rest.id]=3-picked;}return next;});}}><option value="">Choose</option>{group.cards.map((_,index)=><option key={index} value={index+1}>{index===0?'Number one (first)':index===1?'Number two (second)':'Number '+(index+1)}</option>)}</select></td>)}</tr>
   </tbody>
  </table></div>
  {!complete&&<p role="status">Give every card its own number.</p>}
  {complete&&!changed&&!disabled&&<p role="status">This is the saved order. Change a number to enable Save.</p>}
  {complete&&joins&&<p className="shift-card-order-ok" role="status">In this order the closing readings of each card meet the opening readings of the next.</p>}
  {complete&&joins===false&&<p className="shift-card-order-warn" role="alert">In this order the closing readings of one card do not meet the opening readings of the next. Check the readings against the cards; the order can still be saved, and a reading is corrected on its own card.</p>}
  {hint&&!disabled&&<p className="shift-card-order-hint" role="status">The trip times and readings fit this order: {hint.map(card=>card.bookNo).join(' first, then ')}. <button type="button" onClick={()=>setNumbers(Object.fromEntries(hint.map((card,index)=>[card.id,index+1])))}>Use that order</button></p>}
  {group.marked&&group.cards[0].markedBy&&<p className="shift-card-order-by">Marked by {group.cards[0].markedBy}{when(group.cards[0].markedAt)?' on '+when(group.cards[0].markedAt):''}.</p>}
  {!disabled&&<button type="button" className="vlb-approval-primary" disabled={!complete||!changed} onClick={()=>onSave(group.assetId,ordered.map(card=>({id:card.id,revision:card.revision})))}>{group.marked?'Save changed order':'Submit number one and number two'}</button>}
 </div>;
}

export default function ShiftCardOrder({order,disabled=false,onSave}){
 const groups=order?.groups||[];
 if(!groups.length)return null;
 const open=groups.filter(group=>group.needsOrder).length;
 return <section className="logbook-section shift-card-order" aria-label="Two cards of one vehicle">
  <div className="logbook-section-title"><h2>Two cards of one vehicle</h2><span>{open?open+' to be marked':'All marked'}</span></div>
  <p>These vehicles have more than one card in this shift. Check both cards and mark which was first and which was second{order.stops?'; Close batch waits for it':''}.</p>
  {groups.map(group=><Group key={group.assetId+'|'+group.cards.map(card=>card.id+':'+card.revision).join(',')} group={group} stops={order.stops} disabled={disabled} onSave={onSave}/>)}
 </section>;
}

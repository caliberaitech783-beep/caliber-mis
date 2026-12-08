// Openings a manual screen fills from the previous closing of the card's machine (src/previous-readings.jsx).
// An opening MIS filled belongs to the machine, date and shift it was read for: when another door number (or date or
// shift) is chosen, an opening the user has not changed follows the new machine's previous closing, and is emptied
// when that machine has none. An opening the user typed is theirs and is left alone.
const blank=value=>value===null||value===undefined||String(value).trim()==='';
const same=(a,b)=>!blank(a)&&!blank(b)&&Number.isFinite(Number(a))&&Math.round(Number(a)*1000)===Math.round(Number(b)*1000);

// previous: {openingHmr:{value}} of the new answer; values: the form; filled: {field:value} written for the last answer.
// machineChanged with fields (the screen's opening fields): the card is now of another machine, so every opening is
// replaced, a typed one too: a reading of the first machine is never left on the second (8 Dec 2026).
// Answers {write:{field:value}, filled:{field:value}}.
export function openingFills(previous={},values={},filled={},{machineChanged=false,fields=[]}={}){
 const write={},next={};
 for(const field of new Set([...Object.keys(filled||{}),...Object.keys(previous||{}),...(machineChanged?fields:[])])){
  const own=values?.[field];
  if(!machineChanged&&!blank(own)&&!same(own,filled?.[field]))continue;
  const value=blank(previous?.[field]?.value)?'':String(previous[field].value);
  if(value!==(blank(own)?'':String(own)))write[field]=value;
  if(value!=='')next[field]=value;
 }
 return {write,filled:next};
}

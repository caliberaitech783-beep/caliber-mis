// One person, one ELB card (owner, 4 Dec 2026: "One card per person").
//
// A Present on a machine comes from a card in that person's own name. When two operators share a machine in a shift, the
// first operator's ELB runs up to the handover HMR and the second operator gets a relief card ("Add relief card", the
// workflow docs/PROJECT_WORKFLOW.md already gave), from the handover HMR to the closing HMR, with its own book number.
//
// The "Second operator" field (a second person on someone else's card, 5 Nov 2026) is closed for new entries. An old card
// that already holds a second operator keeps him when it is saved again (his handover reading may be corrected, or he may
// be taken off), so no saved attendance changes on its own; his line names the card it came from until it is converted.
const text=value=>value==null?'':String(value).trim();
const hours=value=>Number.isFinite(Number(value))?Number(value).toFixed(2):'';

export const RELIEF_CARD_HINT='Two operators in this shift? Save this ELB for the first operator up to the handover HMR, then press Add relief card on the saved machine for the second operator.';
const ISSUE='One person, one ELB card: a second operator cannot be added to this ELB. Save it for the first operator up to the handover HMR, then press Add relief card for the second operator.';

// '' when the entry may be saved. `saved`: the operatorSplit the machine's saved card holds (null for a new card).
export function secondOperatorEntryIssue({secondOperatorId,handoverHmr,additionalCard=false,saved=null}={}){
 const second=text(secondOperatorId);
 if(!second&&!text(handoverHmr))return '';
 if(additionalCard||!second||!text(saved?.secondOperatorId)||text(saved.secondOperatorId)!==second)return ISSUE;
 return '';
}

export function secondOperatorOf(data={}){
 const split=data?.operatorSplit;
 if(!split||!text(split.secondOperatorId))return null;
 return {id:text(split.secondOperatorId),name:text(split.secondOperatorName),caliberId:text(split.secondOperatorCaliberId),handoverHmr:split.handoverHmr,firstHours:split.firstHours,secondHours:split.secondHours};
}

// The Operator column of a card: both names when an old card holds a second operator.
export function cardOperatorsLabel(data={}){
 const second=secondOperatorOf(data),first=text(data?.employeeName);
 if(!second)return first;
 return [first,(second.name||second.caliberId||'Second operator')+' (second operator)'].filter(Boolean).join(' + ');
}

// The saved card's values of an old second operator (Saved ELB values); [] for a card of one person.
export function secondOperatorFields(data={}){
 const second=secondOperatorOf(data);
 if(!second)return [];
 const each=hours(second.firstHours)&&hours(second.secondHours)?'First operator '+hours(second.firstHours)+' h · Second operator '+hours(second.secondHours)+' h':'';
 return [
  ['Second operator (old entry)',[second.name,second.caliberId].filter(Boolean).join(' · ')],
  ['Handover HMR',second.handoverHmr],
  ['Hours each',each],
 ];
}

// The conversion of the old cards (owner, 5 Dec 2026; server/rules/second-operator-conversion.mjs). The old card names its
// relief card and what it held before; the relief card names the card it came from. [] for any other card.
const stamp=({at,by}={})=>{
 const time=new Date(at);
 const when=text(at)&&!Number.isNaN(time.getTime())?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(time)+' IST':'';
 return [when,text(by)?'by '+text(by):''].filter(Boolean).join(' ');
};
export function conversionFields(data={}){
 const done=data?.secondOperatorConversion;
 if(!done)return [];
 if(done.from)return [['Relief card of',text(done.from.bookNo)+(text(done.from.firstOperator)?' (first operator '+text(done.from.firstOperator)+')':'')],['Converted',stamp(done)]];
 const was=done.previous||{},second=was.operatorSplit||{};
 return [
  ['Relief card (second operator)',[done.relief?.bookNo,second.secondOperatorName,second.secondOperatorCaliberId].map(text).filter(Boolean).join(' · ')],
  ['Before conversion',['Closing HMR '+text(was.closingHmr),hours(was.totalWorkingHmr)?hours(was.totalWorkingHmr)+' h on this card, with the second operator from HMR '+text(second.handoverHmr):''].filter(Boolean).join(' · ')],
  ['Converted',stamp(done)],
 ];
}

// The Duty note of a Present that comes from someone else's card: the card and its first operator.
export function secondOperatorNote({book,employeeName}={}){
 if(!text(book))return 'Second operator on another person\'s ELB';
 return 'Second operator on '+text(book)+(text(employeeName)?' (first operator '+text(employeeName)+')':'');
}

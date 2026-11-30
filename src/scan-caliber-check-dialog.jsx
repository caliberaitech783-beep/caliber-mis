import React,{useEffect,useRef} from 'react';
// The pop-up the batch review opens for a card whose Caliber ID the scan held (src/scan-caliber-prompt.mjs).
// line: the reason in one line (src/scan-field-review.mjs caliberHoldMessage). "Check the paper card" closes it and
// puts the cursor in the card's Caliber ID box; the card stays without a driver until a person chooses one.
export default function ScanCaliberCheckDialog({card,line,kind='vehicle',onCheck,onClose}){
 const dialog=useRef(null);
 useEffect(()=>{const node=dialog.current;if(node&&!node.open)node.showModal?.();return()=>node?.close?.()},[]);
 const who=kind==='vehicle'?'driver':'operator';
 return <dialog ref={dialog} className="scan-caliber-dialog" aria-labelledby="scan-caliber-title" onCancel={event=>{event.preventDefault();onClose()}}>
  <h2 id="scan-caliber-title">Check the Caliber ID on the paper card</h2>
  <p className="scan-caliber-card">Card {card.ordinal}{card.draft?.doorText?' · '+card.draft.doorText:''}{card.filename?' · '+card.filename:''}</p>
  <p role="alert" className="scan-caliber-line">{line}</p>
  <p>The scan did not put a {who} on this card. Look at the C.ID box{kind==='vehicle'?', the driver\'s name and the FORM A box':' and the operator\'s name'}, then type the right Caliber ID in the card's Caliber ID box. The card is saved only after a {who} is chosen.</p>
  <footer><button type="button" className="scan-caliber-check" onClick={onCheck}>Check the paper card</button></footer>
 </dialog>;
}

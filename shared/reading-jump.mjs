// The saved cards of a machine are the wrong ones, not the card in hand. Jayant OC, V793, 1 Dec 2026 (card FORM A
// 2453): the 30 Nov Shift II card closed at KMR 49104.2, the next two were saved from 99104.2 to 99279.2, and the card
// under review read 49279.2, the right figure. The panel offered "Use 99279.2 as opening", which would have copied the
// mistake, and no save could pass it. When one earlier card opens far from the card before it and this card continues
// from the figures before that jump, the screen says which saved card to correct and offers no button.
import {gapLimit,gapTolerance} from './meter-gap.mjs';

const number=value=>String(value??'').trim()!==''&&Number.isFinite(Number(value))?Number(value):null;
const units=value=>Math.round(value*1000);

// meter: 'Hmr' or 'Kmr'. cards: the machine's earlier cards, the latest first ({bookNo, readings}).
// Answers null, or {card, before, from, to}: `card` opened at `to` although `before` closed at `from`.
export function savedReadingJump({meter,opening,cards=[]}={}){
 const own=number(opening),latest=number(cards[0]?.readings?.['closing'+meter]),tolerance=units(gapTolerance(meter));
 if(own===null||latest===null||Math.abs(units(own)-units(latest))<=units(gapLimit(meter)))return null;
 for(let index=0;index+1<cards.length;index++){
  const to=number(cards[index].readings?.['opening'+meter]),from=number(cards[index+1].readings?.['closing'+meter]);
  if(to===null||from===null)return null;
  const jump=units(to)-units(from);
  if(Math.abs(jump)<=tolerance)continue;
  if(Math.abs(units(own)+jump-units(latest))>tolerance)return null;
  return {card:cards[index],before:cards[index+1],from,to};
 }
 return null;
}

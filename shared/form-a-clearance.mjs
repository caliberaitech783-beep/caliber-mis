import {aFormKeys,aFormLinks,aFormKeysOf,aFormNumbersAt,cardAFormKeys} from './a-form-master.mjs';
import {caliberNumber} from './caliber-id-check.mjs';
import {canonicalSiteName} from './site-location.mjs';

const text=value=>String(value??'').trim();
const number=value=>caliberNumber(value)||text(value).toUpperCase();
const sorted=values=>[...new Set(values)].sort();

// A clearance concerns this driver and FORM A relationship, not the card revision:
// changing trips, readings, remarks or master row order must not reopen it.
export function formAClearanceContext(masters,card){
 const links=aFormLinks(masters),site=canonicalSiteName(card.site),caliberId=number(card.caliberId);
 return {version:1,employeeId:text(card.employeeId),caliberId,site,date:text(card.date),kind:text(card.kind),
  form:sorted(aFormKeys(card.aFormNo)),
  ownForms:sorted(aFormKeysOf(links,site,caliberId)),
  boxOwners:sorted(aFormNumbersAt(links,site,cardAFormKeys(card.aFormNo)))};
}

// PostgreSQL JSONB does not preserve object-key order.
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'
 ?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
export const formAClearanceHolds=(clearance,context)=>Boolean(clearance?.context&&!clearance.withdrawnAt&&JSON.stringify(canonical(clearance.context))===JSON.stringify(canonical(context)));

// Old audit rows have no FORM A snapshot. Adopt a baseline once for November,
// only while the original correction/confirmation still belongs to this card.
// The adoption is stored separately from the original actor and action time.
export function canAdoptFormAClearance(history,card,source){
 if(!history||history.form_a_clearance||card.date<'2026-11-01'||card.date>'2026-11-30')return false;
 if(canonicalSiteName(history.site)!==canonicalSiteName(card.site)||history.book_date!==card.date)return false;
 if(source==='confirmation')return text(history.employee_id)===text(card.employeeId)
  &&number(history.caliber_id)===number(card.caliberId)
  &&JSON.stringify(sorted(aFormKeys(history.a_form)))===JSON.stringify(sorted(aFormKeys(card.aFormNo)));
 return text(history.id)===text(card.correctionId)&&text(history.new_employee_id)===text(card.employeeId)
  &&number(history.new_caliber_id)===number(card.caliberId);
}

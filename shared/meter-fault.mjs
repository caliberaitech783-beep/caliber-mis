// Meter fault approval (owner, 1 Dec 2026, R2). When a vehicle's HMR, KMR or both are genuinely not working, ONE OTP
// from ONE eligible approver lets that card through the meter checks for the meter(s) it names, and only for them:
// a working meter must still match (HMR) or stay within 2 km (KMR), and every other check (duplicates, overlaps,
// trip times, equipment) still applies. The approval is tied to the site, the vehicle, the book date and shift, the
// named meter(s) and the card's meter readings: changing any of them needs a new approval. A failed meter's readings
// may be left blank: they are unknown, never invented, and the hours or km that depend on them stay unknown.
// The approval is attached to the card by the server after the OTP is verified (server/routes/vlb-meter-fault.mjs);
// a value sent by the browser is never trusted.
import {canonicalSiteName} from './site-location.mjs';
import {REGION_DATA} from './region-scope.mjs';

export const FAULT_METERS=Object.freeze({Hmr:'HMR',Kmr:'KMR'});
// How long a verified approval can be used to save its card.
export const METER_FAULT_APPROVAL_HOURS=24;

// Who may approve (owner, 1 Dec 2026). Names are matched to their Pulse-II logins in Users & employees; a name that
// matches no login, or more than one, approves nothing until it is put right there. The PM of the card's site
// (the same PM list as vehicle transfers) may approve too.
export const METER_FAULT_APPROVERS=Object.freeze([
 {scope:'ALL',names:['Manish Chadda','Mohit Chadda','Rahul Chadda','Ashish Thakur']},
 {scope:'NCL',names:['Hemant Raju','Gulnawaz','Arun Soni','Ranjit Das']},
 {scope:'WCL',names:['Amit Sharma','Chandan Tiwari']},
]);

const nameKey=value=>String(value??'').toLowerCase().replace(/[^a-z]/g,'');
// The NCL / WCL region of a site (shared/region-scope.mjs: Jayant and Dudhichua are NCL, the other sites WCL).
export function siteRegionCode(site){
 const key=canonicalSiteName(site);
 return REGION_DATA.find(region=>region.sites.some(one=>canonicalSiteName(one)===key))?.code||'';
}
// users: Users & employees record_data rows. Returns [{name, login, group}] of the named approvers for this site, plus
// `unmapped`: the names that match no login or several.
export function namedApprovers(users,site){
 const region=siteRegionCode(site),byName=new Map();
 for(const user of users||[]){
  const login=String(user?.login||'').trim().toLowerCase();if(!login)continue;
  for(const field of ['employee','name','fullName','displayName']){const key=nameKey(user[field]);if(!key)continue;if(!byName.has(key))byName.set(key,new Set());byName.get(key).add(login);}
 }
 const approvers=[],unmapped=[];
 for(const group of METER_FAULT_APPROVERS){
  if(group.scope!=='ALL'&&group.scope!==region)continue;
  for(const name of group.names){
   const logins=[...(byName.get(nameKey(name))||[])];
   if(logins.length===1)approvers.push({name,login:logins[0],group:group.scope==='ALL'?'Both NCL and WCL':group.scope+' only'});
   else unmapped.push(name);
  }
 }
 return {approvers,unmapped};
}

// The meters ('Hmr', 'Kmr') whose checks an approved fault waives on this card.
export function waivedMeters(data){
 const approval=data?.meterFaultApproval;
 if(!approval||!approval.id||!approval.verifiedAt||!Array.isArray(approval.meters))return new Set();
 return new Set(approval.meters.filter(meter=>Object.hasOwn(FAULT_METERS,meter)));
}

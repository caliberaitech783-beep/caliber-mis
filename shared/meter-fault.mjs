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

export const FAULT_METERS=Object.freeze({Hmr:'HMR',Kmr:'KMR',CompressorHmr:'Compressor HMR',MachineHmr:'Machine HMR'});
export const FAULT_METERS_BY_BOOK=Object.freeze({vehicle:['Hmr','Kmr'],lmv:['Hmr','Kmr'],equipment:['Hmr'],dlb:['CompressorHmr','MachineHmr']});
// How long a verified approval can be used to save its card.
export const METER_FAULT_APPROVAL_HOURS=24;
// LMV only: one approved Equipment Master door and its named meter(s) stay approved for 30 days.
export const LMV_METER_FAULT_APPROVAL_DAYS=30;

// Who may approve (owner, 1 Dec 2026). A person is named by name, matched to one Pulse-II login in Users & employees,
// or, where the owner gave it, by the login itself (owner, 1 Dec 2026: Hemanth, Gulnawaz and Ranjit are spelled
// differently there; Vivek and Rohit added for WCL). A name that matches no login or several, or a login that is not in
// Users & employees, approves nothing until it is put right. The PM of the card's site (the vehicle-transfer PM list)
// may approve too; owner, 1 Dec 2026: that list may include people of the other region.
export const METER_FAULT_APPROVERS=Object.freeze([
 {scope:'ALL',names:['Manish Chadda','Mohit Chadda','Rahul Chadda','Ashish Thakur']},
 {scope:'NCL',names:[{name:'Hemant Raju',login:'hemanth'},{name:'Gulnawaz',login:'gulnawaz'},'Arun Soni',{name:'Ranjit Das',login:'ranjitkumardas'}]},
 {scope:'WCL',names:['Amit Sharma','Chandan Tiwari',{name:'Vivek',login:'vivek'},{name:'Rohit Singh Parihar',login:'rohit'}]},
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
 const region=siteRegionCode(site),byName=new Map(),logins=new Set();
 for(const user of users||[]){
  const login=String(user?.login||'').trim().toLowerCase();if(!login)continue;
  logins.add(login);
  for(const field of ['employee','name','fullName','displayName']){const key=nameKey(user[field]);if(!key)continue;if(!byName.has(key))byName.set(key,new Set());byName.get(key).add(login);}
 }
 const approvers=[],unmapped=[];
 for(const group of METER_FAULT_APPROVERS){
  if(group.scope!=='ALL'&&group.scope!==region)continue;
  const label=group.scope==='ALL'?'Both NCL and WCL':group.scope+' only';
  for(const entry of group.names){
   const name=typeof entry==='string'?entry:entry.name,fixed=typeof entry==='string'?'':String(entry.login).toLowerCase();
   const found=fixed?(logins.has(fixed)?[fixed]:[]):[...(byName.get(nameKey(name))||[])];
   if(found.length===1&&!approvers.some(row=>row.login===found[0]))approvers.push({name,login:found[0],group:label});
   else if(found.length!==1)unmapped.push(name);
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

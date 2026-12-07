// A standalone "Present — 0 trips" does not make a person a driver or operator (owner, 7 Dec 2026). CMPL6219, a Parking
// Helper of Jayant OC, stayed Driver / Operator with A on all of November because of one such entry on 21 Nov, which the
// day itself already ignored, so HR Pulse's locked P days never reached him.
import test from 'node:test';
import assert from 'node:assert/strict';
import {buildRoster,presenceMakesDriver,STAFF,DRIVER} from '../shared/final-roster.mjs';

process.env.FINAL_ROSTER_PRESENT_UNTIL='off';
const november=Array.from({length:30},(_,i)=>`2026-11-${String(i+1).padStart(2,'0')}`);
const zero={flag:'zero',caliberCode:'CMLL6219',date:'2026-11-21',site:'Jayant OC',recordedBy:'sitehr'};
const roster=extra=>buildRoster({site:'Jayant OC',month:'2026-11',today:'2026-12-07',locked:new Set(november),
 people:[{number:'6219',name:'RAJESH PRASAD BAIS',designation:'PARKING HELPER'}],
 finalAttendance:[{caliberCode:'CMPL6219',date:'2026-11-20',status:'P'},{caliberCode:'CMPL6219',date:'2026-11-21',status:'P'}],...extra});

test('which presence lines make a driver or operator',()=>{
 assert.equal(presenceMakesDriver(zero),false,'a standalone Present — 0 trips');
 assert.equal(presenceMakesDriver({...zero,logBooks:['VLB'],books:'CAL/VLB/001'}),true,'a zero-trip line tied to a saved card');
 assert.equal(presenceMakesDriver({...zero,reason:'Marked present in HR Pulse'}),true,'HR Pulse OTP present');
});

test('a standalone Present — 0 trips leaves other staff in Roster 2',()=>{
 const person=roster({presence:[zero]}).people.find(p=>p.number==='6219');
 assert.equal(person.category,STAFF);
 assert.equal(person.days['2026-11-20'].mark,'P','the day HR Pulse locked as P');
 assert.equal(person.days['2026-11-21'].mark,'P','the day of the 0-trip entry follows HR Pulse too');
});

test('a card still makes a driver, and so does a line of someone not in the Employee Master',()=>{
 const card=roster({presence:[{...zero,logBooks:['VLB'],books:'CAL/VLB/001'}]}).people.find(p=>p.number==='6219');
 assert.equal(card.category,DRIVER);
 const unknown=buildRoster({site:'Jayant OC',month:'2026-11',today:'2026-12-07',locked:new Set(november),people:[],
  presence:[{...zero,caliberCode:'CMLL7777'}]}).people.find(p=>p.number==='7777');
 assert.equal(unknown?.category,DRIVER,'no designation to judge: listed as before');
});

// Owner, 7 Dec 2026 ("MIS Discussion Points & Solutions", Sl. No. 4): "GAP: L to UL, and UL to L."
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tripRunGap,interTripGap} from '../shared/trip-card-rules.mjs';

test('both gaps of a trip: loading to unloading, and the previous unloading to this loading',()=>{
 const trips=[{loadingTime:'04:03',unloadingTime:'04:15'},{loadingTime:'04:34',unloadingTime:'04:50'}];
 assert.equal(tripRunGap(trips[0]),12);assert.equal(interTripGap(trips,0),null);
 assert.equal(tripRunGap(trips[1]),16);assert.equal(interTripGap(trips,1),19);
 // Gauri Pauni: 4:3 - 4:15 read as 4:34 - 4:15 shows at once as a trip of almost a day
 assert.equal(tripRunGap({loadingTime:'04:34',unloadingTime:'04:15'}),1421);
 // Dudhichua West V446: loading 8:2 read as 08:28, after the unloading at 08:17
 assert.equal(tripRunGap({loadingTime:'08:28',unloadingTime:'08:17'}),1429);
 assert.equal(tripRunGap({loadingTime:'23:50:00',unloadingTime:'00:10:00'}),20,'across midnight counts forward');
 assert.equal(tripRunGap({loadingTime:'12:30',unloadingTime:''}),null);assert.equal(tripRunGap({loadingTime:'',unloadingTime:'12:30'}),null);assert.equal(tripRunGap(null),null);
});

test('the manual forms and the scan review show both gaps',()=>{
 const read=file=>readFileSync(new URL('../src/'+file,import.meta.url),'utf8');
 for(const file of ['log-book-form.jsx','vlb-manual-form.jsx']){
  const source=read(file);
  assert.match(source,/GAP L→UL \(min\)<\/th><th[^>]*>GAP UL→L \(min\)<\/th>/,file);
  // 29 Dec 2026: the manual form may add the vehicle's breakdown minutes under the gap, inside the same cell.
  assert.match(source,/<td>\{display\(tripRunGap\(row\)\)\}<\/td><td>\{display\(interTripGap\(form\.trips,index\)\)\}(\{gapBd\(index\)>0&&<small[^\n]{0,400}?<\/small>\})?<\/td>/,file);
 }
 assert.match(read('bulk-card-scanning.jsx'),/GAP L→UL \/ UL→L \(min\)<\/span><output>\{tripRunGap\(r\)\?\?'—'\} \/ \{interTripGap\(draft\.trips,i\)\?\?'—'\}<\/output>/);
});

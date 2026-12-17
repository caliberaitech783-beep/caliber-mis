// Site Sheet vs Trip Card for a login of some sites (owner, 17 Dec 2026, "Yes, show them"): POST
// /api/reports/manpower/attendance-sheet/duties reads the register as for every site, so a sheet person's duty at a site
// the login does not have is purple (another site), not orange (no trip card). That answer is taken in here, never sent as
// it is, and cut to the login (limitSheetAnswerToLogin, shared/site-sheet-cut.mjs) before it goes to the browser.
// A refusal of the read (status + json) goes out unchanged; a body that is not the answer fails the request.
// res, next: the request's own; cut: sheetCut(site, ids); allowed(site): the login may see that site.
import {limitSheetAnswerToLogin} from '../../shared/site-sheet-cut.mjs';

export function sheetLoginCut(res,next,cut,allowed){
 let timing='';
 const capture={
  set(name,value){if(name==='Server-Timing')timing=value;return capture;},
  type(){return capture;},
  status(code){return {json:body=>res.status(code).json(body)};},
  send(body){
   let answer;
   try{answer=limitSheetAnswerToLogin(JSON.parse(body),cut,allowed);}catch(error){return next(error);}
   if(timing)res.set('Server-Timing',timing);
   res.set('Cache-Control','private, no-store').json(answer);
  }};
 return capture;
}

// "Month of this sheet" (owner, 6 Dec 2026). A site sheet whose date headings are only the day numbers 1 … 30 names no
// month anywhere (Gauri Pauni's: SL.NO | EMP ID | NAME | DESIGNATION | 1 | 2 … 30). Such a file was refused and the site
// had to retype thirty headings as full dates. Now the three pages that take an attendance Excel (Site Sheet vs Trip
// Card, Attendance Sheet Mismatch and Trip Card vs Bio-punch) show this box under the upload when readAttendanceFile
// refuses the file with DAY_NUMBERS_CODE, and read the days as the month chosen here.
// Pulse-II never guesses the month: no month is chosen for the user, and nothing is read until the button is pressed.
// The box stays after the read, so a month chosen wrongly is changed in one press, without choosing the file again.
import React,{useEffect,useState} from 'react';
import {monthWords} from '../shared/attendance-sheet-check.mjs';
import {sheetMonthChoices} from './attendance-sheet-run.mjs';

// fileName: the file the question is about. month: the month it was last read as ('' = not read yet).
// done: that read gave a sheet. busy: the file is being read. disabled: a check is running. onRead(month).
export default function SheetMonthAsk({fileName='',month='',done=false,busy=false,disabled=false,onRead}){
 const [chosen,setChosen]=useState(month);
 useEffect(()=>{setChosen(month);},[fileName,month]);
 const months=sheetMonthChoices(),words=monthWords(chosen),same=done&&chosen===month;
 return <div className="asc-month" role="group" aria-label="Month of this sheet">
  <p><b>Which month is this sheet?</b> Its date headings are only day numbers (1, 2, 3 …), so the file does not say the month, and Pulse-II does not guess it. Choose the month; the days are then read as dates of that month.</p>
  <label>Month of this sheet<select value={chosen} disabled={busy||disabled} onChange={event=>setChosen(event.target.value)}>
   <option value="">Select the month</option>{months.map(m=><option key={m} value={m}>{monthWords(m)}</option>)}
  </select></label>
  <button type="button" className="asc-run" disabled={!chosen||busy||disabled||same} onClick={()=>onRead(chosen)}>{busy?'Reading the file…':!chosen?'Select the month first':same?'Read as '+words:'Read the days as '+words}</button>
  {same&&<p className="asc-hint">Read as {words}. For another month, choose it here and press the button: the file need not be chosen again.</p>}
 </div>;
}

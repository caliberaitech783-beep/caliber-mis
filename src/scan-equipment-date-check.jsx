import React,{useState} from 'react';
export default function ScanEquipmentDateCheck({token}){
 const [location,setLocation]=useState(''),[bookDate,setBookDate]=useState(''),[doorText,setDoorText]=useState('');
 const [result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function check(event){event.preventDefault();setBusy(true);setError('');setResult(null);try{
  const query=new URLSearchParams({location,bookDate,doorText});
  const response=await fetch('/api/scan-batches/equipment-assignment-check?'+query,{headers:{Authorization:'Bearer '+token},cache:'no-store'});
  const data=await response.json();if(!response.ok)throw Error(data.error||'Equipment check could not run.');setResult(data);
 }catch(error){setError(error.message);}finally{setBusy(false);}}
 return <details className="diagnostics-card"><summary>Check scanned equipment by entry date</summary>
  <p>Read-only check using the scan review rules. No card, draft or entry is saved or changed.</p>
  <form onSubmit={check}><label>Site<input required aria-label="Assignment check site" value={location} onChange={e=>{setLocation(e.target.value);setResult(null);}}/></label>{' '}
   <label>Book date<input required type="date" aria-label="Assignment check book date" value={bookDate} onChange={e=>{setBookDate(e.target.value);setResult(null);}}/></label>{' '}
   <label>Door number<input required aria-label="Assignment check door number" value={doorText} onChange={e=>{setDoorText(e.target.value);setResult(null);}}/></label>{' '}
   <button disabled={busy} type="submit">{busy?'Checking assignment…':'Check scan assignment'}</button></form>
  {error&&<p role="alert">{error}</p>}{result&&<div role="status"><strong>{result.eligible?'Eligible for scan review':'Equipment needs review'}</strong><p>{result.doorText} · {result.location} · {result.bookDate}</p><p>Entry-date validation: {result.entryValidation?.eligible?'Allowed':result.entryValidation?.message||'Needs checking'}</p>{result.hoursChecked&&<><p>BD hours: {result.hours.every(row=>row.eligible)?'Passed':'Needs checking'} ({result.hours.length} shifts checked)</p>{result.hours.map((row,i)=><p key={'hours-'+i}>{row.shift}: {row.eligible?'Allowed - BD hours '+row.breakdownHours:row.error}</p>)}</>}{result.issues.map((issue,i)=><p key={i}>{issue.message}</p>)}</div>}
 </details>;
}

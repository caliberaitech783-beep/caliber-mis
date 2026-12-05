import React from 'react';

export default function BreakdownHoursField({pulse,loading=false,error='',ready=false,manualValue='',savedValue,shiftHours,disabled=false,readOnly=false,invalid=false,onChange}){
 const pulseValue=pulse?.breakdownHours;
 const available=pulseValue!==null&&pulseValue!==undefined&&pulseValue!==''&&Number.isFinite(Number(pulseValue));
 const fallback=ready&&!loading&&!available&&Boolean(error||pulse);
 if(fallback&&!readOnly)return <><input aria-label="BD HRS" aria-invalid={invalid} type="number" min="0" max={shiftHours} step="0.001" value={manualValue??''} disabled={disabled} placeholder="Enter BD hours" onChange={event=>onChange(event.target.value)}/><small>Manual entry · Uptime unavailable</small></>;
 const value=available?pulseValue:readOnly?savedValue:undefined;
 // Answers from MIS's stored copy of Uptime's breakdown list say when Uptime was read; an old copy also says what may be missing.
 const asOf=available&&pulse?.pulseAsOf?new Date(pulse.pulseAsOf).toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}):'';
 const copyNote=available?(pulse?.warnings||[]).find(note=>/^Uptime could not be read since /.test(String(note))):'';
 return <><output aria-label="BD HRS">{value===null||value===undefined?'—':Number(value).toFixed(2)}</output><small>{available?(asOf?'From Uptime · as of '+asOf:'From Uptime'):loading?'Fetching from Uptime…':readOnly&&value!=null?'Saved BD hours':ready?'Waiting for Uptime':'Select equipment, date and shift'}</small>{copyNote&&<small className="scan-field-message">{copyNote}</small>}</>;
}

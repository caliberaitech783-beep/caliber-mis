import React,{useCallback,useEffect,useRef,useState} from 'react';
import ShiftLockMarks from './shift-lock-marks.jsx';

// A37 Shift wise report summary (owner, 27 Dec 2026): the people who get a site's message, imported from the team's
// filled Excel, and one Telegram channel per site. The Excel is read in the browser (its sheets go to the server as
// rows); the list is kept in the database, never in the code.
const stamp=value=>value?new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(value)).replace(/\//g,'-').replace(',',''):'';
const copy=async value=>{try{await navigator.clipboard.writeText(value);return true;}catch{return false;}};
const SHEETS=/site\s*heads?|hod|other\s*users?/i;

export async function readPeopleWorkbook(file,reader){
 const {default:readXlsxFile,readSheetNames}=reader||await import('read-excel-file');
 const sheets={};
 for(const name of await readSheetNames(file))if(SHEETS.test(name))sheets[name]=(await readXlsxFile(file,{sheet:name})).map(row=>row.map(cell=>cell===null||cell===undefined?'':String(cell)));
 return sheets;
}

export default function ShiftReportPeople({request,busy,setBusy,setError,setNotice,onOpenPage}){
 const [view,setView]=useState(null),[problems,setProblems]=useState([]),[setup,setSetup]=useState(null);
 const fileInput=useRef(null);
 const load=useCallback(()=>request('/shift-report').then(setView).catch(e=>setError(e.message)),[request,setError]);
 useEffect(()=>{void load();},[load]);
 // Back from Telegram after pressing a join link: read again, so the channel just joined says "Already joined".
 useEffect(()=>{const back=()=>{if(document.visibilityState==='visible')void load();};
  window.addEventListener('focus',back);document.addEventListener('visibilitychange',back);
  return ()=>{window.removeEventListener('focus',back);document.removeEventListener('visibilitychange',back);};},[load]);
 // While a site's code is shown, look every 4 seconds whether it has been posted in a channel.
 useEffect(()=>{
  if(!setup)return undefined;
  const started=Date.now(),timer=setInterval(()=>{
   if(Date.now()-started>setup.expiresInMinutes*60000){clearInterval(timer);setSetup(null);setError('The code has expired. Press "Create channel" again for a new code.');return;}
   request('/shift-report').then(result=>{const now=result.channels.find(c=>c.site===setup.site)?.linked;
    if(now&&now.linkedAt!==setup.before){clearInterval(timer);setSetup(null);setView(result);setNotice(`${setup.site} is linked to the channel "${now.title}".`);}}).catch(()=>{});
  },4000);
  return ()=>clearInterval(timer);
 },[setup,request,setError,setNotice]);
 const run=async(task,done)=>{setBusy(true);setError('');setNotice('');try{done?.(await task());}catch(e){setError(e.message);}finally{setBusy(false);}};
 const importFile=event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;
  if(view?.check.total&&!window.confirm(`Replace the ${view.check.total} people on the list with the people in "${file.name}"?`))return;
  void run(async()=>request('/shift-report/people','PUT',{sheets:await readPeopleWorkbook(file)}),result=>{setView(result);setProblems(result.problems||[]);
   setNotice(`Imported ${result.imported.siteHeads} site people and ${result.imported.hods} heads of department.${result.problems?.length?' '+result.problems.length+' row(s) need a look: see below.':''}`);});};
 const start=channel=>run(()=>request('/shift-report/channel/code','POST',{site:channel.site}),result=>{setView(v=>({...v,channels:result.channels}));setSetup({...result,before:channel.linked?.linkedAt||''});});
 const unlink=channel=>{if(!window.confirm(`Unlink "${channel.linked.title}" from ${channel.site}?\n\nNothing more will be posted in the channel. The channel itself stays in Telegram.`))return;
  void run(()=>request('/shift-report/channel/unlink','POST',{site:channel.site}),result=>{setView(v=>({...v,channels:result.channels}));setNotice('Channel unlinked.');});};
 const sample=()=>{if(!window.confirm('Send a sample to your own Telegram?\n\nThe summary of the most recently locked batch, marked SAMPLE, goes only to you.'))return;
  void run(()=>request('/shift-report/sample','POST',{}),result=>setNotice(`Sample sent to your Telegram: ${result.site}, ${result.batch}.`));};
 const dailySample=()=>{if(!window.confirm('Send the daily sample to your own Telegram?\n\nYesterday\'s summary of all sites (A38), marked SAMPLE, goes only to you. It can take a minute.'))return;
  void run(()=>request('/shift-report/sample','POST',{kind:'daily'}),result=>setNotice(`Daily sample sent to your Telegram: ${result.batches} batch${result.batches===1?'':'es'} locked on ${result.day}.`));};
 const copyText=async(value,label)=>setNotice(await copy(value)?label+' copied.':'Copy did not work here: select the text and copy it by hand.');
 if(!view)return <p role="status">Loading people…</p>;
 const {check,channels}=view;
 return <div className="automation-form shift-report-people">
  <h2><span className="automation-code">A37</span> Shift wise report summary</h2>
  <p>The moment a batch is locked, its summary goes to the site&apos;s Telegram channel, to the people of that site and to the heads of department of its region (WCL, NCL or Both). The owner gets every site.</p>
  <h3>1. People</h3>
  <p>{check.total?`${check.total} people on the list · ${check.found} found in Pulse-II · ${check.connected} have connected Telegram.${check.importedAt?` Imported ${stamp(check.importedAt)} IST${check.importedBy?' by '+check.importedBy:''}.`:''}`:'No list has been imported yet.'}</p>
  <div className="automation-actions">
   <input ref={fileInput} type="file" accept=".xlsx" hidden onChange={importFile} aria-label="Filled Excel of the people"/>
   <button type="button" disabled={busy} onClick={()=>fileInput.current?.click()}>{busy?'Working…':'Import the filled Excel'}</button>
   <button type="button" disabled={busy} onClick={sample}>Send sample to my Telegram</button>
   <button type="button" disabled={busy} onClick={dailySample}>Send daily sample (all sites) to my Telegram</button>
   <button type="button" onClick={()=>onOpenPage?.('Telegram Integration')}>Open Telegram Integration</button>
  </div>
  <p className="automation-note">The file is the one given to the team: sheets &quot;Site heads&quot; and &quot;HOD&quot;, with Full name, Pulse-II User ID and Mobile number. Importing replaces the whole list. A User ID written differently from the Pulse-II login is found by the mobile number in the person&apos;s Users &amp; employees record.</p>
  {problems.length>0&&<ul className="automation-people">{problems.map(line=><li key={line} className="is-waiting">{line}</li>)}</ul>}
  {check.rows.length>0&&<div className="automation-table"><table>
   <thead><tr><th>Site / region</th><th>Role</th><th>Name</th><th>User ID as written</th><th>Pulse-II login</th><th>Status</th></tr></thead>
   <tbody>{check.rows.map((row,index)=><tr key={index}><td>{row.where}</td><td>{row.role}</td><td>{row.name}</td><td>{row.written}</td><td>{row.login||'—'}</td>
    <td className={row.connected?'shift-people-ready':'shift-people-waiting'}>{row.note}</td></tr>)}</tbody>
  </table></div>}
  <p className="automation-note">Telegram cannot write to a phone number by itself: each person must once press Connect my Telegram on the Telegram Integration page, signed in with their own login. A person who joins the site&apos;s channel reads the message there and gets no second copy.</p>
  <h3>2. One Telegram channel per site</h3>
  <p>Telegram does not let a bot create a channel. A person creates it once in Telegram with the name shown, makes the Pulse-II bot an administrator and posts the one-time code; Pulse-II does the rest.</p>
  <div className="automation-table"><table>
   <thead><tr><th>Site</th><th>Linked channel</th><th>Region</th><th>Channel name to give</th><th></th></tr></thead>
   <tbody>{channels.map(channel=><tr key={channel.site}><td>{channel.site}</td>
    <td>{channel.linked?<>{channel.linked.title}{channel.linked.lost?' · the bot was removed: nothing is posted':''}{channel.linked.joined&&<> · <span className="shift-people-ready">✓ Already joined</span></>}{channel.linked.inviteLink&&<>{!channel.linked.joined&&<> · <a href={channel.linked.inviteLink} target="_blank" rel="noreferrer">Join link</a></>} <button type="button" className="automation-inline" title="Copy the join link to send it to another person" onClick={()=>void copyText(channel.linked.inviteLink,'Join link')}>{channel.linked.joined?'Copy join link':'Copy'}</button></>}</>:'Not linked yet'}</td>
    <td>{channel.region}</td>
    <td>{channel.suggestedName} <button type="button" className="automation-inline" onClick={()=>void copyText(channel.suggestedName,'Name')}>Copy</button></td>
    <td><button type="button" disabled={busy} onClick={()=>void start(channel)}>{channel.linked?'Link another channel':'Create channel'}</button>{channel.linked&&<> <button type="button" disabled={busy} onClick={()=>unlink(channel)}>Unlink</button></>}</td></tr>)}</tbody>
  </table></div>
  {setup&&<ol className="automation-steps">
   <li><b>{setup.site}: create the channel in Telegram.</b> Menu (or pencil) → New Channel. Name it <code>{setup.suggestedName}</code> <button type="button" className="automation-inline" onClick={()=>void copyText(setup.suggestedName,'Name')}>Copy name</button>.</li>
   <li><b>Make the Pulse-II bot an administrator.</b> Channel → Administrators → Add Admin → search <code>@{setup.botUsername}</code>. Keep <i>Post messages</i>, <i>Delete messages</i> and <i>Invite users via link</i> on, then Save.</li>
   <li><b>Post this code in the channel:</b> <code className="automation-link-code">{setup.linkCode}</code> <button type="button" className="automation-inline" onClick={()=>void copyText(setup.linkCode,'Code')}>Copy code</button><br/>The code works once, for {setup.expiresInMinutes} minutes. It can be sent to the person who creates the channel.</li>
   <li role="status" className="automation-waiting">Waiting for the code to be posted in the channel…</li>
  </ol>}
  <ShiftLockMarks request={request} busy={busy} setBusy={setBusy} setError={setError} setNotice={setNotice}/>
 </div>;
}

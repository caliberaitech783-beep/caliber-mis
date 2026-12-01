import React,{useEffect,useState} from 'react';
import ActionsTable from './actions-table.jsx';
import {tripSerialNumber} from '../shared/log-book-labels.mjs';
import {loadSourceScanPages,revokeSourceScanPages} from './source-scan-pages.mjs';

const shown=value=>value==null||value===''?'—':value;

function TripCard({card,indices,token}){
 const data=card.data||{};
 const [scan,setScan]=useState(null),[error,setError]=useState('');
 useEffect(()=>{
  if(!data.scanCardId)return;
  // Every original page of the trip card, page 1 first (owner's brief, 1 Dec 2026, error 2).
  const controller=new AbortController();
  let pages=[];
  (async()=>{try{
   const loaded=await loadSourceScanPages({kind:'vehicle',id:card.id,token,signal:controller.signal});
   if(controller.signal.aborted){revokeSourceScanPages(loaded);return;}
   pages=loaded;setScan(loaded);
  }catch(e){if(!controller.signal.aborted)setError(e.message==='The original scan is unavailable.'?'The original trip card scan is unavailable.':e.message);}})();
  return()=>{controller.abort();revokeSourceScanPages(pages);};
 },[card.id,data.scanCardId,token]);
 const timed=data.timeMode!=='without';
 return <div><p>{[data.aFormNo&&'Trip card '+data.aFormNo,data.door,data.employeeName].filter(Boolean).join(' · ')}</p>
  <div className="logbook-table-wrap"><ActionsTable className="logbook-table" exportTitle={'Related VLB trip card'+(data.aFormNo?' '+data.aFormNo:'')+(data.door?' · '+data.door:'')} printTitle={'Related VLB trip card'+(data.aFormNo?' '+data.aFormNo:'')+(data.door?' · '+data.door:'')} preserveColumnOrder recordDateFilter={false}><thead><tr><th>Trip row</th><th>Equipment</th>{timed&&<><th>Loading</th><th>Unloading</th></>}<th>Trips</th></tr></thead>
  <tbody>{indices.map(index=>{
   const trip=data.trips?.[index];if(!trip)return null;
   return <tr key={index}><td>{tripSerialNumber(trip,index)}</td><td>{shown(trip.equipmentName)}</td>{timed&&<><td>{shown(trip.loadingTime)}</td><td>{shown(trip.unloadingTime)}</td></>}<td>{shown(trip.tripCount)}</td></tr>;
  })}</tbody></ActionsTable></div>
  {!data.scanCardId?<p>No original scan was saved for this trip card.</p>:error?<p role="alert">{error}</p>:scan?<>{scan.map(page=><figure key={page.page} className="saved-logbook-scan-page">{scan.length>1&&<figcaption><strong>{page.label}</strong></figcaption>}{page.url?<><a href={page.url} target="_blank" rel="noreferrer">{scan.length>1?'Open full-size page':'Open full-size trip card scan'}</a><img className="saved-logbook-image" src={page.url} alt={'Original trip card for '+card.book_no+(scan.length>1?' · '+page.label:'')}/></>:<p role="alert">{page.error}</p>}</figure>)}</>:<p role="status">Loading trip card scan…</p>}
 </div>;
}

export default function ElbTripCards({batch,equipment,token}){
 const [selected,setSelected]=useState('');
 const rows=batch.elbTripCardRows?.[String(equipment.asset_id||equipment.data?.assetId)]||{};
 const cards=(batch.records||[]).filter(card=>rows[card.id]?.length);
 return <section aria-label="Related VLB trip cards"><h3>Related VLB trip cards</h3>
  {cards.length?<ul>{cards.map(card=><li key={card.id}>
   <button type="button" aria-expanded={selected===card.id} onClick={()=>setSelected(selected===card.id?'':card.id)}>
    {[card.book_no,card.data?.door].filter(Boolean).join(' · ')}
   </button>
   {selected===card.id&&<TripCard key={card.id} card={card} indices={rows[card.id]} token={token}/>}
  </li>)}</ul>:<p>No VLB trip cards in this batch list this equipment as the loader.</p>}
 </section>;
}

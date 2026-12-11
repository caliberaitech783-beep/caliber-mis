// Report links (owner, 7 Dec 2026: "SIGN-IN"; shared/report-link.mjs). The link in a message opens this app at
// /?report=<code>. The code is taken out of the address at once and kept in this tab, so it comes through the Pulse
// sign-in (which leaves the tab and comes back to '/'), through a reload and through an expired sign-in. Once a login is
// signed in, the box of src/report-link.jsx asks the server for the file with that login's session.
import {REPORT_LINK_PARAM,reportLinkDownload,reportLinkId} from '../shared/report-link.mjs';

export const PENDING_REPORT='misReportLink';
const tabStore=store=>store||globalThis.sessionStorage;

/** At page load: the code of a report link leaves the address and stays in this tab. Answers the code, or ''. */
export function keepReportLink({location=globalThis.location,history=globalThis.history,store}={}){
  try{
    const query=new URLSearchParams(location?.search||'');
    if(!query.has(REPORT_LINK_PARAM))return '';
    const id=reportLinkId(query.get(REPORT_LINK_PARAM));
    // Kept first: when the tab cannot keep it, the address is left as it is and the box reads the code from there.
    if(id)tabStore(store).setItem(PENDING_REPORT,id);
    query.delete(REPORT_LINK_PARAM);
    const rest=query.toString();
    history?.replaceState?.(history.state??null,'',(location.pathname||'/')+(rest?'?'+rest:'')+(location.hash||''));
    return id;
  }catch{return '';}
}

/** The code waiting in this tab, or ''. */
export function pendingReportLink({location=globalThis.location,store}={}){
  try{const kept=reportLinkId(tabStore(store).getItem(PENDING_REPORT));if(kept)return kept;}catch{/* the tab keeps nothing: the address may still hold it */}
  try{return reportLinkId(new URLSearchParams(location?.search||'').get(REPORT_LINK_PARAM));}catch{return '';}
}

/** The file was handed over, or the box was closed: nothing waits any more. */
export function forgetReportLink({location=globalThis.location,history=globalThis.history,store}={}){
  try{tabStore(store).removeItem(PENDING_REPORT);}catch{/* nothing was kept */}
  try{
    const query=new URLSearchParams(location?.search||'');
    if(!query.has(REPORT_LINK_PARAM))return;
    query.delete(REPORT_LINK_PARAM);
    const rest=query.toString();
    history?.replaceState?.(history.state??null,'',(location.pathname||'/')+(rest?'?'+rest:'')+(location.hash||''));
  }catch{/* the address stays */}
}

/** The name the server gave the file. */
export function reportFileName(response,fallback='report'){
  const heading=response?.headers?.get?.('Content-Disposition')||'';
  return (/filename="([^"]+)"/i.exec(heading)?.[1]||'').trim()||fallback;
}

export const REPORT_LINK_UNREACHABLE='Pulse-II could not be reached. Check the internet connection and try again.';

/**
 * Asks the server for the file with the signed-in session. No session, no file: the server answers 401.
 * Answers {ok:true,blob,name}, or {ok:false,status,message} with the server's own words.
 */
export async function fetchReportLink(id,token,{fetcher=globalThis.fetch}={}){
  let response;
  try{response=await fetcher(reportLinkDownload(id),{cache:'no-store',headers:{Authorization:'Bearer '+token}});}
  catch{return {ok:false,status:0,message:REPORT_LINK_UNREACHABLE};}
  if(response.ok)return {ok:true,blob:await response.blob(),name:reportFileName(response)};
  const body=await response.json().catch(()=>({}));
  return {ok:false,status:response.status,message:String(body?.error||'').trim()||'The report could not be opened (HTTP '+response.status+').'};
}

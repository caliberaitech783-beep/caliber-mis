// Back to where the person left off (29 Dec 2026: "when a user goes from Pulse-II to HR Pulse and comes back,
// Pulse-II starts from zero ... It should return them to where they left off").
//
// Inside Caliber One (pulse.cmll.in/one) Pulse-II is a frame that the window opens at its home address, and a
// sign-in that ran out comes back through Pulse to '/'. Both lost the page: the browser can unload a window that is
// not in front, Caliber One reloads after a sign-out, and the sign-in round trip drops the address. This tab now
// keeps the page it is on (its address slug, and its menu name for a page with no address of its own, such as
// Reports), the scan entry or report batch open on it and the report chosen inside Reports, and a load that names
// no page goes back there.
//
// Kept in the tab only (sessionStorage): a new window starts at the Dashboard as before. Only a page slug, a page
// name, a batch id and a report id are kept; the page itself still decides who may open it (selectMenu / canOpenAdminPage in src/main.jsx).
// Sign out forgets it. What was typed on a page and not saved is not kept.
const KEY='misLastPlace';
export const LAST_PLACE_HOURS=12;
const slug=value=>typeof value==='string'&&/^[a-z][a-z-]{0,39}$/.test(value);
const reportId=value=>typeof value==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(value);
const pageName=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9 &/()'.,+-]{0,59}$/.test(value);
const batchId=value=>typeof value==='string'&&/^[a-f0-9-]{36}$/i.test(value);
// A load in the middle of a sign-in, or one that says why it came, is not a place the person chose.
const PASSING=['misCredentialReady','misSsoReady','misSignIn','session-expired','updated','login','state','code_challenge'];
const tabStore=store=>store||globalThis.sessionStorage;

// The page on screen is kept each time it changes (search: the address, which src/mis-navigation.mjs keeps in step).
// name: the menu name of the page on screen. It is used only when the page has no address slug.
export function keepLastPlace(search='',report='',{store,now=Date.now(),name=''}={}){
  try{
    const query=new URLSearchParams(search);
    if(PASSING.some(name=>query.has(name)))return false;
    const page=query.get('page');
    if(page!==null&&!slug(page))return false;
    const batch=page?query.get('batch'):'';
    tabStore(store).setItem(KEY,JSON.stringify({page:page||'',name:!page&&pageName(name)?name:'',batch:batchId(batch)?batch:'',report:reportId(report)?report:'',at:now}));
    return true;
  }catch{return false;}
}

// {page, name, batch, report} as kept, or null: nothing kept, unreadable, or older than LAST_PLACE_HOURS.
export function lastPlace({store,now=Date.now()}={}){
  try{
    const kept=JSON.parse(tabStore(store).getItem(KEY)||'null');
    if(!kept||typeof kept!=='object')return null;
    const age=now-Number(kept.at);
    if(!(age>=0&&age<=LAST_PLACE_HOURS*3600000))return null;
    const page=slug(kept.page)?kept.page:'',report=reportId(kept.report)?kept.report:'',batch=page&&batchId(kept.batch)?kept.batch:'',name=!page&&pageName(kept.name)?kept.name:'';
    return page||name?{page,name,batch,report}:null;
  }catch{return null;}
}

export function forgetLastPlace(store){
  try{tabStore(store).removeItem(KEY);}catch{/* storage off */}
}

// A load that names nothing (the home address) goes back to the kept page: the address gets its ?page=, which the
// menu shell then opens as it opens any page named by address. An address that names anything is left alone.
// A page with no address slug is handed back by its name, for the menu shell to open (it checks who may open it).
// Returns the kept place when the address was the home address, else null.
export function restoreLastPlace({location=globalThis.location,history=globalThis.history,store,now=Date.now()}={}){
  try{
    if(!location||location.pathname!=='/'||(location.search&&location.search!=='?'))return null;
    const place=lastPlace({store,now});
    if(!place)return null;
    if(place.page)history.replaceState(null,'','/?page='+place.page+(place.batch?'&batch='+place.batch:'')+(location.hash||''));
    return place;
  }catch{return null;}
}

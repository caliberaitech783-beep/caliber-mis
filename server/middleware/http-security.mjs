import path from 'node:path';

// Caliber One (pulse.cmll.in/one, owner 28 Nov 2026) shows Pulse, Pulse-II, HR Pulse and Diesel as tabs of
// one installed window, so Pulse-II pages may be framed by Pulse as well as by Pulse-II itself.
// HR Pulse (hrpulse.cmll.in, owner 1 Dec 2026: "it should be on the same page for process as it was earlier in MIS")
// shows Final Attendance Roster and Salary Processing inside its own page, and is itself a tab of Caliber One, so
// it must be an allowed ancestor too. No other site.
export const FRAME_ANCESTORS="frame-ancestors 'self' https://pulse.cmll.in https://hrpulse.cmll.in";

export function securityHeaders(req,res,next){
  res.set('X-Content-Type-Options','nosniff');
  res.set('Referrer-Policy','strict-origin-when-cross-origin');
  res.set('Content-Security-Policy',"default-src 'self'; base-uri 'self'; object-src 'none'; "+FRAME_ANCESTORS+"; script-src 'self' 'wasm-unsafe-eval'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https:; font-src 'self' data: https://fonts.gstatic.com; frame-src 'self' blob: data:; media-src 'self' blob: data:; worker-src 'self' blob:; connect-src 'self' https: wss: ws://127.0.0.1:* ws://localhost:* http://127.0.0.1:* http://localhost:*");
  if(req.secure)res.set('Strict-Transport-Security','max-age=31536000');
  next();
}

// Apply only at the static boundary: API exports and scanner modules remain usable.
export function protectStaticFiles(req,res,next){
  let name;
  try{name=decodeURIComponent(req.path).replaceAll('\\','/');}catch{return res.status(400).end();}
  name=path.posix.normalize(name);
  const parts=name.split('/');
  if(parts.some(part=>part.startsWith('.')&&part!=='.well-known')||
    /\.(?:map|log|sql|sqlite|db|pem|key|env|bak)$/i.test(name)||
    /\/(?:package(?:-lock)?\.json|server\.mjs|AGENTS\.md)$/i.test(name)||
    /^\/(?:server|src|test|scripts|node_modules|backups|outputs)(?:\/|$)/i.test(name))return res.status(404).end();
  // Report operating manuals were switched off on 13 November 2026. A release does not delete files that
  // left the package, so the old PDFs can still sit under /guides on the server; never serve them.
  if(/^\/guides(?:\/|$)/i.test(name))return res.set('Cache-Control','no-store').status(404).end();
  next();
}

// Account-based throttling cannot be bypassed by spoofing forwarded IP headers.
// Bounded storage fails closed under saturation rather than evicting active limits.
export function createLoginLimiter({limit=20,windowMs=300000,maxEntries=10000,now=Date.now,key=req=>req.body?.username||''}={}){
  const entries=new Map();
  return (req,res,next)=>{
    const time=now();
    for(const [key,value] of entries)if(value.expires<=time)entries.delete(key);
    const id=String(key(req)).trim().toLowerCase().slice(0,120);
    let entry=entries.get(id);
    if(!entry&&entries.size<maxEntries){entry={count:0,expires:time+windowMs};entries.set(id,entry);}
    if(!entry||entry.count>=limit){
      res.set('Retry-After',String(Math.max(1,Math.ceil(((entry?.expires||time+windowMs)-time)/1000))));
      return res.status(429).json({error:'Too many sign-in attempts. Please try again later.'});
    }
    entry.count++;
    return next();
  };
}

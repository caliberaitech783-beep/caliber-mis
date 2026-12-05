import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {alwaysRemembered} from '../rules/remember-device.mjs';
const digest=value=>createHash('sha256').update(String(value)).digest('hex');
const proof=value=>createHash('sha256').update(String(value)).digest('base64url');
const valid=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{43}$/.test(value);
const cookie=(req,name)=>String(req.headers.cookie||'').split(';').map(value=>value.trim()).find(value=>value.startsWith(name+'='))?.slice(name.length+1)||'';
const stateCookie='__Host-mis_credential_state',readyCookie='__Host-mis_credential_ready',rememberCookie='__Host-mis_credential_remember';
// Cookies are shared across tabs. Bind each pending attempt independently so a
// second sign-in cannot replace the first tab's browser binding.
const pendingCookie=state=>stateCookie+'_'+digest(state);
const options={httpOnly:true,secure:true,sameSite:'lax',path:'/'};
function signInFailure(req,res,status,error){
 if(req.accepts?.(['json','html'])!=='html')return res.status(status).json({error});
 return res.status(status).type('html').send(`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Caliber MIS sign-in</title></head>
<body><main>
<h1>Continue to Caliber MIS</h1>
<p>Start a fresh sign-in through Uptime to open MIS.</p>
<p><a href="/api/mis-credentials/start">Sign in through Uptime</a></p>
</main></body>
</html>`);
}
export function installMisLoginHandoff(app,{pool,sessionStore,credentialClient,fetcher=fetch,env=process.env}){
 const safe=(handler,onFailure=(req,res,status,error)=>res.status(status).json({error}))=>async(req,res)=>{
  req.audit=false;res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer'});
  try{await handler(req,res);}catch{onFailure(req,res,503,'MIS sign-in is temporarily unavailable. Start again from Uptime.');}
 };
 app.get('/api/mis-credentials/start',safe(async(_req,res)=>{
  const state=randomBytes(32).toString('base64url'),verifier=randomBytes(32).toString('base64url');
  await pool.query('DELETE FROM mis_login_pending WHERE expires_at<=NOW()');
  await pool.query("INSERT INTO mis_login_pending(state_hash,verifier,expires_at) VALUES($1,$2,NOW()+INTERVAL '5 minutes')",[digest(state),verifier]);
  res.cookie(pendingCookie(state),state,{...options,maxAge:300000});
  const target=new URL('https://pulse.cmll.in/');target.searchParams.set('login','mis');target.searchParams.set('misState',state);target.searchParams.set('misChallenge',proof(verifier));
  res.redirect(303,target.toString());
 },signInFailure));
 app.get('/api/mis-credentials/callback',safe(async(req,res)=>{
  const {code,state}=req.query;
  if(!valid(code)||!valid(state))return signInFailure(req,res,400,'This MIS sign-in does not match your browser. Start again from Uptime.');
  const scopedCookie=pendingCookie(state),legacyMatch=cookie(req,stateCookie)===state;
  if(cookie(req,scopedCookie)!==state&&!legacyMatch)return signInFailure(req,res,400,'This MIS sign-in does not match your browser. Start again from Uptime.');
  res.clearCookie(scopedCookie,options);
  // Let attempts opened immediately before deployment finish as well.
  if(legacyMatch)res.clearCookie(stateCookie,options);
  const {rows}=await pool.query('DELETE FROM mis_login_pending WHERE state_hash=$1 AND expires_at>NOW() RETURNING verifier',[digest(state)]);
  if(!rows[0])return signInFailure(req,res,400,'MIS sign-in has expired. Start again from Uptime.');
  const response=await fetcher('https://pulse.cmll.in/api/integrations/mis/exchange',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,state,verifier:rows[0].verifier}),redirect:'error',signal:AbortSignal.timeout(15000)});
  const result=await response.json();
  if(!response.ok||!valid(result.grant)||!result.profile?.permissions?.separateMisCredentials)return signInFailure(req,res,401,'Uptime could not complete MIS sign-in. Please start again.');
  const token=randomUUID();await sessionStore.create({token,...result.profile});
  // The owner (ALWAYS_REMEMBER_LOGINS) is remembered even when the box was not ticked.
  const remember=result.remember===true||alwaysRemembered(result.profile?.login,env);
  if(remember)await pool.query('INSERT INTO mis_credential_sessions(session_token,grant_token,remembered) VALUES($1,$2,true)',[token,result.grant]);
  else await pool.query('INSERT INTO mis_credential_sessions(session_token,grant_token) VALUES($1,$2)',[token,result.grant]);
  res.cookie(readyCookie+'_'+digest(state),token,{...options,maxAge:60000});
  // Uptime reports whether "Remember me" was ticked; the session read below turns it into
  // cookies that survive a browser restart (see browser-session-security.mjs).
  if(remember)res.cookie(rememberCookie+'_'+digest(state),'1',{...options,maxAge:60000});
  res.redirect(303,'/?misCredentialReady='+state);
 },signInFailure));
 app.get('/api/mis-credentials/session',safe(async(req,res)=>{
  const handoff=req.query?.handoff;
  if(handoff!==undefined&&!valid(handoff))return res.status(400).json({error:'Invalid MIS sign-in handoff. Start again from Uptime.'});
  const name=handoff?readyCookie+'_'+digest(handoff):readyCookie;
  const token=cookie(req,name);res.clearCookie(name,options);
  if(handoff){const remember=rememberCookie+'_'+digest(handoff);req.rememberDevice=cookie(req,remember)==='1';res.clearCookie(remember,options);}
  if(!/^[0-9a-f-]{36}$/i.test(token))return res.status(req.browserSession?409:401).json({error:'Start MIS sign-in from Uptime.'});
  const session=await credentialClient.validateSession(token,await sessionStore.get(token));
  if(!session)return res.status(401).json({error:'MIS sign-in expired. Start again from Uptime.'});
  res.json({token,...session});
 }));
 return {initialize:()=>pool.query('CREATE TABLE IF NOT EXISTS mis_login_pending(state_hash TEXT PRIMARY KEY,verifier TEXT NOT NULL,expires_at TIMESTAMPTZ NOT NULL)')};
}

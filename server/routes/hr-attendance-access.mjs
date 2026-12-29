import {createHash} from 'node:crypto';
import {canonicalSiteName} from '../../shared/site-location.mjs';

const pulseValidation = 'https://pulse.cmll.in/api/integrations/hr/validate';
const hrSiteAliases = new Map([
  ['ncl jayant', 'jayant ob'], ['jayant ob east', 'jayant ob'],
  ['ncl dude', 'dudhichua east ob'], ['dudhichua ob east', 'dudhichua east ob'], ['dch e', 'dudhichua east ob'],
  ['ncl dudw', 'dudhichua ob'], ['dudhichua ob west', 'dudhichua ob'], ['dch w', 'dudhichua ob'],
  ['wcl sasti', 'sasti ob'], ['wcl majri', 'majri ob'], ['wcl dhoptala', 'dhoptala ob 2nd'],
  ['wcl gauri', 'gauri pauni ob 2nd'], ['wcl gauri pauni', 'gauri pauni ob 2nd'], ['gauri pauni ob', 'gauri pauni ob 2nd'],
  ['wcl lalpeth', 'lalpeth ob']
]);

// A site as HR Pulse writes it ("WCL Sasti", "Dudhichua OB East"), as Pulse-II's site key; '' when it is not one of ours.
export const hrSiteKey = value => {const site = canonicalSiteName(value); return site ? hrSiteAliases.get(site) || site : '';};

export function hrAttendanceScope(profile) {
  const permissions = profile?.permissions;
  if (permissions?.application !== 'HR' ||
      ![permissions.hrDesktopAccess, permissions.hrMobileAccess].some(menus => Array.isArray(menus) && menus.includes('Employee Master'))) {
    return null;
  }
  const assignment = permissions.site;
  if (assignment == null || assignment === '') {
    return {sites: /site|location/i.test(String(permissions.adminLevel || '')) ? [] : null};
  }
  const values = Array.isArray(assignment) ? assignment : [assignment];
  if (!values.every(value => typeof value === 'string')) return null;
  const sites = values.flatMap(value => value.split('|')).map(value => value.trim().toLowerCase()).filter(Boolean);
  if (sites.some(value => ['*', 'all', 'all sites', 'all locations'].includes(value))) return {sites: null};
  return {sites: [...new Set(sites.map(canonicalSiteName).map(site => hrSiteAliases.get(site) || site).filter(Boolean))].sort()};
}

// Pulse says who a Pulse HR grant belongs to. Asked 29 Dec 2026 ("the connection between Pulse-II and HR Pulse should
// hold up under that load"): until then Pulse was asked again for every single request of every HR Pulse user, so a busy
// Pulse refused HR Pulse's reads of Pulse-II. Now:
//  - an answer of Pulse is kept HR_GRANT_KEEP_MS for that grant (a sign-out in Pulse is followed within that time);
//  - requests of one grant that arrive together share one question to Pulse;
//  - when Pulse does not answer, a READ (GET) may use the answer Pulse gave for that grant in the last
//    HR_GRANT_DOWN_KEEP_MS. A change (POST, PUT) is never let through on an old answer.
// A grant Pulse refuses (401, 403) is forgotten at once. The grant itself is never kept, only its hash.
export const HR_GRANT_KEEP_MS = 60_000;
export const HR_GRANT_DOWN_KEEP_MS = 5 * 60_000;
const GRANTS_KEPT = 2000;

export function createHrGrantCheck({fetcher = fetch, keepMs = HR_GRANT_KEEP_MS, downKeepMs = HR_GRANT_DOWN_KEEP_MS, now = Date.now} = {}) {
  const kept = new Map(), asking = new Map();
  const counts = {asked: 0, kept: 0, shared: 0, usedOld: 0, failed: 0, lastError: '', lastFailedAt: ''};
  const ask = async (key, grant) => {
    counts.asked++;
    const response = await fetcher(pulseValidation, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({grant}),
      redirect: 'error', signal: AbortSignal.timeout(10_000)
    });
    if (response.status === 401 || response.status === 403) {kept.delete(key); return {expired: true};}
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const {profile} = await response.json();
    // Kept as text: every request gets a profile of its own, as when Pulse was asked each time.
    kept.delete(key);
    kept.set(key, {at: now(), profile: JSON.stringify(profile ?? null)});
    for (const [old, value] of kept) {if (kept.size <= GRANTS_KEPT && now() - value.at < downKeepMs) break; kept.delete(old);}
    return {profile};
  };
  return {
    // → {profile} | {expired: true}; throws when Pulse cannot be asked and no kept answer may be used.
    async check(grant, {read = false} = {}) {
      const key = createHash('sha256').update(grant).digest('base64'), held = kept.get(key);
      if (held && now() - held.at < keepMs) {counts.kept++; return {profile: JSON.parse(held.profile)};}
      let running = asking.get(key);
      if (running) counts.shared++;
      else {running = ask(key, grant).finally(() => asking.delete(key)); asking.set(key, running);}
      try {
        const answer = await running;
        return answer.expired ? answer : {profile: JSON.parse(JSON.stringify(answer.profile ?? null))};
      } catch (error) {
        counts.failed++; counts.lastError = String(error?.name === 'TimeoutError' ? 'no answer in 10 s' : error?.message || error).slice(0, 120);
        counts.lastFailedAt = new Date(now()).toISOString();
        if (read && held && now() - held.at < downKeepMs) {counts.usedOld++; return {profile: JSON.parse(held.profile)};}
        throw error;
      }
    },
    status: () => ({...counts, grantsKept: kept.size}),
  };
}

let sharedCheck = null;
export const sharedHrGrantCheck = () => sharedCheck ??= createHrGrantCheck();

export const requireHrAttendance = (fetcher = fetch, grants = fetcher === fetch ? sharedHrGrantCheck() : createHrGrantCheck({fetcher})) => async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  req.audit = false;
  const grant = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!grant) return res.status(401).json({error: 'A Pulse HR grant is required.'});
  let profile;
  try {
    const answer = await grants.check(grant, {read: req.method === 'GET'});
    if (answer.expired) return res.status(401).json({error: 'Your Pulse HR session has expired.'});
    ({profile} = answer);
  } catch {
    return res.status(503).json({error: 'Pulse HR validation is temporarily unavailable.'});
  }
  const scope = hrAttendanceScope(profile);
  if (!scope) return res.status(403).json({error: 'Employee Master access is required.'});
  req.logBookScope = scope;
  // The database policy requires an authenticated identity before applying the site scope.
  req.securitySession = profile;
  return next();
};

import {canonicalSiteName} from '../../shared/site-location.mjs';
import {reportLane} from '../services/report-lane.mjs';
import {loadPerformanceReadings} from '../services/performance-mis-readings.mjs';

const issuer = 'https://pulse.cmll.in/api/integrations/mis/performance/redeem';
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

// No browser credentials or caller-supplied scope. Pulse issues a single-use
// report grant after applying the current viewer or scheduled recipient's sites.
export function pulsePerformanceHandler({pool, fetchImpl = fetch, read = loadPerformanceReadings, lane = reportLane}) {
  return async (req, res) => {
    res.set('Cache-Control','private, no-store');
    const grant = req.body?.grant;
    if (typeof grant !== 'string' || !/^[\w-]{43}$/.test(grant)) return res.status(401).end();
    try {
      const answer = await fetchImpl(issuer, {
        method:'POST', redirect:'error', signal:AbortSignal.timeout(10000),
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({grant}),
      });
      if (!answer.ok) return res.status(answer.status === 401 ? 401 : 503).end();
      const {from, to, sites} = await answer.json();
      const today = new Date(Date.now() + 330 * 60000).toISOString().slice(0,10);
      if (!validDate(from) || !validDate(to) || from < '2026-12-01' || to < from || to > today ||
          from.slice(0,4) !== to.slice(0,4) || !Array.isArray(sites) || !sites.length ||
          sites.some(site => typeof site !== 'string' || !canonicalSiteName(site))) return res.status(403).end();
      const allowed = [...new Set(sites.map(canonicalSiteName))].sort();
      // Set the verified integration identity and scope before the first query.
      // The existing rowSecurityPool will apply this site list to every read.
      req.securitySession = {login:'pulse-performance-report'};
      req.logBookScope = {sites:allowed};
      const key = JSON.stringify(['pulse-performance',from,to,allowed]);
      const readings = await lane.run(key, () => read({pool,from,to,sites:allowed}));
      res.json({from,to,readings});
    } catch {
      res.status(503).json({error:'Monthly MIS readings are temporarily unavailable.'});
    }
  };
}

import {SITE_ALIASES,canonicalSiteName} from './site-location.mjs';

// Match the same normalized spellings as canonicalSiteName before loading JSON cards.
// Alias keys are already normalized; include every spelling of each requested site.
export function siteSqlSpellings(sites){
 const canonical=new Set(sites.map(canonicalSiteName));
 return [...new Set([...canonical,...[...SITE_ALIASES].filter(([,site])=>canonical.has(site)).map(([alias])=>alias)])];
}
export const normalizedSiteSql=expression=>String.raw`trim(regexp_replace(regexp_replace(lower(${expression}), '[^a-z0-9]+', ' ', 'g'), '\moc\M', 'ob', 'g'))`;

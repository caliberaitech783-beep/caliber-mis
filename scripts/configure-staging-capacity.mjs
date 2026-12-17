import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
// Staging shares PostgreSQL with production. Its warmup must not take another
// production-sized pool, and the small budget must stay with staging at swap.
export function configureStagingCapacity({slot,az=args=>execFileSync('az',args,{encoding:'utf8',timeout:60000,stdio:['ignore','pipe','pipe']}).trim()}={}){
 if(!slot||slot==='production'||!/^[a-z0-9-]+$/i.test(slot))throw Error('A non-production staging slot is required.');
 const base=['--resource-group','coalmine-fleet-maintenance-rg','--name','caliber-mis-783'];
 const read=extra=>JSON.parse(az(['webapp','config','appsettings','list',...base,...extra,'--query',"[?name=='MIS_DATABASE_POOL_MAX']",'-o','json']));
 const before=read([]);
 az(['webapp','config','appsettings','set',...base,'--slot',slot,'--slot-settings','MIS_DATABASE_POOL_MAX=4','--output','none']);
 const after=read([]),staged=read(['--slot',slot]);
 if(JSON.stringify(before)!==JSON.stringify(after)){
  // Marking a name sticky changes its flag on production too; its VALUE must never change.
  if(JSON.stringify(before.map(r=>r.value))!==JSON.stringify(after.map(r=>r.value)))throw Error('Production connection setting changed unexpectedly.');
 }
 if(staged.length!==1||staged[0].value!=='4'||staged[0].slotSetting!==true)throw Error('The staging connection budget was not made slot-specific.');
 console.log('Staging connection budget: 4, slot-specific; production connection value preserved.');
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)configureStagingCapacity({slot:process.env.MIS_STAGING_SLOT});

// The mobile number of each site that approves a category transfer there (owner's list, 8 Dec 2026).
// A site that is not on the list keeps the one approver (categoryTransferApprover). The other keys of a number are
// other spellings of the same site.
import {canonicalSiteName} from '../../shared/site-location.mjs';

const SITE_MOBILES=[
 ['9370551983',['majri ob']],
 ['7397934224',['sasti ob']],
 ['9392864944',['dhoptala ob 2nd']],
 ['8999764370',['dudhichua east ob','dch east ob']],
 ['9170731344',['dudhichua ob','dudhichau ob','dudhichua west ob','dch west ob']],
 ['9936297751',['jayant ob']],
 ['7463036212',['gauri pauni ob 2nd','gauri pauni ob','gauri pouni ob 2nd','gauri pouni ob']],
];
const bySite=new Map(SITE_MOBILES.flatMap(([mobile,sites])=>sites.map(site=>[site,mobile])));

export const categoryTransferMobile=site=>bySite.get(canonicalSiteName(site))||'';

// One OTP goes to one place, so one request holds machines of one OTP number only.
export function categoryTransferRecipient(sites=[]){
 const mobiles=new Set(sites.map(categoryTransferMobile));
 if(mobiles.size>1)throw Object.assign(new Error('These sites have different OTP numbers. Transfer the machines of one site at a time.'),{status:400});
 return mobiles.values().next().value||'';
}

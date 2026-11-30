import {employeeAtLocation} from './log-book-access.mjs';
import {drivesOrOperates,employeeDesignation,employeeLeft,isOtherStaff} from './caliber-id-check.mjs';
import {employeeIdentity} from './employee-identity.mjs';
import {isMisOnlyDriver} from './dummy-employee-ids.mjs';

// All three books offer the same people, at the site on the card's date.
export function logBookEmployees(employees=[],location='',bookDate=''){
 return employees.filter(row=>employeeAtLocation(row,location,bookDate)&&!employeeLeft(row)&&(isMisOnlyDriver(row)||!isOtherStaff(row)&&drivesOrOperates(row)&&!/\bhelpers?\b/i.test(employeeDesignation(row)))).map(row=>{
  const identity=employeeIdentity(row);
  const ids=[...new Set([identity.employeeId||row.employeeCode,identity.caliberCode].filter(Boolean))].join(' / ');
  return {...row,lookupLabel:[ids,row.name,isMisOnlyDriver(row)?'Temporary Driver':employeeDesignation(row)].filter(Boolean).join(' · ')};
 });
}

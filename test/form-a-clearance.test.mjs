import test from 'node:test';
import assert from 'node:assert/strict';
import {formAClearanceContext,formAClearanceHolds,canAdoptFormAClearance} from '../shared/form-a-clearance.mjs';

const form=(id,employeeId,aFormNo,site='Majri OC')=>({id,master_name:'A Form master',record_data:{employeeId,aFormNo,site}});
const masters=[form(1,'CMPL4400','12'),form(2,'CMPL4401','15')];
const card={employeeId:'10',caliberId:'CMPL4400',aFormNo:'15',site:'Majri OC',date:'2026-11-20',kind:'vehicle',correctionId:'7'};

test('clearance ignores unrelated changes and JSONB key order, but tracks relevant card and master details',()=>{
 const context=formAClearanceContext(masters,card),clearance={context};
 const matches=(rows,details)=>formAClearanceHolds(clearance,formAClearanceContext(rows,{...card,...details}));
 assert.equal(matches([...masters].reverse(),{remark:'edited',totalTrips:99,revision:10}),true);
 assert.equal(matches([...masters,form(3,'CMPL9000','999')],{caliberId:'CMLL4400',aFormNo:'015'}),true);
 assert.equal(formAClearanceHolds({context:Object.fromEntries(Object.entries(context).reverse())},context),true);
 for(const changed of [{employeeId:'11'},{caliberId:'CMPL4401'},{aFormNo:'12'},{site:'Sasti OC'},{date:'2026-11-21'},{kind:'lmv'}])assert.equal(matches(masters,changed),false,JSON.stringify(changed));
 assert.equal(matches([form(1,'CMPL4400','13'),masters[1]],{}),false,'own FORM A mapping changed');
 assert.equal(matches([masters[0],form(2,'CMPL4402','15')],{}),false,'box names another person now');
 assert.equal(formAClearanceHolds({...clearance,withdrawnAt:'2026-11-30'},context),false);
});

test('legacy November adoption requires the original correction or confirmation to still match',()=>{
 const correction={id:'7',new_employee_id:'10',new_caliber_id:'CMPL4400',site:'Majri OC',book_date:'2026-11-20'};
 assert.equal(canAdoptFormAClearance(correction,card,'correction'),true);
 for(const changed of [{employeeId:'11'},{caliberId:'CMPL9999'},{correctionId:'8'},{site:'Sasti OC'},{date:'2026-11-21'}])assert.equal(canAdoptFormAClearance(correction,{...card,...changed},'correction'),false);
 for(const date of ['2026-11-01','2026-11-30'])assert.equal(canAdoptFormAClearance({...correction,book_date:date},{...card,date},'correction'),true);
 assert.equal(canAdoptFormAClearance({...correction,book_date:'2026-12-01'},{...card,date:'2026-12-01'},'correction'),false);
 assert.equal(canAdoptFormAClearance({...correction,form_a_clearance:{withdrawnAt:'today'}},card,'correction'),false);
 const confirmation={employee_id:'10',caliber_id:'CMPL4400',a_form:'15',site:'Majri OC',book_date:card.date};
 assert.equal(canAdoptFormAClearance(confirmation,card,'confirmation'),true);
 assert.equal(canAdoptFormAClearance(confirmation,{...card,aFormNo:'16'},'confirmation'),false);
});

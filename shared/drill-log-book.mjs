const text=value=>String(value??'').trim();

export function isDrillMachine(asset={}){
 // A category transfer in the MIS decides: DLB is a drill, any other book is not.
 if(asset.misCategory)return asset.misCategory==='dlb';
 const description=[asset.category,asset.equipmentCategory,asset.group,asset.equipmentGroup,asset.name,asset.equipmentName,asset.equipment,asset.type,asset.machineType,asset.make,asset.model].map(text).join(' ');
 if(/\b(?:drill|drilling|drill\s*rig|blast\s*hole)\b/i.test(description))return true;
 // An LDM door is a drill (9 Dec 2026, Jayant LDM11 to LDM18: door "LDM11", name a chassis number, nothing that says
 // drill). The same test as isLdmDrill of the ELB fleet list (server/rules/vlb-two-stage.mjs).
 return [asset.door,asset.doorNo,asset.equipmentName,asset.equipment,asset.name].some(value=>/^LDM(?=\d|\W|$)/i.test(text(value)));
}

export const DRILL_JOB_TYPES=['Clay Area','Hard Bench','Coal'];
export const DRILL_SHIFT_PERIODS=[{id:'day',label:'Day - 12 Hrs',hours:12},{id:'night',label:'Night - 12 Hrs',hours:12}];
export const blankDrillJob=(jobType='')=>({jobType,holes:'',holeLength:''});
export const fixedDrillJobs=()=>DRILL_JOB_TYPES.map(blankDrillJob);
export const blankDrillBreakdown=()=>({detail:'',startTime:'',endTime:'',actionTaken:'',mechanic:'',tmExecution:'',remark:''});

export function drillJobMetrics(row={},compressorHours){
 const holes=Number(row.holes),length=Number(row.holeLength),hours=Number(compressorHours);
 const validHoles=Number.isFinite(holes)&&holes>=0?holes:0;
 const validLength=Number.isFinite(length)&&length>=0?length:0;
 const totalMetrage=Math.round(validHoles*validLength*1000)/1000;
 return {
  totalMetrage,
  holesPerHour:hours>0?Math.round(validHoles/hours*1000)/1000:null,
  metersPerHour:hours>0?Math.round(totalMetrage/hours*1000)/1000:null
 };
}

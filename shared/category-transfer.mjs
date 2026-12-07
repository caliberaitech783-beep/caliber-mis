// Category transfer (owner, 7 Dec 2026): a vehicle or machine sitting in the wrong log book category is moved to its
// own one (VLB, ELB, LMV or DLB) inside the MIS. Used by the screen and the server. Nothing here goes to Pulse.

// key: the book as the shared category rules name it (shared/equipment-kind.mjs).
export const TRANSFER_CATEGORIES=Object.freeze([
 {key:'vehicle',code:'VLB',name:'Vehicle',hours:8},
 {key:'equipment',code:'ELB',name:'Equipment',hours:8},
 {key:'lmv',code:'LMV',name:'Light motor vehicle',hours:12},
 {key:'dlb',code:'DLB',name:'Drill',hours:12},
]);
export const transferCategory=key=>TRANSFER_CATEGORIES.find(one=>one.key===key)||null;
export const TRANSFER_REASONS=Object.freeze(['Wrong category in master','LMV entered as Vehicle','Drill entered as Equipment','Other']);
export const MAX_TRANSFER_MACHINES=100;

// The reason the request cannot be sent, '' when it can.
export function transferRequestIssue({assetIds=[],to='',reason='',remark=''}={}){
 if(!assetIds.length)return 'Select at least one machine.';
 if(assetIds.length>MAX_TRANSFER_MACHINES)return `Transfer at most ${MAX_TRANSFER_MACHINES} machines at a time.`;
 if(!transferCategory(to))return 'Choose the category to transfer to.';
 if(!TRANSFER_REASONS.includes(reason))return 'Choose the reason for the transfer.';
 if(reason==='Other'&&String(remark).trim().length<5)return 'Write the reason in the remark.';
 return '';
}

// Allow only deletion routes with their own authorization and scope checks.
export const CONTENT_DELETION_POLICY={recipient:'+91 9925565281',automaticPurges:false,
 message:'Deletion is blocked here. Exact-item preview, reason, impact, recovery information, approval and WhatsApp OTP verification are required. Use Deletion for VLB/ELB; other deletion workflows are unavailable until they support these safeguards.'};
export function contentDeletionBlocked(method,path){
 const verb=String(method).toUpperCase();let url=String(path).split('?')[0];
 try{url=decodeURIComponent(url).toLowerCase().replace(/\/+$/,'');}catch{return true;}
 if(!url.startsWith('/api/'))return false;
 // Other Income & Deductions has its own narrow payroll safeguards: Office HR
 // or administrator scope, salary approval-stage checks, audit logging, and an
 // exact confirmation phrase for site/month deletion. The owner explicitly
 // authorized this workflow without WhatsApp OTP; no other deletion is exempt.
 if(verb==='POST'&&(url==='/api/salary/other-adjustments/delete'||url==='/api/salary/other-adjustments/delete-site'))return false;
 if(verb==='POST'&&/^\/api\/vlb-batch-deletions\/(?:preview|[a-f0-9-]+\/(?:otp|confirm))$/.test(url))return false;
 // The user authorized direct deletion of one unsaved scan card. The handler
 // retains session/site permissions, current-revision and saved-card checks.
 if(verb==='POST'&&/^\/api\/scan-cards\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/delete$/.test(url))return false;
 // A saved Site Sheet vs Trip Card check (owner, 6 Dec 2026: "delete option also without mohit chadda and manish
 // chadda id should not be allowed without otp"). The handler checks the session and the site of every check, takes
 // a written reason and the OTP of Mohit Chadda (60 minutes, single use, five wrong attempts; only Mohit Chadda and
 // Manish Chadda delete from their own login without it), and only marks the check deleted: it stays under Show
 // deleted with who, when, why and whose OTP, and no attendance changes. Only these two exact POST addresses.
 if(verb==='POST'&&(url==='/api/reports/manpower/site-sheet-checks/delete'||url==='/api/reports/manpower/site-sheet-checks/delete/verify'))return false;
 // Delete Salary for Given Month (owner's ERP screen, 30 Nov 2026) and Clear answer of the machine roster (owner,
 // 26 Nov 2026). This guard stopped both from the day they were built, while their tests passed: those call the
 // rules and never go through the server. Owner, 6 Dec 2026, asked "Should I make those two buttons work as they
 // were designed?": "Yes, make both work". Neither takes an OTP, as they were designed.
 // The salary handler takes Office HR or an MIS administrator of the site, a written reason (10 letters) and only a
 // calculation still with Office HR (saved or returned); the calculation is kept, marked replaced with who and why.
 if(verb==='POST'&&url==='/api/salary/delete')return false;
 // The clear handler takes the batch owner, an MIS user or an MIS administrator and an open batch, under the batch
 // lock. It takes off only answers typed by hand (a card and Pulse-1 answer by themselves) and the batch audit names
 // the machines. The address of one machine (DELETE .../machines/:assetId/answer) has no screen and stays stopped.
 if(verb==='POST'&&/^\/api\/vlb-batches\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/machines\/answers\/clear$/.test(url))return false;
 // The log-book handler rechecks the open stage and record revision under lock.
 if(verb==='DELETE'&&/^\/api\/log-books\/(?:vehicle|equipment|lmv)\/\d+$/.test(url))return false;
 // DLB has a separate handler with session/site, open-stage and revision checks.
 if(verb==='DELETE'&&/^\/api\/drill-log-books\/\d+$/.test(url))return false;
 // Alias revocation records a status change and audit history. The alias route
 // still requires administrator access and enforces its OTP setting.
 if(verb==='DELETE'&&/^\/api\/equipment-aliases\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(url))return false;
 if(verb==='DELETE')return true;
 if(!['POST','PUT','PATCH'].includes(verb))return false;
 // This existing workflow verifies request ownership, exact approval, expiry,
 // current record revisions and delivered OTP before its atomic soft deletion.
 if(/^\/api\/log-book-deletions\/[a-f0-9-]+\/(?:otp|confirm)$/i.test(url))return false;
 return /(?:^|\/)(?:purge|bulk-delete|clear)(?:\/|$)/i.test(url)||
  /^\/api\/log-retention(?:\/|$)/i.test(url)||
  /^\/api\/backups\/import\/restore$/i.test(url)||
  /^\/api\/cdir\/deletion-requests\/[^/]+\/approve$/i.test(url)||
  /(?:^|\/)[^/]*(?:delete|deletion-confirm)[^/]*(?:\/|$)/i.test(url)&&!/^\/api\/(?:log-book-deletions|cdir\/deletion-requests)(?:\/|$)/i.test(url);
}
export function enforceContentDeletionPolicy(req,res,next){
 if(contentDeletionBlocked(req.method,req.path))return res.status(403).json({error:CONTENT_DELETION_POLICY.message,code:'DELETION_APPROVAL_REQUIRED',recipient:CONTENT_DELETION_POLICY.recipient});
 next();
}

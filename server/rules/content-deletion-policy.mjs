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
 // One Present — 0 trips entry (asked on 19 Dec 2026: "Haan, bana do"). The handler takes the people who may save
 // such an entry, a site of their login and a written reason; only a zero-trip entry (never VTC Training, OD or a
 // Present from HR Pulse); the entry is kept in mis_shift_attendance_removed with who and why, and a day frozen by
 // attendance approval is refused by the database. Only this exact POST address.
 if(verb==='POST'&&url==='/api/shift-attendance/delete')return false;
 // The log-book handler rechecks the open stage and record revision under lock.
 if(verb==='DELETE'&&/^\/api\/log-books\/(?:vehicle|equipment|lmv)\/\d+$/.test(url))return false;
 // DLB has a separate handler with session/site, open-stage and revision checks.
 if(verb==='DELETE'&&/^\/api\/drill-log-books\/\d+$/.test(url))return false;
 // Alias revocation records a status change and audit history. The alias route
 // still requires administrator access and enforces its OTP setting.
 if(verb==='DELETE'&&/^\/api\/equipment-aliases\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(url))return false;
 // Owner, 6 Dec 2026. Given the list of buttons this guard still stopped although a screen sends them, and asked
 // "Should I open 1 to 6 and keep 7 stopped?", he answered: "Yes, open 1 to 6". Each line below is exactly the
 // address its screen sends; every handler keeps its own checks, and nothing near these addresses is opened. Item 7
 // of that list stays stopped: deleting a request or a request correction, clearing the Audit Trail and the login
 // history.
 // 1 · Final Attendance Roster › PH Master › Remove a holiday. This request only asks for the OTP of Mohit / Manish
 // Chadda: a written reason and the site of the login. The holiday leaves the calendar at /holidays/verify with that
 // OTP, and is kept with who, when and why.
 if(verb==='DELETE'&&/^\/api\/final-roster\/holidays\/\d{1,18}$/.test(url))return false;
 // 2 · Caliber ID Re-check, Caliber Punch Re-check and Trip cards › Undo of a correction, taking back "This card is
 // right" and taking back a chosen driver. The sites of the login. An Undo locks the card, is refused when the card
 // changed since, and puts the earlier person back. No line is erased: each is kept with its new status, and the
 // Audit Trail says who took it back and on which card.
 if(verb==='DELETE'&&/^\/api\/caliber-recheck\/(?:correction|confirm|pick)\/\d{1,18}$/.test(url))return false;
 // 3 · A Form Master › remove one line. The logins that may type a line or apply the A Form Excel; the Audit Trail
 // keeps who removed it, with the CMLL id and the site of the line.
 if(verb==='DELETE'&&/^\/api\/employee-master\/a-form\/line\/\d{1,18}$/.test(url))return false;
 // 4 · Automation Centre › unlink the Telegram channel of one automation. MIS administrators; the Audit Trail names
 // the automation, and a channel is linked again with a new code.
 if(verb==='DELETE'&&url==='/api/automation-centre/channel')return false;
 // 5 · Employee Transfer › remove a saved draft, or a transfer order attached and not sent yet. Only the login's own
 // draft and files; a file of a transfer already sent is never removed.
 if(verb==='DELETE'&&/^\/api\/cdir\/employee-transfers\/(?:drafts|files)\/\d{1,18}$/.test(url))return false;
 // 6 · User Sessions › force close one session (Admin or Super Admin, never the own session, Audit Trail); Backups ›
 // revoke one PC key (Admin or Super Admin, Audit Trail); profile › disconnect the login's own Telegram.
 if(verb==='DELETE'&&/^\/api\/(?:user-sessions|backups\/pc-keys)\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(url))return false;
 if(verb==='DELETE'&&url==='/api/telegram/link')return false;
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

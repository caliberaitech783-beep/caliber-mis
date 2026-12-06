import {isMisAdministrator} from './mis-admin-access.mjs';
// Match the authenticated login only; employee display names never grant access.
export function isSessionViewOnlyUser(session) {
  return String(session?.login || '').trim().toLowerCase() === 'mahakdudani';
}
export function canViewUserSessions(session) {
  if(session?.permissions?.separateMisCredentials)return isMisAdministrator(session);
  return isSessionViewOnlyUser(session) || (session?.role === 'super'
    && ['admin','super admin'].includes(String(session?.permissions?.adminLevel || '').trim().toLowerCase()));
}
// Force close on User Sessions. Owner, 6 Dec 2026: asked "Should MIS administrators get the Force close button on User
// Sessions?", he answered "Yes, add it". An MIS login force closes only as an MIS administrator (Login Details among its
// pages; the Admin label every MIS login carries gives nothing). The rest of the page stays view only for an MIS login:
// Message, Request access, Announce to all users and Delete old activity. The view-only login stays view only.
export function canForceCloseUserSessions(session) {
  if(isSessionViewOnlyUser(session))return false;
  if(session?.permissions?.separateMisCredentials)return isMisAdministrator(session);
  return session?.role === 'super'
    && ['admin','super admin'].includes(String(session?.permissions?.adminLevel || '').trim().toLowerCase());
}
export function requireUserSessionView(req,res,next) {
  if (canViewUserSessions(req.session)) return next();
  return res.status(403).json({error:'You do not have access to User Sessions.'});
}

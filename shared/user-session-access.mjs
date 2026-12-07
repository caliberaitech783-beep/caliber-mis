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
// pages; the Admin label every MIS login carries gives nothing). Request access and Delete old activity stay view only
// for an MIS login (Message and Announce: the next rule). The view-only login stays view only.
export function canForceCloseUserSessions(session) {
  if(isSessionViewOnlyUser(session))return false;
  if(session?.permissions?.separateMisCredentials)return isMisAdministrator(session);
  return session?.role === 'super'
    && ['admin','super admin'].includes(String(session?.permissions?.adminLevel || '').trim().toLowerCase());
}
// Announce to all users (with Withdraw) and Message on User Sessions. Owner, 7 Dec 2026: told that every login of
// Pulse-II is an MIS login and that both buttons were view only for all of them, so that nobody could send an
// announcement or a direct message, and asked "Who should be able to send announcements and direct messages?", he
// chose "MIS administrators". The same people as Force close: an MIS login only as an MIS administrator, any other login
// as Admin or Super Admin, the view-only login never.
export function canMessageUsers(session) {
  return canForceCloseUserSessions(session);
}
export function requireUserSessionView(req,res,next) {
  if (canViewUserSessions(req.session)) return next();
  return res.status(403).json({error:'You do not have access to User Sessions.'});
}

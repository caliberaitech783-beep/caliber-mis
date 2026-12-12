// People told on Telegram when a Fix it request starts and when it is resolved (owner, 12 Dec 2026: "all MIS
// members" sheet, 21 people). Kept in app_settings, not in this public code: each entry is a Pulse-II login or a
// mobile number, matched as for A25. The owner is always told too. Edited in Automation Centre > Fix it people.
import {normalizeHealthReportPeople,healthReportPeopleCheck} from './health-report-people.mjs';
import {resolveRecipients} from '../routes/equipment-pulse-mismatch.mjs';
import {ownerTelegramLogins} from './release-otp-delivery.mjs';

export const SPEED_FIX_PEOPLE_KEY='speed_fix_people';
const loginOf=value=>String(value??'').trim().toLowerCase();

export async function readSpeedFixPeople(pool){
 try{return normalizeHealthReportPeople((await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[SPEED_FIX_PEOPLE_KEY])).rows[0]?.setting_value||{});}
 catch{return normalizeHealthReportPeople({});}
}
export async function writeSpeedFixPeople(pool,input){
 const settings=normalizeHealthReportPeople(input);
 await pool.query('INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES($1,$2::jsonb,NOW()) ON CONFLICT(setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()',
  [SPEED_FIX_PEOPLE_KEY,JSON.stringify(settings)]);
 return settings;
}
export async function speedFixPeopleLogins(pool){
 const [owner,{people}]=await Promise.all([ownerTelegramLogins(pool).catch(()=>[]),readSpeedFixPeople(pool)]);
 const extra=people.length?(await resolveRecipients(pool,people)).logins:[];
 return [...new Set([...owner,...extra].map(loginOf).filter(Boolean))];
}
export const speedFixPeopleCheck=(pool,settings)=>healthReportPeopleCheck(pool,settings);

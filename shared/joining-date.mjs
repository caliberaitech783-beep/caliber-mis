// The date a person joined, for the public holiday rule (owner, 4 Dec 2026: a holiday before the first working day is
// never paid; creditHolidays in shared/final-roster.mjs).
// Owner, 4 Dec 2026: "we have to assume that people who have been imported from Excel, show their joining date as 1st Nov,
// if there is no joining date in the Excel imported from the ERP software". The joining date, in this order:
//   1. hr:       the joining form in HR Pulse (a person who joined through HR Pulse; the leave-od feed's `joinings`);
//   2. erp:      Employee Master's Date Of Joining, from the ERP's Excel (uploaded 21 Oct 2026) and the ERP copy that
//                followed it (YYYY-MM-DD);
//   3. assumed:  1 Nov 2026 (ASSUMED_JOINING), when neither holds a date. November 2026 is the first month of the Final
//                Attendance Roster and of the holiday lists, so the assumed date takes no holiday away.
export const ASSUMED_JOINING='2026-11-01';
export const JOINED_FROM=Object.freeze({hr:'HR Pulse joining form',erp:'ERP Excel (Employee Master)',assumed:'assumed: no joining date in HR Pulse or the ERP Excel'});

const MONTHS={jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,oct:10,nov:11,dec:12};
const pad=n=>String(n).padStart(2,'0');
const isoOf=(y,m,d)=>{
 if(y<1950||y>2100)return '';
 const at=new Date(Date.UTC(y,m-1,d));
 return at.getUTCFullYear()===y&&at.getUTCMonth()===m-1&&at.getUTCDate()===d?`${y}-${pad(m)}-${pad(d)}`:'';
};
// A joining date as Employee Master may hold it: 2026-11-09, 09-11-2026, 09/11/2026, 09.11.2026, 9-Nov-2026, an Excel
// day number (46335) or a Date. Anything else, or a year outside 1950-2100, is no date ('').
export function readJoiningDate(value){
 if(value instanceof Date)return Number.isNaN(value.getTime())?'':isoOf(value.getUTCFullYear(),value.getUTCMonth()+1,value.getUTCDate());
 const s=String(value??'').trim();let m;
 if(/^\d{5}(\.0+)?$/.test(s)){const at=new Date(Date.UTC(1899,11,30)+Math.trunc(Number(s))*86400000);return isoOf(at.getUTCFullYear(),at.getUTCMonth()+1,at.getUTCDate());}
 if((m=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/)))return isoOf(+m[1],+m[2],+m[3]);
 if((m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/)))return isoOf(+m[3],+m[2],+m[1]);
 if((m=s.match(/^(\d{1,2})[-\s]([a-z]{3})[a-z]*[-\s,]+(\d{4})$/i))&&MONTHS[m[2].toLowerCase()])return isoOf(+m[3],MONTHS[m[2].toLowerCase()],+m[1]);
 return '';
}

// The latest joining date of each number in [{number,date}] (a rejoin is the later date); numberOf reads the number.
export function latestJoinings(list=[],numberOf=line=>String(line?.number??'').trim()){
 const out=new Map();
 for(const line of list){const number=numberOf(line),date=readJoiningDate(line?.date);if(number&&date&&!(out.get(number)>=date))out.set(number,date);}
 return out;
}

// One person's joining date and where it came from: {date, from: 'hr'|'erp'|'assumed', label}.
export function joiningOf({hr='',erp=''}={}){
 const fromHr=readJoiningDate(hr),fromErp=readJoiningDate(erp);
 const from=fromHr?'hr':fromErp?'erp':'assumed';
 return {date:fromHr||fromErp||ASSUMED_JOINING,from,label:JOINED_FROM[from]};
}

// The report builds a worker thread may run (report-build-pool.mjs), by name. Each takes plain data and returns plain data.
import {buildManpowerWeek,manpowerCellsOf,otDaysPacked,otAnswerJson} from '../rules/manpower-week.mjs';
import {attendanceWeekJson,attendanceDaysPacked,attendanceAnswerJson} from '../rules/attendance-read.mjs';

export const REPORT_BUILDS={'manpower-week':buildManpowerWeek,'manpower-cells':manpowerCellsOf,'manpower-ot-days':otDaysPacked,'manpower-ot-answer':otAnswerJson,'attendance-week':attendanceWeekJson,'attendance-days':attendanceDaysPacked,'attendance-answer':attendanceAnswerJson};

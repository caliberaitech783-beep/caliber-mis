// The report builds a worker thread may run (report-build-pool.mjs), by name. Each takes plain data and returns plain data.
import {buildManpowerWeek,manpowerCellsOf,otDaysPacked,otAnswerJson,otherSiteDutiesJson,manpowerViewWeekPacked,manpowerViewsAnswerJson} from '../rules/manpower-week.mjs';
import {attendanceWeekJson,attendanceDaysPacked,attendanceAnswerJson,attendancePeopleMarks} from '../rules/attendance-read.mjs';

export const REPORT_BUILDS={'manpower-week':buildManpowerWeek,'manpower-cells':manpowerCellsOf,'manpower-ot-days':otDaysPacked,'manpower-ot-answer':otAnswerJson,'manpower-other-site':otherSiteDutiesJson,'manpower-view-week':manpowerViewWeekPacked,'manpower-view-answer':manpowerViewsAnswerJson,'attendance-week':attendanceWeekJson,'attendance-days':attendanceDaysPacked,'attendance-answer':attendanceAnswerJson,'attendance-people':attendancePeopleMarks};

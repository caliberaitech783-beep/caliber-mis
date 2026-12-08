import { compareDurationValues, isDurationColumn } from "./duration-sort.mjs";

// Row ordering shared by every sortable table (report tables and hand-drawn ones).
// Smart sorting (owner, 30 Nov 2026, sorting audit part 1): a column is read for
// what it holds, so ₹2,49,597 sorts after ₹41,110, "29 Nov 2026" and "November 2026"
// sort as dates, 2:05 pm after 11:00 am, and a blank or "—" stays at the bottom.
export const sortCollator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

// "Nov", "Nov.", "November", "Sept" → 0-11; anything else → -1.
function monthIndex(word) {
  const text = String(word || "").toLowerCase().replace(/\.$/, "");
  if (text.length < 3) return -1;
  const short = MONTHS.indexOf(text.slice(0, 3));
  if (short < 0) return -1;
  return text.length === 3 || text === "sept" || MONTH_NAMES[short] === text ? short : -1;
}

// "14:05", "14:05:30", "2:05 pm", "02:05 PM" → seconds after midnight; anything else → null.
function clockSeconds(text) {
  const match = String(text || "").trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap])\.?\s*m\.?$|^(\d{1,2}):(\d{2})(?::(\d{2}))?$/i);
  if (!match) return null;
  const twelve = Boolean(match[4]);
  let hour = Number(twelve ? match[1] : match[5]);
  const minute = Number(twelve ? match[2] : match[6]), second = Number((twelve ? match[3] : match[7]) || 0);
  if (minute > 59 || second > 59) return null;
  if (twelve) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (match[4].toLowerCase() === "p" ? 12 : 0);
  } else if (hour > 23) return null;
  return hour * 3600 + minute * 60 + second;
}

const fullYear = (year) => year.length === 2 ? 2000 + Number(year) : Number(year);

// A date with an optional time after it, as a number that sorts in time order.
function dateValue(year, month, day, time = "") {
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  const seconds = time ? clockSeconds(time.replace(/^[,\sT]+/, "")) : 0;
  if (seconds === null) return null;
  const stamp = Date.UTC(year, month, day);
  return Number.isNaN(stamp) ? null : stamp + seconds * 1000;
}

const AMOUNT = /^([-−]?)\s*(?:₹|rs\.?|inr)?\s*([-−]?)\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*(%|\/-)?$/i;

export function comparableValue(value) {
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  const text = String(value ?? "").trim();
  if (!text) return text;
  // Amounts and counts written as text, with ₹ and Indian commas, and percentages.
  const amount = text.match(AMOUNT);
  if (amount && !/,,|^,|,$/.test(amount[3]) && (!amount[3].includes(",") || /^\d{1,3}(?:,\d{2})*(?:,\d{3})?(?:\.\d+)?$|^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(amount[3]))) {
    const number = Number(amount[3].replaceAll(",", ""));
    if (Number.isFinite(number)) return amount[1] || amount[2] ? -number : number;
  }
  // 29-11-2026, 29/11/2026, 29-11-26, with an optional time.
  const indianDate = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:[,\s]+(.*))?$/);
  if (indianDate) {
    const stamp = dateValue(fullYear(indianDate[3]), Number(indianDate[2]) - 1, Number(indianDate[1]), indianDate[4]);
    if (stamp !== null) return stamp;
  }
  // 2026-11-29, 2026-11-29 14:05, 2026-11-29T14:05:00.
  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (isoDate) {
    const stamp = dateValue(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3]), isoDate[4]);
    if (stamp !== null) return stamp;
  }
  // 29 Nov 2026, 29-Nov-2026, 29 November 2026, 29 Nov 2026, 2:05 pm.
  const wordDate = text.match(/^(\d{1,2})(?:st|nd|rd|th)?[\s\-/]+([A-Za-z]{3,9}\.?)[\s\-/,]+(\d{4}|\d{2})(?:[,\s]+(.*))?$/);
  if (wordDate) {
    const stamp = dateValue(fullYear(wordDate[3]), monthIndex(wordDate[2]), Number(wordDate[1]), wordDate[4]);
    if (stamp !== null) return stamp;
  }
  // Nov 2026, November 2026, Nov-26: the month in calendar order.
  const monthLabel = text.match(/^([A-Za-z]{3,9}\.?)[\s\-/,']+(\d{4}|\d{2})$/);
  if (monthLabel && monthIndex(monthLabel[1]) >= 0) return Date.UTC(fullYear(monthLabel[2]), monthIndex(monthLabel[1]), 1);
  // A time of day alone: 2:05 pm after 11:00 am.
  const seconds = clockSeconds(text);
  if (seconds !== null) return seconds;
  return text;
}

// A cell with nothing in it: blank, or a dash standing for nothing.
export const emptySortValue = (value) => value === null || value === undefined || (typeof value === "string" && /^(?:|—|–|-|--|n\/a)$/i.test(value.trim()));

// Hand-drawn tables already keep their view in a sort key. Carry column filters in that same
// state so their existing handlers, rendered rows and print order stay together.
const TABLE_VIEW_PREFIX = '__table_view__:';
const tableSources = new WeakMap();
export function tableView(sort = {}) {
  if (typeof sort?.key === 'string' && sort.key.startsWith(TABLE_VIEW_PREFIX)) {
    try {
      const view = JSON.parse(sort.key.slice(TABLE_VIEW_PREFIX.length));
      if (view && typeof view.sort?.key === 'string' && view.filters && typeof view.filters === 'object')
        return {sort:view.sort,filters:Object.fromEntries(Object.entries(view.filters).filter(([,v])=>typeof v==='string'&&v))};
    } catch {}
  }
  return {sort:sort || {},filters:{}};
}
const viewRequest = (sort, filters) => TABLE_VIEW_PREFIX + JSON.stringify({sort:{...sort,key:sort?.key||'',direction:sort?.direction==='desc'?'desc':'asc'},filters});
export function columnFilterRequest(sort, key, value) {
  const view=tableView(sort), filters={...view.filters};
  if (value) filters[key]=value; else delete filters[key];
  return viewRequest(view.sort,filters);
}
export function columnSortRequest(sort,key,direction) {
  return viewRequest({key,direction},tableView(sort).filters);
}
const filterCellText = value => value==null?'':Array.isArray(value)?value.map(filterCellText).join(' · '):String(value).trim();
function matchesColumnFilter(value,filter) {
  let values=[filter];
  if(filter.startsWith('__any__:')){try{values=JSON.parse(filter.slice(8));}catch{return true;}}
  const text=filterCellText(value);
  return Array.isArray(values)&&values.some(v=>v==='__empty_table_filter_value__'?!text:text===v);
}
export function tableColumnValues(sort,key) {
  const source=sort && tableSources.get(sort);
  return source?[...new Set(source.rows.map(row=>filterCellText(source.valueForKey(row,key))))].sort(sortCollator.compare):[];
}
function filteredTableRows(rows,filters,valueForKey) {
  const entries=Object.entries(filters);
  return entries.length?rows.filter(row=>row?.total===true||row?.isTotal===true||row?.kind==='total'||entries.every(([key,filter])=>matchesColumnFilter(valueForKey(row,key),filter))):rows;
}

// One click on a heading: low to high first, then high to low, then back to the
// order the table opened in. A table that opened sorted by this column keeps going
// round between its two directions, so every click changes something.
export function nextSort(current = {}, key, initial = {}) {
  if(typeof key==='string'&&key.startsWith(TABLE_VIEW_PREFIX))return {key,direction:'asc'};
  const view=tableView(current);
  if(Object.keys(view.filters).length){const next=nextSort(view.sort,key,initial);return {key:viewRequest(next,view.filters),direction:'asc'};}
  current=view.sort;
  const opening = { key: initial?.key || "", direction: initial?.direction === "desc" ? "desc" : "asc" };
  if (!key) return opening;
  if (current?.key !== key) return { key, direction: "asc" };
  if (current.direction !== "desc") return { key, direction: "desc" };
  return opening.key === key ? { key, direction: "asc" } : opening;
}

// Custom sort (owner, 6 Dec 2026: "sorting option wherein I can [choose] which I want [first], which I want second"):
// a sort may carry `then`, the columns that order the lines the first column leaves equal. At most three columns.
export const SORT_LEVEL_MAX = 3;
// A table drawn by hand keeps its sort as { key, direction } and hands the heading only a key. Its custom sort
// (first, then, then) therefore travels inside the key itself: "site\u001fasc\u001edate\u001fdesc". Every reader
// goes through sortLevels, so sortRows sorts it whatever the table's own handler does with the direction.
const PACK_LEVEL = "\u001e", PACK_DIRECTION = "\u001f";
export function isPackedSort(key) { return String(key ?? "").includes(PACK_DIRECTION); }
export function packSort(levels = []) {
  return levels.filter((level) => level?.key).slice(0, SORT_LEVEL_MAX).map((level) => `${level.key}${PACK_DIRECTION}${level.direction === "desc" ? "desc" : "asc"}`).join(PACK_LEVEL);
}
function unpackSort(key) {
  return String(key).split(PACK_LEVEL).map((part) => { const at = part.lastIndexOf(PACK_DIRECTION); return at < 0 ? { key: part, direction: "asc" } : { key: part.slice(0, at), direction: part.slice(at + 1) }; });
}
// What the "+" of a heading asks for: the key to hand the table's own sort handler, or null when nothing changes.
// A column not in the sort is added after the others (three at most); the second or third column turns round on the
// next press and leaves the sort on the one after; the first column is changed from its heading, not from here.
export function addSortColumn(sort, key) {
  const view=tableView(sort);
  if(Object.keys(view.filters).length){const next=addSortColumn(view.sort,key);return next?viewRequest({key:next,direction:"asc"},view.filters):null;}
  const levels = sortLevels(sort), at = levels.findIndex((level) => level.key === key);
  if (!key || !levels.length || at === 0) return null;
  if (at < 0) return levels.length >= SORT_LEVEL_MAX ? null : packSort([...levels, { key, direction: "asc" }]);
  return packSort(levels[at].direction === "asc" ? levels.map((level, index) => index === at ? { key, direction: "desc" } : level) : levels.filter((_, index) => index !== at));
}
export function sortLevels(sort) {
  sort=tableView(sort).sort;
  if (!sort?.key) return [];
  const seen = new Set(), levels = [];
  for (const level of isPackedSort(sort.key) ? unpackSort(sort.key) : [sort, ...(Array.isArray(sort.then) ? sort.then : [])]) {
    const key = String(level?.key || "");
    if (!key || seen.has(key)) continue;
    seen.add(key);
    levels.push({ key, direction: level.direction === "desc" ? "desc" : "asc" });
    if (levels.length === SORT_LEVEL_MAX) break;
  }
  return levels;
}
// The sort a list of columns stands for: the first is the sort itself, the others its `then`.
export function sortFromLevels(levels = []) {
  const [first, ...then] = sortLevels({ key: levels[0]?.key, direction: levels[0]?.direction, then: levels.slice(1) });
  if (!first) return { key: "", direction: "asc" };
  return then.length ? { ...first, then } : first;
}
// "Site A→Z, then Date Z→A": said on the Sort button of a step.
export function sortLevelsLabel(sort, labelForKey = (key) => key) {
  return sortLevels(sort).map((level) => `${labelForKey(level.key)} ${level.direction === "desc" ? "Z→A" : "A→Z"}`).join(", then ");
}

// Two or three columns: each column is read as it is when sorted alone; lines equal in one go on to the next.
function sortRowsByLevels(rows, levels, valueForKey, durationSorting) {
  const read = levels.map((level) => ({ ...level, duration: Boolean(typeof durationSorting === "function" ? durationSorting(level.key) : durationSorting && isDurationColumn("", level.key)) }));
  return rows.map((row, index) => ({ row, index, cells: read.map((level) => {
    const raw = valueForKey(row, level.key);
    return { empty: !level.duration && emptySortValue(raw), value: level.duration ? raw : comparableValue(raw) };
  }) })).sort((left, right) => {
    for (let at = 0; at < read.length; at++) {
      const level = read[at], a = left.cells[at], b = right.cells[at];
      let result;
      if (level.duration) result = compareDurationValues(a.value, b.value, level.direction);
      else if (a.empty || b.empty) result = a.empty === b.empty ? 0 : a.empty ? 1 : -1;
      else {
        result = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : sortCollator.compare(String(a.value), String(b.value));
        if (level.direction === "desc") result = -result;
      }
      if (result) return result;
    }
    return left.index - right.index;
  }).map(({ row }) => row);
}

export function sortRows(rows, sort, valueForKey = (row, key) => row[key], durationSorting = true) {
  if(sort && typeof sort==='object')tableSources.set(sort,{rows,valueForKey});
  const view=tableView(sort);
  rows=filteredTableRows(rows,view.filters,valueForKey);
  sort=view.sort;
  if (!sort?.key) return rows;
  const levels = sortLevels(sort);
  if (levels.length > 1) return sortRowsByLevels(rows, levels, valueForKey, durationSorting);
  if (isPackedSort(sort.key)) return levels.length ? sortRows(rows, levels[0], valueForKey, durationSorting) : rows;
  const durationColumn = typeof durationSorting === "function" ? durationSorting(sort.key) : durationSorting && isDurationColumn("", sort.key);
  return rows.map((row, index) => {
    const raw = valueForKey(row, sort.key);
    // A duration column reads its own way (2d 0h 7m, minutes); the missing ones go last there too.
    return { row, index, empty: !durationColumn && emptySortValue(raw), value: durationColumn ? raw : comparableValue(raw) };
  }).sort((left, right) => {
    const a = left.value, b = right.value;
    if (durationColumn) return compareDurationValues(a, b, sort.direction) || left.index - right.index;
    // Rows with no value stay at the bottom whichever way the column is sorted.
    if (left.empty || right.empty) return left.empty === right.empty ? left.index - right.index : left.empty ? 1 : -1;
    let result;
    if (typeof a === "number" && typeof b === "number") result = a - b;
    else result = sortCollator.compare(String(a), String(b));
    if (!result) return left.index - right.index;
    return sort.direction === "asc" ? result : -result;
  }).map(({ row }) => row);
}

// Rows with no value (blank or "—") stay at the bottom in both directions,
// so a column like "Job card" does not open with a page of dashes.
// sortRows does this itself now; this name stays for the tables that ask for it.
export function sortRowsBlanksLast(rows, sort, valueForKey) {
  return sortRows(rows, sort, valueForKey, false);
}

import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ListFilter, Plus, X } from "lucide-react";
import { nextSort, sortRows, sortLevels, addSortColumn, SORT_LEVEL_MAX as LEVEL_MAX } from "./sort-rows.mjs";

export { sortCollator, comparableValue, nextSort, sortRows, sortRowsBlanksLast, sortLevels, sortFromLevels, sortLevelsLabel, SORT_LEVEL_MAX, packSort, isPackedSort, addSortColumn } from "./sort-rows.mjs";

// Shared click-a-heading sorting, so sorting looks and works the same on
// report tables and on hand-drawn tables (batch screens, dialogs).
// changeSort(key) with no direction is a heading click: low to high, high to low,
// then the order the table opened in (nextSort). A direction given sets it as asked.
export function useSortableRows(rows, defaultSort = "", valueForKey = (row, key) => row[key], durationSorting = true) {
  const initial = typeof defaultSort === "string" ? { key: defaultSort, direction: "asc" } : defaultSort;
  const [sort, setSort] = useState(() => initial);
  const sortedRows = useMemo(() => sortRows(rows, sort, valueForKey, durationSorting), [rows, sort, valueForKey, durationSorting]);
  // `then` is the second and third column of a custom sort (the sort box); a heading click goes back to one column.
  const changeSort = (key, direction, then) => setSort((current) => direction ? { key, direction, ...(key && Array.isArray(then) && then.length ? { then } : {}) } : nextSort(current, key, initial));
  return [sortedRows, sort, changeSort];
}

// `labelText` names the column in the button's tooltip when `label` holds markup (e.g. a heading with a <small> line).
// The third click (the column sorted high to low) asks for no sort: hand-drawn tables
// open unsorted, so that is the order they opened in; useSortableRows reads it the same way.
// Custom sort from the headings (owner, 6 Dec 2026): once one column is sorted, the other headings show a small "+"
// ("Then sort by ..."), or Shift+click the heading. The second and third column show their number; their small button
// turns them round and then takes them out. A plain click on any heading goes back to that one column.
// `multi={false}` keeps a heading to one column (a table that does not sort through sortRows).
export function SortableHeader({ label, labelText, sortKey, sort, onSort, filterIcon = true, multi = true, ...thProps }) {
  const levels = multi ? sortLevels(sort) : [], level = levels.findIndex((item) => item.key === sortKey), custom = levels.length > 1;
  const plain = sort.key === sortKey, active = plain || level >= 0, direction = level >= 0 ? levels[level].direction : sort.direction,
    Icon = active ? (direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  const name = labelText ?? (typeof label === "string" ? label : sortKey);
  const add = () => { const key = addSortColumn(sort, sortKey); if (key) onSort(key); };
  const canAdd = multi && levels.length > 0 && level < 0 && levels.length < LEVEL_MAX;
  return (
    <th {...thProps} className={[thProps.className, custom || canAdd ? "sort-th-multi" : ""].filter(Boolean).join(" ") || undefined} aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <button className={`sort-header ${active ? "active" : ""}`} onClick={(event) => event.shiftKey && multi && levels.length && level !== 0 ? add() : onSort(plain && sort.direction === "desc" ? "" : sortKey)} type="button" title={`Sort by ${name}`}>
        <span>{label}</span>{custom && level >= 0 && <b className="sort-level" data-level={level + 1} aria-hidden="true" />}<Icon aria-hidden="true" />{filterIcon && <ListFilter className="header-filter-icon" aria-hidden="true" />}
      </button>
      {canAdd && <button className="sort-then" type="button" onClick={add} title={`Then sort by ${name}`} aria-label={`Then sort by ${name}`}><Plus aria-hidden="true" /></button>}
      {custom && level > 0 && <button className="sort-then" type="button" onClick={add} title={direction === "asc" ? `Turn ${name} round (high to low)` : `Take ${name} out of the sort`} aria-label={direction === "asc" ? `Turn ${name} round` : `Take ${name} out of the sort`}>{direction === "asc" ? <ArrowUpDown aria-hidden="true" /> : <X aria-hidden="true" />}</button>}
    </th>
  );
}

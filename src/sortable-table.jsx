import React, { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ListFilter } from "lucide-react";
import { nextSort, sortFromLevels, sortRows } from "./sort-rows.mjs";

export { sortCollator, comparableValue, nextSort, sortRows, sortRowsBlanksLast, sortLevels, sortFromLevels, sortLevelsLabel, SORT_LEVEL_MAX } from "./sort-rows.mjs";

// Shared click-a-heading sorting, so sorting looks and works the same on
// report tables and on hand-drawn tables (batch screens, dialogs).
// changeSort(key) with no direction is a heading click: low to high, high to low,
// then the order the table opened in (nextSort). A direction given sets it as asked.
export function useSortableRows(rows, defaultSort = "", valueForKey = (row, key) => row[key], durationSorting = true) {
  const initial = typeof defaultSort === "string" ? { key: defaultSort, direction: "asc" } : defaultSort;
  const [sort, setSort] = useState(() => initial);
  const sortedRows = useMemo(() => sortRows(rows, sort, valueForKey, durationSorting), [rows, sort, valueForKey, durationSorting]);
  // `then` is the second and third column of a custom sort (the sort box); a heading click goes back to one column.
  const changeSort = (key, direction, then) => setSort((current) => direction ? sortFromLevels([{ key, direction }, ...(Array.isArray(then) ? then : [])]) : nextSort(current, key, initial));
  return [sortedRows, sort, changeSort];
}

// `labelText` names the column in the button's tooltip when `label` holds markup (e.g. a heading with a <small> line).
// The third click (the column sorted high to low) asks for no sort: hand-drawn tables
// open unsorted, so that is the order they opened in; useSortableRows reads it the same way.
export function SortableHeader({ label, labelText, sortKey, sort, onSort, filterIcon = true, ...thProps }) {
  const active = sort.key === sortKey,
    Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <th {...thProps} aria-sort={active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
      <button className={`sort-header ${active ? "active" : ""}`} onClick={() => onSort(active && sort.direction === "desc" ? "" : sortKey)} type="button" title={`Sort by ${labelText ?? (typeof label === "string" ? label : sortKey)}`}>
        <span>{label}</span><Icon aria-hidden="true" />{filterIcon && <ListFilter className="header-filter-icon" aria-hidden="true" />}
      </button>
    </th>
  );
}

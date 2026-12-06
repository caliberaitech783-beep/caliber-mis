import React from "react";
import { reportTime12 } from "../shared/report-time-format.mjs";
import { matchesDateRange, parseDateRange } from "./date-range-filter.mjs";
import { cellMatchesFilterValues } from "./multi-value-filter.mjs";
import { recordDateKey } from "./record-date-range.mjs";
import { isDurationColumn, compareDurationValues } from "./duration-sort.mjs";
import { sortRows } from "./sort-rows.mjs";
// The shared table takes its heading-click rule from here, beside its other table rules.
export { nextSort } from "./sort-rows.mjs";

// Re-exported so the shared table (and its test harness) read the serial column contract from one place.
export { SERIAL_COLUMN_KEY, SERIAL_COLUMN_LABEL } from "../shared/serial-column.mjs";

export function tableElements(children) {
  return React.Children.toArray(children).flatMap((child) =>
    React.isValidElement(child) ? child.type === React.Fragment ? tableElements(child.props.children) : [child] : [],
  );
}

// React elements are immutable, so a cell's text and a row's slots can be read
// once per element. Sorting, filtering, header values and exports all ask for the
// same cells many times in one render; large tables froze recomputing them.
const cellTextCache = new WeakMap();
const rowSlotCache = new WeakMap();

function elementText(node) {
  // Rich cells (for example the expandable Daily updates journal) can provide their complete
  // printable value explicitly instead of losing it when only their component children are read.
  if (node.props["data-export-value"] !== undefined) return String(node.props["data-export-value"] ?? "");
  if (node.type === "input") return node.props.type === "checkbox" ? (node.props.checked ? "Yes" : "No") : String(node.props.value ?? "");
  if (node.type === "select" || node.type === "textarea") return String(node.props.value ?? "");
  return tableCellText(node.props.children) || node.props.label || "";
}

export function tableCellText(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(tableCellText).filter(Boolean).join(" ");
  if (!React.isValidElement(node)) return "";
  let text = cellTextCache.get(node);
  if (text === undefined) {
    text = elementText(node);
    cellTextCache.set(node, text);
  }
  return text;
}

export function tableSlots(row) {
  let slots = rowSlotCache.get(row);
  if (!slots) {
    slots = tableElements(row.props.children).flatMap((cell, index) =>
      Array.from({ length: Math.max(1, Number(cell.props.colSpan) || 1) }, () => ({ cell, index })),
    );
    rowSlotCache.set(row, slots);
  }
  return slots;
}

// Change presentation only: model values and data-sort-value remain untouched.
function timeFirstCell(node) {
  if (typeof node === "string") return reportTime12(node);
  if (Array.isArray(node)) return node.map(timeFirstCell);
  if (!React.isValidElement(node) || ["input", "select", "textarea"].includes(node.type)) return node;
  return React.cloneElement(node, {}, timeFirstCell(node.props.children));
}

export function projectTableRow(row, indices) {
  const slots = tableSlots(row);
  const groups = [];
  for (const index of indices) {
    const slot = slots[index];
    if (!slot) continue;
    const last = groups.at(-1);
    if (last?.index === slot.index) last.span++;
    else groups.push({ ...slot, span: 1 });
  }
  return React.cloneElement(row, {}, groups.map(({ cell, index, span }, position) =>
    React.cloneElement(cell, { key: `${cell.key || index}:${position}`, ...(cell.props.colSpan || span > 1 ? { colSpan: span } : {}) }, cell.type === "td" ? timeFirstCell(cell.props.children) : cell.props.children),
  ));
}

export function tableModel(children) {
  const sections = tableElements(children);
  const head = sections.find((section) => section.type === "thead");
  const header = head && tableElements(head.props.children).at(-1);
  const columns = header ? tableSlots(header).map(({ cell }, index) => ({
    key: String(cell.props.sortKey ?? `${index}:${tableCellText(cell)}`),
    label: cell.props.label || tableCellText(cell) || `Column ${index + 1}`,
    index,
    header: cell,
    value: (row) => tableCellText(tableSlots(row)[index]?.cell).trim(),
    // Cells may carry data-sort-value (raw date, minutes, etc.) so sorting is not limited to display text.
    sortValue: (row) => {
      const cell = tableSlots(row)[index]?.cell;
      const raw = cell?.props?.["data-sort-value"];
      return raw === undefined || raw === null ? tableCellText(cell).trim() : raw;
    },
  })) : [];
  return { sections, columns };
}

export function isJobReferenceColumn(column) {
  return /^job\s+ref(?:erence)?s?\.?$/i.test(String(column?.label || "").trim());
}

export function prioritizeJobReferenceColumns(columns) {
  const jobReferences = columns.filter(isJobReferenceColumn);
  if (!jobReferences.length) return columns;
  return [...jobReferences, ...columns.filter((column) => !isJobReferenceColumn(column))];
}

export function ensureJobReferenceVisibleKeys(keys, columns) {
  // Keep the default Shift-first layout, but never override an explicit move or hide.
  if(keys[0]==='requestShift' && columns.some(column=>column.key==='requestShift'))return ['requestShift',...ensureJobReferenceVisibleKeys(keys.filter(key=>key!=='requestShift'),columns.filter(column=>column.key!=='requestShift'))];
  const jobKeys = columns.filter(isJobReferenceColumn).map((column) => column.key);
  if (!jobKeys.length) return keys;
  const requested = keys.length ? keys : columns.map((column) => column.key);
  return [...jobKeys, ...requested.filter((key) => !jobKeys.includes(key))];
}

// Keep original indices so headers, values, filters and exports stay aligned.
export function requestColumnsInWorkflowOrder(columns, actionsFirst = false) {
  const priorities = ["days of breakdown", "days of bd", "status", "door no.", "site location", "repair category", "reason"];
  const rank = (column) => {
    const label = column.label.trim().toLowerCase();
    const index = priorities.indexOf(label);
    return index < 0 ? priorities.length : index;
  };
  const ordered = prioritizeJobReferenceColumns(dateColumnsFirst([...columns].sort((a, b) => rank(a) - rank(b)), false));
  if (!actionsFirst) return ordered;
  // Maintenance and MIS workflow tables lead with a fixed layout (the table adds Sr. No. in front),
  // while Job reference stays mandatory near the front of the report.
  const leading = [
    /^job\s+ref(?:erence)?s?\.?$/i,
    /^(?:machine\s*\/\s*)?door\s*(?:no\.?|number)$/i,
    /^status$/i,
    /^actions$/i,
    /^(?:started|production date and time)$/i,
    /^etc$/i,
    /^days of (?:breakdown|bd)$/i,
    /^time left for etc$/i,
    /^(?:(?:breakdown|bd) reason|reason of (?:breakdown|bd)|reason)$/i,
    /^(?:(?:breakdown|bd) type|type of (?:breakdown|bd)|repair category)$/i,
    /^equipment group$/i,
    /^make$/i,
    /^model$/i,
    /^daily remarks$/i,
    /^work completion action taken$/i,
    /^delayed reason$/i,
  ];
  const lead = leading.flatMap((pattern) => ordered.filter((column) => pattern.test(column.label.trim())));
  return [...lead, ...ordered.filter((column) => !lead.includes(column))];
}

// Closed history and MIS requests read the closing time beside Started, in the table, its exports and prints.
// Columns come from FilterableHeader keys (start / closedAt) or from plain heading text; the idle date, when shown, stays between them.
export function closedTimeAfterStartedColumns(columns) {
  const labelOf = (column) => String(column?.label || "").trim().toLowerCase();
  const isClosedTime = (column) => column.key === "closedAt" || /^(?:closed time|closing time|maintenance closing time)$/.test(labelOf(column));
  const isStarted = (column) => column.key === "start" || /^(?:started|production date and time)$/.test(labelOf(column));
  const closed = columns.findIndex(isClosedTime);
  if (closed < 0 || !columns.some(isStarted)) return columns;
  const [column] = columns.splice(closed, 1);
  let target = columns.findIndex(isStarted) + 1;
  while (["etc", "idle vehicle date"].includes(labelOf(columns[target]))) target += 1;
  columns.splice(target, 0, column);
  return columns;
}

export function jobReferenceColumnsLast(columns) {
  let ordered = prioritizeJobReferenceColumns(columns);
  // Apply the same adjacent-field layout to tables, printing and exports without changing source indices.
  const moveAfter = (anchor, matches) => {
    const target = ordered.find(anchor);
    const moving = ordered.filter(matches);
    if (!target || !moving.length) return;
    ordered = ordered.filter((column) => !matches(column));
    ordered.splice(ordered.indexOf(target) + 1, 0, ...moving);
  };
  moveAfter(({label}) => /^status$/i.test(label.trim()), ({label}) => /^(?:machine\s*\/\s*)?door\s*(?:no\.?|number)$/i.test(label.trim()));
  moveAfter(({label}) => /^status$/i.test(label.trim()), ({label}) => /^(?:current location|request site)$/i.test(label.trim()));
  const isBreakdownDays = ({label}) => /^days of (?:breakdown|bd)$/i.test(label.trim());
  // Workflow tables can supply reason before type; enforce type then reason in every table.
  moveAfter(isBreakdownDays, ({label}) => /^(?:reason of (?:breakdown|bd)|(?:breakdown|bd) reason|reason)$/i.test(label.trim()));
  moveAfter(isBreakdownDays, ({label}) => /^(?:type of (?:breakdown|bd)|(?:breakdown|bd) type|repair category)$/i.test(label.trim()));
  moveAfter(({label}) => /^(?:reason of (?:breakdown|bd)|(?:breakdown|bd) reason)$/i.test(label.trim()), ({label}) => /^(?:(?:opening|closing)\s+)?(?:hmr|kmr)$/i.test(label.trim()));
  return ordered;
}

export function dateColumnsFirst(columns, statusFirst = true) {
  const isDate = ({ key, label }) => {
    if (key === "etc" || label.trim().toLowerCase() === "etc") return true;
    if (/^(start|end|date|time|occurredAt|createdAt|updatedAt|closedAt|verifiedAt|firstTripAt|acceptedAt|arrivalFlaggedAt|misFlaggedAt)$/.test(key)) return true;
    const text = label.trim().toLowerCase();
    if (/\b(by|duration|waiting|delay|left|turn ?around|tat)\b/.test(text)) return false;
    return /\b(date|time|timestamp)\b/.test(text)
      || /^(started|closed|accepted|created|updated|ticket created|vehicle received|red flag raised)$/.test(text)
      || /\b(at|on)$/.test(text);
  };
  // General tables lead with status; workflow tables opt into dates first and their own field order.
  const isStatus = ({ key, label }) => statusFirst && (/^status$/i.test(String(key).replace(/^\d+:/, "")) || label.trim().toLowerCase() === "status");
  return [
    ...columns.filter(isStatus),
    ...columns.filter((column) => !isStatus(column) && isDate(column)),
    ...columns.filter((column) => !isStatus(column) && !isDate(column)),
  ];
}

export function selectTableRows(rows, columns, filters, sort) {
  const filtered = rows.filter((row) => columns.every((column) => {
    const expected = filters[column.key];
    if (!expected) return true;
    const range = parseDateRange(expected);
    if (range) return matchesDateRange(recordDateKey(column.sortValue?.(row)) || recordDateKey(column.value(row)), range);
    return cellMatchesFilterValues(column.value(row), expected);
  }));
  const column = columns.find((item) => item.key === sort.key);
  if (!column) return filtered;
  // A custom sort of two or three columns: each column read as it is when sorted alone.
  if (Array.isArray(sort.then) && sort.then.length) {
    const byKey = new Map(columns.map((item) => [item.key, item]));
    return sortRows(filtered, sort, (row, key) => { const item = byKey.get(key); return item ? (item.sortValue ? item.sortValue(row) : item.value(row)) : ""; }, (key) => isDurationColumn(byKey.get(key)?.label, key));
  }
  const sortValue = (row) => column.sortValue ? column.sortValue(row) : column.value(row);
  if (isDurationColumn(column.label, column.key)) return [...filtered].sort((a, b) => compareDurationValues(sortValue(a), sortValue(b), sort.direction));
  // Smart sorting (₹ amounts, word dates, months, times); rows without a value ("—" or blank)
  // stay at the bottom whichever way the column is sorted.
  return sortRows(filtered, sort, (row) => sortValue(row), false);
}

export function tableExportModel(rows, columns, visibleKeys, filters = {}, sort = { key: "", direction: "asc" }) {
  const printableKeys = ensureJobReferenceVisibleKeys(visibleKeys, columns);
  return {
    // A heading marked data-smart-print-skip (row buttons, tick boxes) shows on screen but is never printed or exported.
    columns: printableKeys.map((key) => columns.find((column) => column.key === key)).filter((column) => column && column.header?.props?.["data-smart-print-skip"] === undefined),
    rows: selectTableRows(rows, columns, filters, sort),
  };
}

function readStorage(key) {
  try { return typeof localStorage === "undefined" ? null : localStorage.getItem(key); } catch { return null; }
}
function writeStorage(key, value) {
  try { if (typeof localStorage === "undefined") return; if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* storage unavailable (private mode, quota) */ }
}
// The saved arrangement holds the chosen keys and the full key set at the time, so a column the user hid
// stays hidden while a column added to the table later is appended rather than lost.
export function restoreColumnOrder(storageKey, defaultKeys) {
  const raw = readStorage(storageKey);
  if (!raw) return defaultKeys;
  try {
    const saved = JSON.parse(raw);
    const visible = Array.isArray(saved) ? saved : Array.isArray(saved?.visible) ? saved.visible : null;
    const all = Array.isArray(saved?.all) ? saved.all : visible;
    if (!visible) return defaultKeys;
    const known = visible.filter((key) => defaultKeys.includes(key));
    if (!known.length) return defaultKeys;
    return [...known, ...defaultKeys.filter((key) => !all.includes(key))];
  } catch { return defaultKeys; }
}
export function storeColumnOrder(storageKey, keys, defaultKeys) {
  const isDefault = keys.length === defaultKeys.length && keys.every((key, index) => key === defaultKeys[index]);
  writeStorage(storageKey, isDefault ? null : JSON.stringify({ visible: keys, all: defaultKeys }));
}

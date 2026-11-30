import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { comparableValue, nextSort, sortRows, emptySortValue } from "../src/sort-rows.mjs";
import { tableModel, selectTableRows } from "../src/table-actions-model.mjs";
import React from "react";

// Owner, 30 Nov 2026 (sorting audit, part 1): one shared smart sort for every table.
const order = (values, direction = "asc") => sortRows(values.map((value) => ({ value })), { key: "value", direction }, (row) => row.value, false).map((row) => row.value);

test("amounts written with ₹ and Indian commas sort by value", () => {
  assert.deepEqual(order(["₹1,00,000", "₹2,49,597", "₹9,850", "₹41,110"]), ["₹9,850", "₹41,110", "₹1,00,000", "₹2,49,597"]);
  assert.deepEqual(order(["1,00,000", "9,850", "41,110.50", "-₹500", "0"]), ["-₹500", "0", "9,850", "41,110.50", "1,00,000"]);
  assert.deepEqual(order(["1,000,000", "25,000", "2,50,000"], "desc"), ["1,000,000", "2,50,000", "25,000"]);
  assert.equal(comparableValue("Rs. 1,250/-"), 1250);
  assert.equal(comparableValue("12.5%"), 12.5);
  assert.deepEqual(order(["100%", "7.5%", "45 %"]), ["7.5%", "45 %", "100%"]);
});

test("dates in every written form and months sort in calendar order", () => {
  assert.deepEqual(order(["29 Nov 2026", "3 Dec 2026", "1 Nov 2026", "15-Oct-2026"]), ["15-Oct-2026", "1 Nov 2026", "29 Nov 2026", "3 Dec 2026"]);
  assert.deepEqual(order(["29-11-2026", "03-12-2026", "01/11/2026"]), ["01/11/2026", "29-11-2026", "03-12-2026"]);
  assert.deepEqual(order(["Jan 2027", "Nov 2026", "December 2026", "Sept 2026"]), ["Sept 2026", "Nov 2026", "December 2026", "Jan 2027"]);
  assert.deepEqual(order(["29 Nov 2026, 2:05 pm", "29 Nov 2026, 11:00 am", "29 Nov 2026 09:30"]), ["29 Nov 2026 09:30", "29 Nov 2026, 11:00 am", "29 Nov 2026, 2:05 pm"]);
  assert.deepEqual(order(["2026-11-29 14:05", "2026-11-29T08:00:00", "2026-11-28"]), ["2026-11-28", "2026-11-29T08:00:00", "2026-11-29 14:05"]);
  assert.equal(typeof comparableValue("Novelty 2026"), "string", "a word that only starts like a month stays a word");
});

test("times of day, IDs with numbers and Shift labels sort as people read them", () => {
  assert.deepEqual(order(["2:05 pm", "11:00 am", "12:15 am", "18:30"]), ["12:15 am", "11:00 am", "2:05 pm", "18:30"]);
  assert.deepEqual(order(["CMPL101", "CMPL2", "CMPL10"]), ["CMPL2", "CMPL10", "CMPL101"]);
  assert.deepEqual(order(["Shift C", "Shift A", "Shift B"]), ["Shift A", "Shift B", "Shift C"]);
  assert.deepEqual(order(["V-840", "V-1840", "V-84"]), ["V-84", "V-840", "V-1840"]);
});

test("a blank or a dash goes to the bottom in both directions", () => {
  assert.deepEqual(order(["₹500", "—", "₹90", "", "-", "₹1,200"]), ["₹90", "₹500", "₹1,200", "—", "", "-"]);
  assert.deepEqual(order(["₹500", "—", "₹90", "", "₹1,200"], "desc"), ["₹1,200", "₹500", "₹90", "—", ""]);
  for (const blank of [null, undefined, "", " ", "—", "-", "–", "N/A"]) assert.ok(emptySortValue(blank), String(blank));
  for (const value of [0, false, "0", "A"]) assert.ok(!emptySortValue(value), String(value));
});

test("one click: low to high, high to low, then the order the table opened in", () => {
  const opened = { key: "", direction: "asc" };
  let sort = opened;
  sort = nextSort(sort, "amount", opened); assert.deepEqual(sort, { key: "amount", direction: "asc" });
  sort = nextSort(sort, "amount", opened); assert.deepEqual(sort, { key: "amount", direction: "desc" });
  sort = nextSort(sort, "amount", opened); assert.deepEqual(sort, opened, "third click goes back");
  // A table that opened sorted (time taken, highest first) goes back to that order on the third click.
  const byTime = { key: "breakdownDays", direction: "desc" };
  sort = nextSort(byTime, "site", byTime); assert.deepEqual(sort, { key: "site", direction: "asc" });
  sort = nextSort(sort, "site", byTime); assert.deepEqual(sort, { key: "site", direction: "desc" });
  sort = nextSort(sort, "site", byTime); assert.deepEqual(sort, byTime);
  // Clicking the column it opened with changes something every time.
  assert.deepEqual(nextSort(byTime, "breakdownDays", byTime), { key: "breakdownDays", direction: "asc" });
  assert.deepEqual(nextSort({ key: "breakdownDays", direction: "asc" }, "breakdownDays", byTime), { key: "breakdownDays", direction: "desc" });
});

test("a report's total line stays at the bottom, also where the report did not name it", () => {
  const main = readFileSync(new URL("../src/main.jsx", import.meta.url), "utf8");
  const source = main.slice(main.indexOf("const TOTAL_LINE_TEXT"), main.indexOf("function tableFilterText("));
  const reportTotalLine = new Function("tableFilterText", `${source}; return reportTotalLine;`)((value) => String(value ?? "").trim());
  const columns = [{ key: "site", value: (row) => row.site }];
  const total = reportTotalLine(undefined, undefined, columns);
  for (const row of [{ site: "All sites" }, { site: "Total" }, { site: "Grand total" }, { site: "Majri OC", total: true }, { site: "x", kind: "total" }]) assert.ok(total(row), JSON.stringify(row));
  assert.ok(!total({ site: "Majri OC" }));
  assert.ok(!reportTotalLine(undefined, (row) => row.sub, columns)({ site: "Total", sub: true }), "a subtotal inside a group stays in its group");
  const named = () => true;
  assert.equal(reportTotalLine(named, undefined, columns), named, "a report that names its total line keeps its own rule");
  assert.match(main, /const totalLine = reportTotalLine\(isTotalRow, isSubtotalRow, columns\), totalRows = rows\.filter\(totalLine\);/);
});

test("shared Actions tables, Smart Print and Excel take the same smart order", () => {
  const h = React.createElement;
  const { columns } = tableModel(h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "To pay"))));
  const rows = [["a", "₹1,00,000"], ["b", "—"], ["c", "₹9,850"], ["d", "₹41,110"]].map(([key, pay]) => h("tr", { key }, h("td", {}, key), h("td", {}, pay)));
  assert.deepEqual(selectTableRows(rows, columns, {}, { key: columns[1].key, direction: "asc" }).map((row) => row.key), ["c", "d", "a", "b"]);
  assert.deepEqual(selectTableRows(rows, columns, {}, { key: columns[1].key, direction: "desc" }).map((row) => row.key), ["a", "d", "c", "b"]);
});

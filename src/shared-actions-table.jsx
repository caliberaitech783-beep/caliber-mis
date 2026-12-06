import { groupReportRows, reportSite, reportAsset, reportCount, splitReportSite } from "./site-report.mjs";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import RecordDateRange from "./record-date-range.jsx";
import { primaryRecordDateColumn } from "./record-date-range.mjs";
import { defaultDurationSort } from "./duration-sort.mjs";
import { nextSort, tableElements, tableCellText, tableModel, projectTableRow, selectTableRows, tableExportModel, dateColumnsFirst, jobReferenceColumnsLast, requestColumnsInWorkflowOrder, closedTimeAfterStartedColumns, SERIAL_COLUMN_KEY, SERIAL_COLUMN_LABEL, restoreColumnOrder, storeColumnOrder, ensureJobReferenceVisibleKeys } from "./table-actions-model.mjs";
import { mobileTablePageSize } from "./mobile-performance.mjs";
import { useTableLayouts, TableLayoutSelect } from "./table-layouts.jsx";
import { useColumnPreferences } from "./use-column-preferences.jsx";
import "./table-actions.css";
import "./sortable-table.css";

const isDataRow = (row) => !(tableElements(row.props.children).length === 1 && Number(tableElements(row.props.children)[0]?.props.colSpan) > 1);
// Every table renders in windows: phones keep their 25-row pages, desktops draw
// 100 rows and add the next 100 as the user scrolls near the end. Sorting,
// filters, counts, exports and print still use every row.
const DESKTOP_TABLE_PAGE_SIZE = 100;
const sharedTablePageSize = () => (typeof mobileTablePageSize === "function" ? mobileTablePageSize() : 0) || DESKTOP_TABLE_PAGE_SIZE;

export default function SharedActionsTable({ onFilteredRows = null, toolbarAfterDate = null, toolbarAfterCount = null, columnTransform = null, closedTimeAfterStarted = false, groupBySite = false, children, Menu, ColumnsDialog, SortDialog, FilterDialog, ExportMenu, FilterableHeader = null, exportTitle = "", printTitle = "", toolbarTarget = null, toolbarPortal = false, summaryTarget = null, defaultDateToday = false, recordDateFilter = null, disableDateColumnFilter = false, preserveColumnOrder = false, printReport = null, SavedReports = null, showRowNumbers = true, onClearToolbarFilters = null, ...tableProps }) {
  const { sections, columns: originalColumns } = tableModel(children);
  const isWorkflowTable = /\b(workflow-table|breakdown-table-auto-fit)\b/.test(tableProps.className || "");
  const columns = preserveColumnOrder ? jobReferenceColumnsLast(originalColumns) : isWorkflowTable ? requestColumnsInWorkflowOrder(originalColumns, /\bworkflow-table\b/.test(tableProps.className || "")) : jobReferenceColumnsLast(dateColumnsFirst(originalColumns));
  if (/\bdashboard-location-dates\b/.test(tableProps.className || "")) {
    const location = columns.find(column => /^(current location|request site)$/i.test(column.label.trim()));
    if (location) {
      const labels = location.label.trim().toLowerCase() === "request site"
        ? ["started", "closed", "mis verified at", "first trip time"] : ["started"];
      const dates = labels.flatMap(label => columns.filter(column => column.label.trim().toLowerCase() === label));
      for (const column of dates) columns.splice(columns.indexOf(column), 1);
      columns.splice(columns.indexOf(location) + 1, 0, ...dates);
    }
  }
  if (closedTimeAfterStarted) closedTimeAfterStartedColumns(columns);
  if (tableProps["data-verification-last"] === "true") {
    const verification = ["mis verified at", "first trip time"].flatMap(label => columns.filter(column => column.label.trim().toLowerCase() === label));
    for (const column of verification) columns.splice(columns.indexOf(column), 1);
    columns.push(...verification);
  }
  const idleDate = columns.find(column => column.label === "Idle Vehicle Date");
  const started = columns.find(column => /^(started|production date and time)$/i.test(column.label.trim()));
  if (idleDate && started) {
    columns.splice(columns.indexOf(idleDate), 1);
    columns.splice(columns.indexOf(started) + 1, 0, idleDate);
  }
  const idleReason = columns.find(column => /^idle reason$/i.test(column.label.trim()));
  if (idleDate && idleReason) {
    columns.splice(columns.indexOf(idleReason), 1);
    columns.splice(columns.indexOf(idleDate) + 1, 0, idleReason);
    const idleDays = columns.find(column => /^days of idle$/i.test(column.label.trim()));
    if (idleDays) {
      columns.splice(columns.indexOf(idleDays), 1);
      columns.splice(columns.indexOf(idleReason) + 1, 0, idleDays);
    }
  }
  if (columnTransform) columns.splice(0, columns.length, ...columnTransform(columns));
  const shiftColumn=columns.find(column=>column.key==='requestShift');
  if(shiftColumn)columns.splice(0,columns.length,shiftColumn,...columns.filter(column=>column!==shiftColumn));
  const responsibilityColumn=columns.find(column=>column.key==='oemResponsibility');
  if(responsibilityColumn){columns.splice(columns.indexOf(responsibilityColumn),1);columns.splice(shiftColumn?1:0,0,responsibilityColumn);}
  const schema = columns.map((column) => column.key).join("|");
  return <TableView key={schema} {...{ sections, columns, onFilteredRows, toolbarAfterCount, toolbarAfterDate, groupBySite, Menu, ColumnsDialog, SortDialog, FilterDialog, ExportMenu, FilterableHeader, exportTitle, printTitle, toolbarTarget, toolbarPortal, summaryTarget, defaultDateToday, recordDateFilter, disableDateColumnFilter, showRowNumbers, printReport, SavedReports, onClearToolbarFilters, tableProps }} />;
}

function TableView({ sections, columns, onFilteredRows, toolbarAfterCount, toolbarAfterDate, groupBySite, Menu, ColumnsDialog, SortDialog, FilterDialog, ExportMenu, FilterableHeader, exportTitle, printTitle, toolbarTarget, toolbarPortal, summaryTarget, defaultDateToday, recordDateFilter, disableDateColumnFilter, showRowNumbers, printReport, SavedReports, onClearToolbarFilters, tableProps }) {
  // Remember applied columns per account/schema, independent of changing report titles.
  const allColumnKeys = useMemo(() => {
    const allColumnKeys = columns.map((column) => column.key);
    return allColumnKeys;
  }, [columns]);
  const [storedVisible, setVisibleState] = useColumnPreferences("shared-table", columns);
  const visible = ensureJobReferenceVisibleKeys(storedVisible, columns);
  const leadingCount=visible[0]==='requestShift'?(visible[1]==='oemResponsibility'?2:1):0;
  const withNumberCell=(cells,number)=>[...cells.slice(0,leadingCount),number,...cells.slice(leadingCount)];
  const setVisible = (keys) => {
    const next = ensureJobReferenceVisibleKeys(keys, columns);
    setVisibleState(next);
  };
  // The column schema identifies this table type; site/date headings can change without hiding its layouts.
  const layoutStore = useTableLayouts("shared-table", columns);
  const [filters, setFilters] = useState({});
  const [{ selectedSite }, setSiteSelection] = useState({ selectedSite: "" });
  const selectSite = (site) => setSiteSelection({ selectedSite: site });
  const externalSort = columns.find((column) => column.header.props.sort)?.header.props.sort;
  const defaultSort = defaultDurationSort(columns);
  // Tables with their own header callbacks own their sorting, including a user's manual choice.
  const [sort, setSort] = useState(() => externalSort ? { key: "", direction: "asc" } : defaultSort);
  const [dialog, setDialog] = useState("");
  // "save" | "saved" while a saved-report dialog is open (see SavedReports).
  const [savedReportDialog, setSavedReportDialog] = useState("");
  // Which plain column heading currently shows its sort-and-filter popover.
  const [openFilter, setOpenFilter] = useState(null);
  const [pageSize] = useState(sharedTablePageSize);
  const [visibleRowLimit, setVisibleRowLimit] = useState(sharedTablePageSize);
  useEffect(() => {
    if (!openFilter) return undefined;
    const closeFilter = (event) => {
      if (!event.target.closest?.(".column-filter-header, .column-filter-popover")) setOpenFilter(null);
    };
    document.addEventListener("pointerdown", closeFilter);
    return () => document.removeEventListener("pointerdown", closeFilter);
  }, [openFilter]);
  const indices = useMemo(() => visible.map((key) => columns.find((column) => column.key === key)?.index).filter((index) => index !== undefined), [visible, columns]);
  const rows = useMemo(() => sections.filter((section) => section.type === "tbody").flatMap((section) => tableElements(section.props.children)), [sections]);
  const dataRows = useMemo(() => rows.filter(isDataRow), [rows]);
  const dateColumn = useMemo(() => primaryRecordDateColumn(columns), [columns]);
  const disabledDateKey = disableDateColumnFilter ? dateColumn?.key : undefined;
  const filterableColumns = useMemo(() => columns.filter((column) => column.key !== disabledDateKey), [columns, disabledDateKey]);
  const effectiveFilters = useMemo(() => Object.fromEntries(filterableColumns.map((column) => [column.key, column.header.props.onFilterChange ? column.header.props.filterValue || "" : filters[column.key] || ""])), [filterableColumns, filters]);
  const updateFilter = (key, value) => {
    if (key === disabledDateKey) return;
    const column = columns.find((item) => item.key === key);
    if (column?.header.props.onFilterChange) column.header.props.onFilterChange(value);
    else setFilters((current) => ({ ...current, [key]: value }));
  };
  const clearFilters = () => {
    setFilters({});
    selectSite("");
    columns.forEach((column) => { if (column.header.props.filterValue) column.header.props.onFilterChange?.(""); });
    onClearToolbarFilters?.();
  };
  // No direction is a heading click: low to high, high to low, then the opening order (nextSort).
  // `then` comes from the sort box only: the second and third column of a custom sort.
  const applySort = (key, direction, then) => {
    const column = columns.find((item) => item.key === key);
    const external = column?.header.props.onSort || (!key && columns.find((item) => item.header.props.onSort)?.header.props.onSort);
    if (external) { setSort({ key: "", direction: "asc" }); external(key, direction); }
    else setSort((current) => direction || !key ? { key, direction: direction || "asc", ...(key && Array.isArray(then) && then.length ? { then } : {}) } : nextSort(current, key, defaultSort));
    setDialog("");
  };
  const localFilters = Object.fromEntries(filterableColumns.filter((column) => !column.header.props.onFilterChange).map((column) => [column.key, filters[column.key]]));
  const availableBodySelections = new Map(sections.filter((section) => section.type === "tbody").map((section) => {
    const sectionRows = tableElements(section.props.children), actual = sectionRows.filter(isDataRow);
    const selected = actual.length ? selectTableRows(actual, columns, localFilters, sort) : sectionRows;
    return [section, groupBySite && actual.length ? groupReportRows(selected, reportSite, reportAsset, dataRows.map(reportSite)).flatMap(group => group.rows) : selected];
  }));
  const availableRows = [...availableBodySelections.values()].flat().filter(isDataRow);
  const siteSummary = groupBySite ? groupReportRows(availableRows, reportSite, reportAsset) : [];
  const brandOf = row => String(row.props["data-report-brand"] || "").trim().replace(/\s+/g, " ").toUpperCase();
  const brandSummary = groupBySite ? [...new Set(availableRows.map(brandOf).filter(Boolean))].map(brand => {
    const rows = availableRows.filter(row => brandOf(row) === brand);
    return { brand, key: `brand:${brand}`, rows, assets: new Set(rows.map(reportAsset)).size };
  }) : [];
  const activeBrand = brandSummary.find(group => group.key === selectedSite)?.brand || "";
  const activeSite = groupBySite && (activeBrand || siteSummary.some(group => group.label === selectedSite)) ? selectedSite : "";
  // Reveal only the selected category's brand, never a row of brands on initial load.
  const categoryBrands = activeSite && !activeBrand ? [...new Set(availableRows.filter(row => reportSite(row) === activeSite).map(brandOf).filter(Boolean))] : [];
  const contextualBrand = brandSummary.find(group => group.brand === (activeBrand || (categoryBrands.length === 1 ? categoryBrands[0] : "")));
  useEffect(() => { if (selectedSite && !activeSite) selectSite(""); }, [selectedSite, activeSite]);
  const bodySelections = new Map([...availableBodySelections].map(([section, selected]) =>
    [section, activeSite ? selected.filter(row => isDataRow(row) && (activeBrand ? brandOf(row) === activeBrand : reportSite(row) === activeSite)) : selected]));
  const selectedRows = [...bodySelections.values()].flat().filter(isDataRow);
  useEffect(() => { onFilteredRows?.(selectedRows); }, [onFilteredRows, selectedRows]);
  const summaryRegions = [...new Set(siteSummary.map(group => splitReportSite(group.label).region))];
  const reportTableRef = useRef(null);
  useEffect(() => { if (reportTableRef.current && groupBySite) reportTableRef.current.closest(".dashboard-asset-list")?.scrollTo({ top: 0, left: 0 }); }, [activeSite, groupBySite]);
  const reportGrouping = groupBySite ? { site: reportSite, asset: reportAsset } : undefined;
  const filterSignature = JSON.stringify(effectiveFilters);
  useEffect(() => {
    if (pageSize) setVisibleRowLimit(pageSize);
  }, [pageSize, filterSignature, activeSite, sort.key, sort.direction, (sort.then || []).length]);
  let remainingRows = pageSize ? visibleRowLimit : Number.POSITIVE_INFINITY;
  const renderedBodySelections = new Map([...bodySelections].map(([section, selected]) => {
    const actual = selected.filter(isDataRow);
    if (!actual.length) return [section, selected];
    const rendered = actual.slice(0, Math.max(0, remainingRows));
    remainingRows -= rendered.length;
    return [section, rendered];
  }));
  const renderedRowCount = [...renderedBodySelections.values()].flat().filter(isDataRow).length;
  const hasMoreRows = pageSize > 0 && renderedRowCount < selectedRows.length;
  const moreRowsRef = useRef(null);
  useEffect(() => {
    const sentinel = moreRowsRef.current;
    if (!hasMoreRows || !sentinel || typeof IntersectionObserver !== "function") return undefined;
    // Re-observing after each batch fires again at once while the end is still near,
    // so a tall screen fills itself without the user asking.
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setVisibleRowLimit((current) => current + pageSize);
    }, { root: scrollingAncestor(sentinel), rootMargin: "0px 0px 600px 0px" });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreRows, pageSize, renderedRowCount]);
  // Number the final displayed order, including tables with more than one body.
  // Keep this presentation column out of the data's sort/filter/column indices.
  const numberedRows = showRowNumbers ? selectedRows : [];
  const rowNumbers = new Map(numberedRows.map((row, index) => [row, index + 1]));
  // Distinct values per column for the heading filter popovers, taken from the full (unfiltered) table.
  const columnValues = useMemo(() => {
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
    return Object.fromEntries(columns.map((column) => [column.key, [...new Set(dataRows.map((row) => column.value(row)).filter(Boolean))].sort((a, b) => collator.compare(a, b))]));
  }, [columns, dataRows]);
  const exportData = ExportMenu && exportTitle ? tableExportModel(dataRows, columns, visible, localFilters, sort) : null;
  const printData = ExportMenu && printTitle ? exportData || tableExportModel(dataRows, columns, visible, localFilters, sort) : null;
  const smartPrintData = ExportMenu && (printTitle || exportTitle) ? tableExportModel(dataRows, columns, columns.map(column => column.key), localFilters, sort) : null;
  if (showRowNumbers) {
    const numberColumn = { key: SERIAL_COLUMN_KEY, label: SERIAL_COLUMN_LABEL, value: (row) => rowNumbers.get(row) };
    // Print can reuse the export model; decorate each distinct model just once.
    for (const data of new Set([exportData, printData, smartPrintData])) if (data) {
      const leading=data.columns[0]?.key==='requestShift'?(data.columns[1]?.key==='oemResponsibility'?2:1):0;
      data.columns = [...data.columns.slice(0,leading),numberColumn,...data.columns.slice(leading)];
      data.rows = numberedRows;
    }
  }
  // All formats use the final filtered selection, never the unfiltered source
  // or the progressively rendered page. This also preserves per-body ordering.
  for (const data of new Set([exportData, printData, smartPrintData])) if (data) data.rows = selectedRows;
  // Include the existing header's complete value list, not only currently filtered rows.
  const filterRows = useMemo(() => filterableColumns.flatMap((column) => (column.header.props.values || []).map((value) => ({ tableActionValue: { key: column.key, value } }))), [filterableColumns]);
  const filterColumns = useMemo(() => filterableColumns.map((column) => ({ ...column, value: (row) => row.tableActionValue ? row.tableActionValue.key === column.key ? row.tableActionValue.value : "" : column.value(row) })), [filterableColumns]);
  const reset = () => { clearFilters(); if(recordDateFilter!==false)recordDateFilter?.onChange(""); applySort(defaultSort.key, defaultSort.direction); setVisible(allColumnKeys); };
  const dateControl = recordDateFilter===false ? null : recordDateFilter || (dateColumn ? { label: dateColumn.label, value: effectiveFilters[dateColumn.key], onChange: (value) => updateFilter(dateColumn.key, value) } : null);
  const dateRangeControl = dateControl && <RecordDateRange {...dateControl} defaultToday={defaultDateToday} />;
  // Saved reports: named views of this table (visible columns, filters, sort, date range).
  // The SavedReports panel owns storage and dialogs; this table only exposes its view.
  const reportTitle = printTitle || exportTitle || "";
  const canPrintReport = Boolean(printReport && smartPrintData);
  const printModelRef = useRef(null);
  printModelRef.current = { reportGrouping, title: reportTitle, columns: smartPrintData?.columns || [], rows: smartPrintData?.rows || [] };
  const printCurrentView = () => { if (canPrintReport) printReport(printModelRef.current); };
  const currentView = () => ({ visible, filters: effectiveFilters, sort: sort.key ? sort : externalSort || sort, dateRange: dateControl?.value || "" });
  const applySavedView = (view) => {
    setVisible(view.visible.length ? view.visible : allColumnKeys);
    const localOnly = {};
    columns.forEach((column) => {
      if (column.key === disabledDateKey) return;
      const value = view.filters[column.key] || "";
      if (column.header.props.onFilterChange) column.header.props.onFilterChange(value);
      else if (value) localOnly[column.key] = value;
    });
    setFilters(localOnly);
    applySort(view.sort.key, view.sort.direction, view.sort.then);
    if (recordDateFilter !== false && dateControl) dateControl.onChange(view.dateRange || "");
  };
  // Plain <th> headings become sort-and-filter headers (or sort buttons when no FilterableHeader is supplied);
  // headers that bring their own sorting (onSort) are left untouched.
  const sortableHeaderRow = (row) => {
    const cells = tableElements(row.props.children);
    let slot = 0;
    return React.cloneElement(row, {}, cells.map((cell) => {
      const index = slot, span = Math.max(1, Number(cell.props.colSpan) || 1);
      slot += span;
      const column = columns.find((item) => item.index === index);
      if (cell.type !== "th" || !column || span > 1 || cell.props.onSort || !tableCellText(cell).trim() || column.label === "Actions") return cell;
      const active = sort.key === column.key;
      if (FilterableHeader && column.key !== disabledDateKey) {
        return <FilterableHeader key={cell.key ?? column.key} label={column.label} sortKey={column.key} sort={sort} onSort={applySort}
          open={openFilter === column.key} onToggle={(key) => setOpenFilter((current) => current === key ? null : key)}
          values={columnValues[column.key] || []} filterValue={filters[column.key] || ""} onFilterChange={(value) => updateFilter(column.key, value)}
          dateSortOnly={cell.props["data-filter-mode"] === "date-sort"} />;
      }
      const Icon = active ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
      return React.cloneElement(cell, { "aria-sort": active ? (sort.direction === "asc" ? "ascending" : "descending") : "none" },
        <button type="button" className={`sort-header${active ? " active" : ""}`} title={`Sort by ${column.label}`} onClick={() => applySort(column.key)}>
          <span>{cell.props.children}</span><Icon aria-hidden="true" />
        </button>);
    }));
  };
  const actionsToolbar = (
    <div className="shared-table-actions-toolbar" onClick={(event) => event.stopPropagation()}>
      <span className="shared-table-record-count" role="status">{groupBySite ? reportCount(new Set(selectedRows.map(reportAsset)).size, selectedRows.length) : `${selectedRows.length} of ${dataRows.length} records`}</span>
      {toolbarAfterCount}
      {dateRangeControl}
      {toolbarAfterDate}
      <button type="button" className="mobile-columns-trigger" onClick={() => setDialog("columns")} aria-label="Choose visible table columns"><span>Columns</span></button>
      <TableLayoutSelect store={layoutStore} visibleKeys={visible} onSelect={setVisible} />
      <Menu resetLabel="Reset table" activeFilterCount={Object.values(effectiveFilters).filter(Boolean).length} onColumns={() => setDialog("columns")} onFilter={() => setDialog("filter")} onSort={() => setDialog("sort")} onClearSort={() => applySort("", "asc")} onReset={reset} onSaveReport={SavedReports ? () => setSavedReportDialog("save") : undefined} onSavedReports={SavedReports ? () => setSavedReportDialog("saved") : undefined} />
      {(exportData || printData) && <ExportMenu title={exportTitle || printTitle} columns={(exportData || printData).columns} rows={(exportData || printData).rows} reportGrouping={reportGrouping} smartPrintColumns={smartPrintData.columns} smartPrintRows={smartPrintData.rows} smartPrintItem />}
      {dialog === "columns" && <ColumnsDialog columns={columns} visibleColumnKeys={visible} layoutStore={layoutStore} onApply={(keys) => { setVisible(keys); setDialog(""); }} onClose={() => setDialog("")} />}
      {dialog === "sort" && <SortDialog columns={columns} sort={sort.key ? sort : externalSort || sort} onApply={applySort} multi={!columns.some((column) => column.header.props.onSort)} onClose={() => setDialog("")} />}
      {SavedReports && <SavedReports title={reportTitle} tableKey={reportTitle} columns={columns} open={savedReportDialog} onOpenChange={setSavedReportDialog} currentView={currentView} onApply={applySavedView} canPrint={canPrintReport} onPrint={printCurrentView} />}
      <FilterDialog columns={filterColumns} rows={[...dataRows, ...filterRows]} filters={effectiveFilters} onFilterChange={updateFilter} onClearFilters={clearFilters} open={dialog === "filter"} onOpenChange={(open) => setDialog(open ? "filter" : "")} hideTrigger dialogMode />
    </div>
  );
  const siteSummaryBar = groupBySite && <div className="site-report-summary" aria-label="Site-wise counts">
    <b>Site-wise summary · {siteSummary.length} sites</b>
    <div className="site-summary-options">
      <button type="button" className="site-summary-button" aria-pressed={!activeSite} onClick={() => selectSite("")}><strong>All sites</strong><span>{reportCount(new Set(availableRows.map(reportAsset)).size, availableRows.length)}</span></button>
      {contextualBrand && <button type="button" className="site-summary-button" aria-pressed={activeSite === contextualBrand.key} onClick={() => selectSite(contextualBrand.key)}>
        <strong>View All {contextualBrand.brand}</strong><span>{reportCount(contextualBrand.assets, contextualBrand.rows.length)}</span>
      </button>}
      {summaryRegions.map(region => <div className="site-summary-region" key={region} role="group" aria-label={region}>
        <b>{region}</b><div>{siteSummary.filter(group => splitReportSite(group.label).region === region).map(group =>
          <button type="button" className="site-summary-button" key={group.label} aria-pressed={activeSite === group.label} onClick={() => selectSite(activeSite === group.label ? "" : group.label)}>
            <strong>{splitReportSite(group.label).site}</strong><span>{reportCount(group.assets, group.rows.length)}</span>
          </button>)}</div>
      </div>)}
      {!siteSummary.length && <span>No matching records</span>}
    </div>
  </div>;
  // A host may place the site summary in its own row (summaryTarget), apart from the actions toolbar.
  const combinedToolbar = <>{actionsToolbar}{summaryTarget ? createPortal(siteSummaryBar, summaryTarget) : siteSummaryBar}</>;
  return <>
    {toolbarTarget ? createPortal(combinedToolbar, toolbarTarget) : toolbarPortal ? null : combinedToolbar}
    <table {...tableProps} ref={reportTableRef}>{sections.map((section) => {
      if (showRowNumbers && section.type === "colgroup") return React.cloneElement(section, {}, <col key="row-number" />, section.props.children);
      if (!["thead", "tbody", "tfoot"].includes(section.type)) return section;
      let sectionRows = tableElements(section.props.children);
      if (section.type === "thead" && groupBySite && tableProps["data-oem-column-layout"] && selectedRows.length) return null;
      if (section.type === "thead") sectionRows = sectionRows.map((row, position) => position === sectionRows.length - 1 ? sortableHeaderRow(row) : row);
      if (section.type === "tbody") {
        const hadData = sectionRows.some(isDataRow);
        const selectedSectionRows = bodySelections.get(section);
        sectionRows = renderedBodySelections.get(section);
        if (hadData && !selectedSectionRows.some(isDataRow)) return React.cloneElement(section, {}, <tr><td colSpan={Math.max(1, indices.length + (showRowNumbers ? 1 : 0))} className="empty-state">No matching records</td></tr>);
      }
      return React.cloneElement(section, {}, sectionRows.map((row, position) => {
        const projected = projectTableRow(row, indices);
        if (!showRowNumbers) return projected;
        const cells = tableElements(projected.props.children);
        if (section.type === "thead") return position === 0 ? React.cloneElement(projected, {},
          withNumberCell(cells,<th key="row-number" className="table-serial-header" scope="col" rowSpan={sectionRows.length > 1 ? sectionRows.length : undefined}>{SERIAL_COLUMN_LABEL}</th>)) : projected;
        if (!isDataRow(row)) return React.cloneElement(projected, {}, cells.map((cell) => React.cloneElement(cell, { colSpan: Math.max(1, indices.length + 1) })));
        const numbered = React.cloneElement(projected, {}, withNumberCell(cells,<td key="row-number" className="table-serial-cell">{section.type === "tbody" ? rowNumbers.get(row) : ""}</td>));
        if (groupBySite && section.type === "tbody" && (position === 0 || reportSite(sectionRows[position - 1]) !== reportSite(row))) {
          const group = siteSummary.find(item => item.label === reportSite(row));
          return <React.Fragment key={row.key || position}><tr className="site-report-heading"><th colSpan={Math.max(1, indices.length + 1)}>{splitReportSite(group.label).site}<span>{reportCount(group.assets, group.rows.length)}</span></th></tr>{tableProps["data-oem-column-layout"] && sections.filter(item => item.type === "thead").flatMap(item => tableElements(item.props.children)).map((header, index) => { const projectedHeader = projectTableRow(sortableHeaderRow(header), indices); return React.cloneElement(projectedHeader, {key: `site-columns-${index}`, className: "site-report-columns"}, withNumberCell(tableElements(projectedHeader.props.children),<th key="row-number" scope="col">{SERIAL_COLUMN_LABEL}</th>)); })}{numbered}</React.Fragment>;
        }
        return numbered;
      }));
    })}</table>
    {pageSize > 0 && selectedRows.length > pageSize && <div className="mobile-table-window-status" role="status" ref={moreRowsRef}>
      <span>Showing {renderedRowCount} of {selectedRows.length} records</span>
      {renderedRowCount < selectedRows.length && <button type="button" onClick={() => setVisibleRowLimit((current) => current + pageSize)}>Show {Math.min(pageSize, selectedRows.length - renderedRowCount)} more</button>}
    </div>}
  </>;
}

// Tables usually scroll inside a panel rather than the page; watch that panel so
// the next rows load before its end comes into view.
function scrollingAncestor(node) {
  for (let parent = node?.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    if (/(auto|scroll|overlay)/.test(getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight) return parent;
  }
  return null;
}

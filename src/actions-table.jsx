// The Pulse-style report table (Actions menu: Columns, Filter, Sort, Saved reports, Reset; Smart Print menu:
// Export PDF (A3), Export Excel, Smart Print; Smart Search and the record-date filter) for any screen.
// The table itself is wired up in main.jsx with the app's dialogs and export code, which registers it here once,
// so a screen in its own file can use it without having it handed down as a prop.
// Use it exactly like <table>: <ActionsTable exportTitle="…" printTitle="…"><thead>…</thead><tbody>…</tbody></ActionsTable>.
import React from 'react';

let Table=null;
export function registerActionsTable(component){Table=component;}

export default function ActionsTable(props){
  // Before main.jsx registers the table (only in isolated tests) fall back to a plain table.
  if(!Table){const {exportTitle,printTitle,toolbarTarget,toolbarPortal,recordDateFilter,defaultDateToday,preserveColumnOrder,showRowNumbers,onFilteredRows,...rest}=props;return <table {...rest}/>;}
  return <Table {...props}/>;
}

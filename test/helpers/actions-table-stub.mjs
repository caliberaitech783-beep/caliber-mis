// Screen tests compile a component without its imports and hand it the names it uses. This stands in for
// <ActionsTable/> there, the same way src/actions-table.jsx draws before main.jsx registers the shared table:
// a plain <table> without the Actions / Smart Print props.
import React from 'react';

export const ActionsTable=({exportTitle,printTitle,toolbarTarget,toolbarPortal,recordDateFilter,defaultDateToday,preserveColumnOrder,showRowNumbers,onFilteredRows,...rest})=>React.createElement('table',rest);
export default ActionsTable;

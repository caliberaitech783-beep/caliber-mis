// Screen tests compile a component without its imports and hand it the names it uses. This stands in for
// <TableSmartPrint/> there: a button that carries the print title, so a test can check the menu is on the screen.
import React from 'react';

export const TableSmartPrint=({title,columns,rows})=>React.createElement('button',{type:'button','data-smart-print':title,'data-smart-print-columns':columns?columns.map(column=>column.label).join('|'):undefined,'data-smart-print-rows':rows?rows.length:undefined},'Smart Print');
// Stands in for <ActionsTable/> (the Actions and Smart Print menus come with the table): a plain table that carries
// the print title, with the table's own props (className, aria-label, …) and rows unchanged.
export const ActionsTable=({exportTitle,printTitle,toolbarTarget,toolbarPortal,recordDateFilter,defaultDateToday,preserveColumnOrder,showRowNumbers,onFilteredRows,...props})=>React.createElement('table',{...props,'data-smart-print':printTitle||exportTitle});

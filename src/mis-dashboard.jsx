import React from 'react';
import LogBookDashboard from './log-book-dashboard.jsx';

export default function MisDashboard({title='MIS dashboard',session,goto,ReportSection,printDashboard}) {
  const canReadLogbooks=session?.role==='super'&&['admin','super admin'].includes(String(session.permissions?.adminLevel||'').toLowerCase());
  // Owner, 13 Dec 2026: "p-2 and p3 club it as p3 is wasting lot of space". With the log book dashboard on screen the
  // Caliber Pulse-II banner and the date bar are one band (brand on the left, dates and buttons beside it).
  const showLogbooks=title==='MIS dashboard'&&canReadLogbooks;
  return (
    <section aria-label={title} className="erp-mis-dashboard" data-print-fit="">
      {!showLogbooks&&<header className="erp-front-banner">
        <span className="erp-brand-icon"><img src="/pulse-ii-icon.png" alt="Caliber Pulse-II" /></span>
        <div>
          <h1>{title==='MIS dashboard'?'Caliber Pulse-II':title}</h1>
        </div>
      </header>}
      {showLogbooks&&<LogBookDashboard key={session.token} session={session} goto={goto} ReportSection={ReportSection} printDashboard={printDashboard} brand/>}
      {title!=='MIS dashboard'&&<div className="erp-logbook-workspace" aria-label={`${title} workspace`} />}
    </section>
  );
}

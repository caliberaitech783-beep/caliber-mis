// Prints and downloads in the Audit Trail (owner, 7 Dec 2026: "Yes, record them"; shared/print-download-log.mjs).
// The screen posts here each time it hands a file to the browser or sends a report to a printer. The request's own audit
// line is the record: nothing else is stored. Every signed-in login may post it, for itself only.
import {OUTPUT_LOG_PATH, outputLogLine} from '../../shared/print-download-log.mjs';

export function registerPrintDownloadLog(app, {requireSession}) {
  app.post(OUTPUT_LOG_PATH, requireSession, (req, res) => {
    const line = outputLogLine(req.body);
    // Not a print or a download: no line at all, so the address cannot be used to write other words into the trail.
    if (!line) { req.audit = false; return res.status(400).json({error: 'Send a print or a download.'}); }
    // The screen's name and the details are written out here: test/audit-details.test.mjs reads them from this line.
    req.audit = {eventType: 'Report', module: 'Prints and downloads', action: line.action, targetType: line.targetType,
      targetReference: line.targetReference, changedFields: [], details: {file: line.details.file, output: line.details.output}};
    res.status(204).end();
  });
}

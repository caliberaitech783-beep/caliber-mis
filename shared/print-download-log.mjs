// Prints and downloads in the Audit Trail (owner, 7 Dec 2026: "Yes, record them").
//
// Until then a print or a download left no line that said what was printed or saved: the screen's note went to
// /api/user-activity, which the server drops for every login, and only a PDF the server built left a line, "Generate
// report", with no name. Now the screen tells the server each time it hands a file to the browser or sends a report to
// a printer, and the server writes one Audit Trail line: who, when, Print or Download, the report or the file, and what
// the screen said of it (how many records, the paper, the printer).
//
// The line says what the screen did, not what the person then did with it: a file handed to the browser can still be
// cancelled in the browser's own Save window, and a print window can be closed without printing.

export const OUTPUT_LOG_PATH = '/api/print-download-log';
export const OUTPUT_LOG_MODULE = 'Prints and downloads';
export const OUTPUT_LOG_LIMITS = Object.freeze({title: 160, file: 160, what: 200});

const KINDS = Object.freeze({xlsx: 'Excel', xls: 'Excel', pdf: 'PDF', csv: 'CSV', zip: 'ZIP', json: 'JSON', txt: 'text'});
const clean = (value, limit) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
// Only the file's own name: a folder in front of it is never kept.
const fileName = (value) => clean(String(value ?? '').split(/[\\/]/).pop(), OUTPUT_LOG_LIMITS.file);

/** "Excel", "PDF", "CSV"… from the file's name; "" when the name says nothing. */
export function outputFileKind(name = '') {
  const match = /\.([a-z0-9]{1,8})$/i.exec(String(name));
  return match ? KINDS[match[1].toLowerCase()] || '' : '';
}

/**
 * The Audit Trail line of what the screen sent, or null when it is not a print or a download.
 * A print: {kind:'print', title, what, screen}. screen: the page itself was printed (Ctrl+P, or a form's own Print).
 * A download: {kind:'download', file, title, what}.
 */
export function outputLogLine(body = {}) {
  const kind = String(body?.kind || ''), title = clean(body?.title, OUTPUT_LOG_LIMITS.title), what = clean(body?.what, OUTPUT_LOG_LIMITS.what);
  if (kind === 'print') {
    if (!title) return null;
    return {action: body.screen === true ? 'Print screen' : 'Print report', targetType: body.screen === true ? 'Screen' : 'Report', targetReference: title,
      details: what ? {output: what} : {}};
  }
  if (kind === 'download') {
    const file = fileName(body?.file);
    if (!file) return null;
    const label = outputFileKind(file);
    return {action: label ? `Download ${label} file` : 'Download file', targetType: title ? 'Report' : 'File', targetReference: title || file,
      details: {file, ...(what ? {output: what} : {})}};
  }
  return null;
}

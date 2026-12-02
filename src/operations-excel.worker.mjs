import {createOperationsExcel} from '../shared/operations-excel.mjs';

let report, next = 0;
self.onmessage = async ({data}) => {
  try {
    if (data.type === 'start') {
      report = createOperationsExcel(data);
      next = 0;
    } else if (data.type === 'day') {
      await report.appendDay(data);
      next++;
    } else {
      return;
    }
    if (next < report.dates.length) {
      self.postMessage({type: 'day', date: report.dates[next], number: next + 1, total: report.dates.length});
    } else {
      self.postMessage({type: 'finish'});
      self.postMessage({type: 'complete', blob: await report.finish()});
      self.close();
    }
  } catch (error) {
    self.postMessage({type: 'error', message: error.message || 'Could not prepare the Excel workbook.'});
    self.close();
  }
};

import React,{useEffect,useRef,useState} from 'react';
import {normalise} from './operations-report-model.mjs';
import {operationalDate} from '../shared/operational-start.mjs';

function byDate(records) {
  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.bookDate)) groups.set(record.bookDate, []);
    groups.get(record.bookDate).push(record);
  }
  return groups;
}

function neighbouringDate(date, offset) {
  return new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10);
}

function download(blob, id, filters) {
  const site = (filters.site || 'all-sites').replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '-').slice(0, 80);
  const prefix = id === 'timing' ? 'Sr 2 - Trip Timing and Gap' : 'Sr 4 - Loading Equipment-wise';
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = `${prefix} - ${site} - ${filters.from} to ${filters.to}.xlsx`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export default function OperationsExcelDownload({id, title, filters, records, context, options, disabled, today, readBoundary}) {
  const active = useRef(null);
  const [progress, setProgress] = useState(''), [error, setError] = useState('');
  function releaseBoundary(job) {
    for (const reading of job.readings.splice(0)) reading.release();
  }
  function stop() {
    const job = active.current;
    active.current = null;
    if (job) {
      job.worker.terminate();
      releaseBoundary(job);
    }
  }
  useEffect(() => stop, []);
  function cancel() {
    stop();
    setProgress('');
  }
  async function start() {
    if (active.current || disabled) return;
    setError('');
    setProgress('Checking adjacent shifts…');
    let job;
    try {
      const selected = byDate(records);
      const worker = new Worker(new URL('./operations-excel.worker.mjs', import.meta.url), {type: 'module'});
      job = {worker, readings: []};
      active.current = job;
      const fail = message => {
        if (job !== active.current) return;
        stop();
        setProgress('');
        setError(message);
      };
      worker.onerror = () => fail('Could not prepare the Excel workbook. Please try again.');
      const boundaries = [neighbouringDate(filters.from, -1), neighbouringDate(filters.to, 1)]
        .filter(date => operationalDate(date) && date <= today);
      for (const date of boundaries) job.readings.push(readBoundary(date));
      const boundaryData = await Promise.all(job.readings.map(reading => reading.promise));
      if (job !== active.current) return;
      releaseBoundary(job);
      const available = byDate(context);
      for (const result of boundaryData) {
        for (const [date, cards] of byDate(normalise(result.records || []))) {
          if (boundaries.includes(date)) available.set(date, cards);
        }
      }
      worker.onmessage = ({data}) => {
        if (job !== active.current) return;
        if (data.type === 'day') {
          const {date, number, total} = data;
          setProgress(`Preparing date ${number} of ${total}…`);
          try {
            worker.postMessage({type: 'day', date, records: selected.get(date) || [],
              context: [-1, 0, 1].flatMap(offset => available.get(neighbouringDate(date, offset)) || [])});
          } catch {
            fail('Could not send the selected records to the Excel exporter.');
          }
        } else if (data.type === 'finish') {
          setProgress('Finishing Excel…');
        } else if (data.type === 'complete') {
          try {
            download(data.blob, id, filters);
            cancel();
          } catch {
            fail('Could not start the Excel download.');
          }
        } else if (data.type === 'error') {
          fail(data.message);
        }
      };
      worker.postMessage({type:'start', id, title, filters, options});
    } catch (error) {
      if (job && job !== active.current) return;
      stop();
      setProgress('');
      setError(error.message || 'Could not start the Excel export.');
    }
  }
  return <div className="op-excel-download">
    <button type="button" onClick={start} disabled={disabled||Boolean(progress)}>Download Excel</button>
    {progress&&<><span role="status">{progress}</span><button type="button" onClick={cancel}>Cancel download</button></>}
    {error&&<span role="alert">{error}</span>}
  </div>;
}

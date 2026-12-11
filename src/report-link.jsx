import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileDown, RefreshCw } from "lucide-react";
import { downloadBlob } from "./download-history.mjs";
import { fetchReportLink, forgetReportLink, pendingReportLink } from "./report-link.mjs";
import "./telegram-gate.css";

// Owner, 7 Dec 2026: "SIGN-IN". A report Pulse-II sent as a link (the Audit Trail export, the timed ticket and fleet
// reports, the Director report bundle) opens only after a Pulse-II sign-in. The link opens this app; this box is drawn
// only for a signed-in login (it sits with the other always-on helpers), asks the server for the file with that login's
// session and hands it to the Downloads folder. A login that may not open the file is told why, in the server's words.
// Like every file the app hands over, it is listed in Download History under the login that opened it (16 Nov 2026);
// "Download again" saves the same file once more and adds no second line there.

export default function ReportLinkOpener({ session }) {
  const token = session?.token;
  const [id, setId] = useState(() => pendingReportLink());
  const [state, setState] = useState({ phase: "reading", name: "", message: "" });
  const asked = useRef(""), file = useRef(null), alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const save = (kept, again = false) => downloadBlob(kept.blob, kept.name, again ? { record: null } : {});
  const open = async () => {
    setState({ phase: "reading", name: "", message: "" });
    const result = await fetchReportLink(id, token);
    if (!alive.current) return;
    if (!result.ok) { setState({ phase: "refused", name: "", message: result.message }); return; }
    file.current = result;
    forgetReportLink();
    save(result);
    setState({ phase: "done", name: result.name, message: "" });
  };
  // Once for a link and a sign-in: the file is asked for by itself, as the person came for it.
  useEffect(() => {
    if (!id || !token || asked.current === id + "|" + token) return;
    asked.current = id + "|" + token;
    void open();
  }, [id, token]);
  if (!id || !token) return null;
  const close = () => { forgetReportLink(); file.current = null; setId(""); };
  return createPortal(<div className="telegram-gate-overlay report-link-notice">
    <section className="telegram-gate" role="dialog" aria-modal="true" aria-labelledby="report-link-title">
      <header><span><FileDown /></span><div><small>Report link</small><h2 id="report-link-title">Report from Pulse-II</h2></div></header>
      <div className="telegram-gate-body">
        {state.phase === "reading" && <p role="status">Getting the report for your login…</p>}
        {state.phase === "done" && <>
          <p role="status"><b>{state.name}</b> has been downloaded. Look in the Downloads folder of this device.</p>
          <div className="telegram-gate-links"><button type="button" className="telegram-gate-connect" onClick={() => file.current && save(file.current, true)}><Download />Download again</button></div>
        </>}
        {state.phase === "refused" && <>
          <p className="telegram-gate-message" role="alert">{state.message}</p>
          <div className="telegram-gate-links"><button type="button" onClick={() => void open()}><RefreshCw />Try again</button></div>
        </>}
      </div>
      <footer><span>Every opening of a report link is written in the Audit Trail.</span><button type="button" onClick={close}>Close</button></footer>
    </section>
  </div>, document.body);
}

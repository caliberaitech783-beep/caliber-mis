// Poll only while someone can see the page. A visible screen keeps its exact
// cadence; a hidden tab stops asking and catches up the moment it is shown
// again, so nobody waits for the next tick after switching back.
//
// intervalMs is a number, or a function read before each wait, so a screen can
// ask often only while something is happening and rarely the rest of the time.
export function startVisiblePoll(run, intervalMs, {
  win = globalThis.window,
  doc = globalThis.document,
  keepPolling = () => false,
} = {}) {
  let timer = null;
  let running = false;
  let queued = false;
  let stopped = false;
  const visible = () => doc?.visibilityState !== "hidden";
  const tick = async () => {
    if (stopped) return;
    if (!visible() && !keepPolling()) {
      win.clearTimeout(timer);
      timer = null;
      return;
    }
    if (running) { queued = true; return; }
    win.clearTimeout(timer);
    timer = null;
    running = true;
    try { await run(); }
    catch {}
    finally {
      running = false;
      if (!stopped) {
        if (queued) { queued = false; void tick(); }
        else if (visible() || keepPolling()) timer = win.setTimeout(tick, typeof intervalMs === "function" ? intervalMs() : intervalMs);
      }
    }
  };
  const resume = () => {
    if (!stopped && visible() && timer === null && !running) void tick();
  };
  const visibilityChanged = () => {
    if (!visible() && !keepPolling()) {
      win.clearTimeout(timer);
      timer = null;
      queued = false;
      return;
    }
    resume();
  };
  doc?.addEventListener?.("visibilitychange", visibilityChanged);
  win.addEventListener?.("focus", resume);
  win.addEventListener?.("online", resume);
  void tick();
  return () => {
    stopped = true;
    win.clearTimeout(timer);
    doc?.removeEventListener?.("visibilitychange", visibilityChanged);
    win.removeEventListener?.("focus", resume);
    win.removeEventListener?.("online", resume);
  };
}

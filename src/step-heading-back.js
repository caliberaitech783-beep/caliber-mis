// Owner, 3 Dec 2026: every step heading from Step 2 onwards carries a Back button, and Back on Step 4 takes the user to
// Step 3. The page goes up to the heading of the step before; nothing closes, because the steps of a report stay one
// below the other (AGENTS.md, "Report step style"), so Step 4 is still there when the user comes down again.
// Plain module (no JSX, no React): the rule is tested without a browser.

// Every step on the page carries its number: ReportSection writes it for a "Step N · …" title, and a step drawn by hand
// writes data-step-no itself.
export const STEP_SELECTOR = "[data-step-no]";

export const stepNumber = (node) => Number(node?.getAttribute?.("data-step-no")) || 0;

// A step inside a tab that is not on screen has no box; it is never the step to go to.
const onScreen = (node) => typeof node?.getClientRects !== "function" || node.getClientRects().length > 0;

// The step before: the nearest step drawn above this one whose number is lower. Steps sit one below the other, so that
// is the step this one was opened from, also on a dashboard tab that holds several reports (a step of another report
// above has the same or a higher number until that report's own steps are passed, and this report's come first).
export function stepAbove(section, root = section?.ownerDocument) {
  const mine = stepNumber(section);
  if (mine < 2 || typeof root?.querySelectorAll !== "function") return null;
  const steps = [...root.querySelectorAll(STEP_SELECTOR)];
  for (let at = steps.indexOf(section) - 1; at >= 0; at--) {
    const number = stepNumber(steps[at]);
    if (number && number < mine && onScreen(steps[at])) return steps[at];
  }
  return null;
}

// What stands right above the step, for a report whose earlier step carries no number: the page still goes up.
function blockAbove(section) {
  for (let node = section; node?.parentElement; node = node.parentElement) {
    let before = node.previousElementSibling;
    while (before && !onScreen(before)) before = before.previousElementSibling;
    if (before) return before;
  }
  return null;
}

// Brings the step before to the top of the page, under the top bar (scroll-margin-top in step-back.css). No smooth
// scrolling: the app has no motion. Returns the element shown, or null when there is nothing above.
export function showStepAbove(section) {
  if (!section) return null;
  const target = stepAbove(section) || blockAbove(section);
  if (typeof target?.scrollIntoView !== "function") return null;
  target.scrollIntoView({ block: "start" });
  return target;
}

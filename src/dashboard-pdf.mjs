import {downloadBlob} from "./download-history.mjs";
import {notePrint} from "./print-download-log.mjs";
// Capture the rendered dashboard, not a separate table of KPI values.
// A print keeps the screen's Day or Night palette and the clock row the dashboard sits under;
// a PDF download stays on the Day palette.
// With reportPage, only that report of a dashboard made of reports (data-print-pages) is drawn, at the width where it
// fills one sheet of the given shape. Nothing is returned when that report has nothing on screen.
async function captureDashboard(dashboard, {forPrint = false, section = null, reportPage = null} = {}) {
  if (!dashboard) throw new Error("Dashboard is not available. Please reopen it and try again.");
  const {toCanvas} = await import("html-to-image");
  await document.fonts.ready;
  // A single section is marked while the dashboard is copied, so its copy can be found and rendered alone.
  section?.setAttribute("data-print-section", "");
  const clone = dashboard.cloneNode(true);
  section?.removeAttribute("data-print-section");
  // Reports stay on the Day palette even when the screen is in Night mode.
  if (!forPrint) clone.classList.replace("mine-dashboard-night", "mine-dashboard-day");
  // A report on a sheet of its own is drawn on white paper; any other print keeps the colour behind the dashboard.
  const background = reportPage ? "#ffffff" : forPrint ? pageBackground(dashboard) : "";
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-100000px;top:0;pointer-events:none;z-index:-1;";
  host.style.width = `${dashboard.getBoundingClientRect().width}px`;
  // A print starts with the row showing the live time and date, as the screen does.
  const clockRow = forPrint && !reportPage ? document.querySelector(".content > .top, .normal > header") : null;
  let root = clone;
  if (clockRow) {
    root = document.createElement("div");
    root.style.background = background;
    const rowClone = clockRow.cloneNode(true);
    rowClone.style.width = "100%";
    rowClone.style.margin = "0";
    root.append(rowClone, clone);
  }
  host.appendChild(root);
  document.body.appendChild(host);
  try {
    clone.style.margin = "0";
    clone.style.width = "100%";
    clone.style.height = "auto";
    clone.style.maxHeight = "none";
    clone.style.overflow = "visible";
    const originals = dashboard.querySelectorAll("input, select, textarea");
    clone.querySelectorAll("input, select, textarea").forEach((control, index) => {
      control.value = originals[index].value;
      if (control.tagName === "SELECT") Array.from(control.options).forEach(option => option.selected = option.value === control.value);
      else control.setAttribute("value", control.value);
    });
    root.querySelectorAll(".export-menu, .overlay, [role=dialog]").forEach(node => node.remove());
    // Buttons that only make sense on screen (Export, Smart Print) are left off the paper.
    root.querySelectorAll("[data-print-hide]").forEach(node => node.remove());
    let reportRoot = null;
    if (reportPage) {
      clone.setAttribute("data-printing", "");
      const reports = Array.from(clone.querySelectorAll(reportPage.selector));
      const report = reports[reportPage.index];
      if (!report) return null;
      reports.forEach(node => { if (node !== report) node.style.display = "none"; });
      // Every report stands alone on its sheet, under a heading band that names it.
      report.prepend(printPageHeader(report, reportPage));
      reportRoot = report;
      // Sticky banners and boxes that scroll up and down are opened first, so the height measured is the height printed.
      root.querySelectorAll("*").forEach(node => {
        const style = getComputedStyle(node);
        if (style.position === "sticky") node.style.position = "static";
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1) {
          node.style.maxHeight = "none";
          node.style.height = "auto";
          node.style.overflowY = "visible";
        }
      });
      const measure = width => {
        host.style.width = `${width}px`;
        let short = 0;
        [reportRoot, ...reportRoot.querySelectorAll("*")].forEach(node => {
          if (/(auto|scroll)/.test(getComputedStyle(node).overflowX)) short = Math.max(short, node.scrollWidth - node.clientWidth);
        });
        return {short, width: reportRoot.getBoundingClientRect().width, height: reportRoot.scrollHeight};
      };
      host.style.width = `${dashboardFitWidth(measure, reportPage.aspect)}px`;
      if (reportRoot.scrollHeight < 2) return null;
    } else if (dashboard.hasAttribute?.("data-print-fit")) {
      // A table wider than the screen scrolls sideways there. On paper nothing scrolls, so the copy is made as wide
      // as its widest table needs (up to a limit) and the whole dashboard is laid out again at that width.
      clone.setAttribute("data-printing", "");
      for (let pass = 0; pass < 3; pass++) {
        let short = 0;
        root.querySelectorAll("*").forEach(node => {
          if (/(auto|scroll)/.test(getComputedStyle(node).overflowX)) short = Math.max(short, node.scrollWidth - node.clientWidth);
        });
        const width = host.getBoundingClientRect().width;
        if (short <= 1 || width >= PRINT_MAX_WIDTH) break;
        host.style.width = `${Math.min(PRINT_MAX_WIDTH, Math.ceil(width + short + 2))}px`;
      }
    }
    // Expand internal scroll areas so all charts and rows are included.
    root.querySelectorAll("*").forEach(node => {
      const style = getComputedStyle(node);
      // The copy starts at the top of the page, where a sticky banner would slide down over the charts.
      if (style.position === "sticky") node.style.position = "static";
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
        node.style.maxHeight = "none";
        node.style.height = `${node.scrollHeight}px`;
        node.style.overflowY = "visible";
      }
      if (/(auto|scroll)/.test(style.overflowX) && node.scrollWidth > node.clientWidth) {
        node.style.width = `${node.scrollWidth}px`;
        node.style.maxWidth = "none";
        node.style.overflowX = "visible";
      }
    });
    // The section is rendered from inside the full copy, so its layout, palette and every dashboard rule stay as on screen.
    if (reportRoot) root = reportRoot;
    if (section) root = root.querySelector("[data-print-section]") || root;
    const width = Math.ceil(Math.max(root.scrollWidth, root.getBoundingClientRect().width));
    const height = Math.ceil(root.scrollHeight);
    const canvas = await toCanvas(root, {width, height, pixelRatio: Math.min(reportPage ? 2.5 : 2, Math.sqrt(24000000 / (width * height))), backgroundColor: background || getComputedStyle(clone).backgroundColor || "#ffffff"});
    return {canvas, background: background || "#ffffff"};
  } finally {
    host.remove();
  }
}

const istStamp = date => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hour12: true}).formatToParts(date).map(part => [part.type, part.value]));
  return `${parts.day}-${parts.month}-${parts.year}, ${parts.hour}:${parts.minute} ${String(parts.dayPeriod || "").toUpperCase()}`;
};

// The band at the top of a report's sheet: the logo and brand, the report's name and what it shows, its dates and when
// it was printed. The name comes from data-print-title, or the report's own heading; the screen heading is left off the paper.
function printPageHeader(report, {brand = "", logo = ""}) {
  const text = selector => report.querySelector(selector)?.textContent.trim() || "";
  const title = report.getAttribute("data-print-title") || text("header h1, header h2") || report.getAttribute("aria-label") || "";
  const subtitle = report.getAttribute("data-print-subtitle") || text("header p");
  const note = report.getAttribute("data-print-note") || "";
  const header = document.createElement("div");
  header.className = "print-page-header";
  const add = (parent, tag, className, content) => { const node = document.createElement(tag); node.className = className; if (content) node.textContent = content; parent.append(node); return node; };
  if (logo) add(header, "img", "print-page-logo").src = logo;
  const name = add(header, "div", "print-page-name");
  if (brand) add(name, "span", "print-page-brand", brand);
  add(name, "strong", "print-page-title", title);
  if (subtitle) add(name, "span", "print-page-subtitle", subtitle);
  const meta = add(header, "div", "print-page-meta");
  if (note) add(meta, "strong", "", note);
  add(meta, "span", "", "Printed " + istStamp(new Date()) + " IST");
  return header;
}

// The colour behind the dashboard on screen: the dark page in Night mode, the light page in Day mode.
function pageBackground(element) {
  for (let node = element; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor;
    if (color && color !== "transparent" && !/rgba\([^)]*,\s*0\)$/.test(color)) return color;
  }
  return "#ffffff";
}

// jsPDF paints with #rrggbb; the canvas normalises any CSS colour to that form.
function hexColor(color) {
  const probe = document.createElement("canvas").getContext("2d");
  probe.fillStyle = "#ffffff";
  probe.fillStyle = color;
  return /^#[0-9a-f]{6}$/i.test(probe.fillStyle) ? probe.fillStyle : "#ffffff";
}

export async function downloadDashboardPdf(dashboard, filename) {
  const {canvas} = await captureDashboard(dashboard);
  const {jsPDF} = await import("jspdf");
  const pageWidth = 1100;
  const scale = pageWidth / canvas.width;
  const sliceHeight = Math.min(canvas.height, Math.floor(14000 / scale));
  let pdf;
  for (let top = 0; top < canvas.height; top += sliceHeight) {
    const part = document.createElement("canvas");
    part.width = canvas.width;
    part.height = Math.min(sliceHeight, canvas.height - top);
    const context = part.getContext("2d", {alpha: false});
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, part.width, part.height);
    context.drawImage(canvas, 0, top, part.width, part.height, 0, 0, part.width, part.height);
    const pageHeight = part.height * scale;
    const orientation = pageWidth > pageHeight ? "landscape" : "portrait";
    if (!pdf) pdf = new jsPDF({unit: "pt", format: [pageWidth, pageHeight], orientation, compress: true});
    else pdf.addPage([pageWidth, pageHeight], orientation);
    // Explicit browser JPEG encoding avoids PNG predictor/alpha corruption in PDF viewers.
    pdf.addImage(part.toDataURL("image/jpeg", 0.98), "JPEG", 0, 0, pageWidth, pageHeight);
  }
  // Download History keeps a copy (src/download-history.mjs).
  downloadBlob(pdf.output("blob"), filename);
}

export async function printDashboard(dashboard, title, section = null) {
  const {canvas, background} = await captureDashboard(dashboard, {forPrint: true, section});
  await printDashboardCanvas(canvas, title, background);
}

const MM_TO_PT = 72 / 25.4;
const PRINT_MAX_WIDTH = 3200;
const PRINT_MIN_WIDTH = 960;

/**
 * The width, in screen pixels, at which one report is drawn so that it fills one sheet: the narrowest width (so the
 * largest print) at which no table is cut off at the side and the report is not taller than the sheet.
 * measure(width) lays the report out and returns {short, width, height}; aspect is sheet width / sheet height.
 * A report too long for one sheet at any width is drawn at the narrowest width that shows its tables whole.
 */
export function dashboardFitWidth(measure, aspect, min = PRINT_MIN_WIDTH, max = PRINT_MAX_WIDTH, step = 16) {
  const seen = new Map(), at = width => { if (!seen.has(width)) seen.set(width, measure(width)); return seen.get(width); };
  const smallest = (ok, low) => {
    if (ok(low)) return low;
    if (!ok(max)) return null;
    let high = max;
    while (high - low > step) { const mid = Math.round((low + high) / 2); if (ok(mid)) high = mid; else low = mid; }
    return high;
  };
  const whole = smallest(width => at(width).short <= 1, min) ?? max;
  return smallest(width => at(width).short <= 1 && at(width).height * aspect <= at(width).width, whole) ?? whole;
}
const PRINT_MARGIN_MM = 8;

/**
 * Where each printed page starts and ends, in canvas rows. A page ends on a blank band between
 * panels when one is in the lower half of the page, so a panel is not split over two sheets.
 */
export function dashboardPageSlices(totalHeight, pageHeight, isBlankRow = () => false, search = 0.5) {
  const size = Math.max(1, Math.floor(pageHeight)), slices = [];
  for (let top = 0; top < totalHeight;) {
    let bottom = Math.min(totalHeight, top + size);
    if (bottom < totalHeight) {
      const lowest = Math.max(top + 1, Math.ceil(bottom - size * search));
      for (let row = bottom; row >= lowest; row--) if (isBlankRow(row)) { bottom = row; break; }
    }
    slices.push({top, height: bottom - top});
    top = bottom;
  }
  return slices;
}

/**
 * Page ends for a dashboard made of sections (data-print-fit). A page ends in the lowest wide blank band of its
 * lower half: the gap between two sections, not the small gap under a heading, so a heading stays with its section.
 * Without a wide band it ends on any blank row; without one of those the page is cut at its full height.
 * Each slice says how it ended: "end", "section", "row" or "cut".
 */
export function dashboardSectionSlices(totalHeight, pageHeight, isBlankRow = () => false, minGap = Math.max(2, Math.round(pageHeight * 0.014)), search = 0.5) {
  const size = Math.max(1, Math.floor(pageHeight)), slices = [];
  for (let top = 0; top < totalHeight;) {
    let bottom = Math.min(totalHeight, top + size), ended = "end";
    if (bottom < totalHeight) {
      const lowest = Math.max(top + 1, Math.ceil(bottom - size * search));
      let anyBlank = 0, section = 0;
      for (let row = bottom; row >= lowest && !section;) {
        if (!isBlankRow(row)) { row--; continue; }
        let start = row, end = row;
        while (start - 1 >= lowest && isBlankRow(start - 1)) start--;
        while (end + 1 < totalHeight && end - start + 1 < minGap && isBlankRow(end + 1)) end++;
        if (!anyBlank) anyBlank = row;
        if (end - start + 1 >= minGap) section = row;
        row = start - 1;
      }
      ended = section ? "section" : anyBlank ? "row" : "cut";
      bottom = section || anyBlank || bottom;
    }
    slices.push({top, height: bottom - top, ended});
    top = bottom;
  }
  return slices;
}

// A dashboard marked data-print-fit may be drawn a little narrower (never below 80% of the sheet width) when that
// needs fewer sheets, or the same sheets with fewer panels split over two of them.
const PRINT_FIT_STEPS = [1, 0.96, 0.92, 0.88, 0.84, 0.8];
const SLICE_COST = {end: 0, section: 0, row: 1, cut: 4};
export function dashboardPageFit(width, height, printableWidth, printableHeight, isBlankRow = () => false, steps = []) {
  const full = printableWidth / width;
  if (!steps.length) return {scale: full, slices: dashboardPageSlices(height, printableHeight / full, isBlankRow)};
  const seen = new Map(), blank = row => { if (!seen.has(row)) seen.set(row, isBlankRow(row)); return seen.get(row); };
  let best = null;
  for (const step of steps) {
    const scale = full * step, slices = dashboardSectionSlices(height, printableHeight / scale, blank);
    const cost = slices.length * 100 + slices.reduce((sum, slice) => sum + SLICE_COST[slice.ended], 0);
    if (!best || cost < best.cost) best = {scale, slices, cost};
  }
  return {scale: best.scale, slices: best.slices};
}

// A row is blank when every sampled pixel matches its first pixel: the gap between two panels.
function blankRowDetector(canvas) {
  const context = canvas.getContext("2d", {willReadFrequently: true});
  return (row) => {
    if (row <= 0 || row >= canvas.height) return false;
    const data = context.getImageData(0, row, canvas.width, 1).data;
    for (let i = 16; i < data.length; i += 16) {
      if (Math.abs(data[i] - data[0]) > 6 || Math.abs(data[i + 1] - data[1]) > 6 || Math.abs(data[i + 2] - data[2]) > 6) return false;
    }
    return true;
  };
}

/** The dashboard, or one of its sections, as it is on screen, on landscape pages of the paper chosen in Smart Print. */
export async function dashboardPrintPdf(dashboard, page = {widthMm: 297, heightMm: 210}, section = null) {
  if (!dashboard) throw new Error("Dashboard is not available. Please reopen it and try again.");
  const pageWidth = page.widthMm * MM_TO_PT, pageHeight = page.heightMm * MM_TO_PT, margin = PRINT_MARGIN_MM * MM_TO_PT;
  const printableWidth = pageWidth - margin * 2, printableHeight = pageHeight - margin * 2;
  // A dashboard made of reports (data-print-pages) gives each report its own sheet, drawn as large as the sheet allows.
  const holder = section ? null : dashboard.matches?.("[data-print-pages]") ? dashboard : dashboard.querySelector?.("[data-print-pages]");
  const selector = holder?.getAttribute("data-print-pages") || "";
  const reports = selector ? dashboard.querySelectorAll(selector).length : 0;
  const brand = holder?.getAttribute("data-print-brand") || "", logo = holder?.getAttribute("data-print-logo") || "";
  const captures = [];
  for (let index = 0; index < reports; index++) {
    const capture = await captureDashboard(dashboard, {forPrint: true, reportPage: {selector, index, aspect: printableWidth / printableHeight, brand, logo}});
    if (capture) captures.push(capture);
  }
  const paged = captures.length > 0;
  if (!paged) captures.push(await captureDashboard(dashboard, {forPrint: true, section}));
  const {jsPDF} = await import("jspdf");
  const pdf = new jsPDF({unit: "pt", format: [pageWidth, pageHeight], orientation: "landscape", compress: true});
  let sheets = 0;
  for (const {canvas, background} of captures) {
    const paper = hexColor(background);
    const isBlankRow = blankRowDetector(canvas);
    const fitted = dashboardPageFit(canvas.width, canvas.height, printableWidth, printableHeight, isBlankRow, dashboard.hasAttribute?.("data-print-fit") ? PRINT_FIT_STEPS : []);
    const scale = fitted.scale, left = margin + (printableWidth - canvas.width * scale) / 2;
    fitted.slices.forEach(({top, height}) => {
      const part = document.createElement("canvas");
      part.width = canvas.width;
      part.height = height;
      const context = part.getContext("2d", {alpha: false});
      context.fillStyle = paper;
      context.fillRect(0, 0, part.width, part.height);
      context.drawImage(canvas, 0, top, part.width, height, 0, 0, part.width, height);
      if (sheets++) pdf.addPage([pageWidth, pageHeight], "landscape");
      // The whole sheet takes the page colour, so Night mode prints dark to the edge instead of on white.
      pdf.setFillColor(paper);
      pdf.rect(0, 0, pageWidth, pageHeight, "F");
      pdf.addImage(part.toDataURL("image/jpeg", 0.98), "JPEG", left, margin, canvas.width * scale, height * scale);
    });
  }
  // Sheets of reports carry the brand and "Page 2 of 3" in the bottom margin.
  if (paged) for (let sheet = 1; sheet <= sheets; sheet++) {
    pdf.setPage(sheet);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(8);
    pdf.setTextColor(110, 100, 130);
    if (brand) pdf.text(brand, margin, pageHeight - margin / 2 + 2);
    pdf.text(`Page ${sheet} of ${sheets}`, pageWidth - margin, pageHeight - margin / 2 + 2, {align: "right"});
  }
  return pdf.output("blob");
}

async function printDashboardCanvas(canvas, title, background = "#ffffff") {
  const frame = document.createElement("iframe");
  frame.title = "Dashboard print preview";
  frame.style.cssText = "position:fixed;width:1px;height:1px;left:-10000px;top:0;border:0";
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    doc.title = title;
    const style = doc.createElement("style");
    style.textContent = `@page{size:A4 landscape;margin:8mm}html,body{margin:0;padding:0;background:${background};print-color-adjust:exact;-webkit-print-color-adjust:exact}section{break-after:page;page-break-after:always}section:last-child{break-after:auto;page-break-after:auto}img{display:block;width:100%;height:auto;print-color-adjust:exact;-webkit-print-color-adjust:exact}`;
    doc.head.appendChild(style);
    // A4 landscape printable area: 281 x 194 mm. Use a little spare height.
    const pagePixels = Math.floor(canvas.width * 192 / 281);
    const images = [];
    for (let top = 0; top < canvas.height; top += pagePixels) {
      const part = document.createElement("canvas");
      part.width = canvas.width;
      part.height = Math.min(pagePixels, canvas.height - top);
      const context = part.getContext("2d", {alpha:false});
      context.fillStyle = background;
      context.fillRect(0, 0, part.width, part.height);
      context.drawImage(canvas, 0, top, part.width, part.height, 0, 0, part.width, part.height);
      const page = doc.createElement("section");
      const image = doc.createElement("img");
      image.alt = `Dashboard page ${images.length + 1}`;
      image.src = part.toDataURL("image/jpeg", 0.98);
      page.appendChild(image);
      doc.body.appendChild(page);
      images.push(image);
    }
    await Promise.all(images.map(image => image.decode()));
    frame.contentWindow.addEventListener("afterprint", () => frame.remove(), {once:true});
    frame.contentWindow.focus();
    notePrint({title, what: "Dashboard as shown on screen · browser print window"});
    frame.contentWindow.print();
    window.setTimeout(() => frame.remove(), 300000);
  } catch (error) {
    frame.remove();
    throw error;
  }
}

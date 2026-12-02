import {createReportZip} from './report-compressed-zip.mjs';
import {REPORT_XLSX_STYLES} from './report-xlsx-style.mjs';
import {escapeXlsxText as xml} from './report-xlsx.mjs';
import {xlsxCellText, xlsxColumnWidth, xlsxHeadingHeight} from './xlsx-layout.mjs';

const declaration = '<?xml version="1.0" encoding="UTF-8"?>';
const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packageNs = 'http://schemas.openxmlformats.org/package/2006/';
const contentType = 'application/vnd.openxmlformats-officedocument.';
const mime = contentType + 'spreadsheetml.sheet';
const summaryName = 'Period summary';
const checksName = 'Source and checks';

function columnLetter(number) {
  let name = '';
  while (number > 0) {
    number -= 1;
    name = String.fromCharCode(65 + number % 26) + name;
    number = Math.floor(number / 26);
  }
  return name;
}

function relationships(items) {
  return declaration + '<Relationships xmlns="' + packageNs + 'relationships">' +
    items.map(([id, type, target]) => `<Relationship Id="${id}" Type="${office}/${type}" Target="${target}"/>`).join('') +
    '</Relationships>';
}

function rowXml(row, index, letters, style, height) {
  const cells = row.map((value, column) => {
    if (value === '' || value === null || value === undefined) return '';
    const address = `${letters[column]}${index}`;
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${address}" s="${style}"><v>${value}</v></c>`;
    return `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(xlsxCellText(value))}</t></is></c>`;
  }).join('');
  return `<row r="${index}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells}</row>`;
}

function* sheetXml({title, notes = [], sections, links = [], freeze = false, drawing = false}) {
  const navigation = 2 + notes.length;
  const columnCount = Math.max(3, ...sections.map(section => section.columns.length));
  const letters = Array.from({length: columnCount}, (_, index) => columnLetter(index + 1));
  const widths = letters.map((_, index) => Math.max(13, ...sections.map(({columns}) => {
    const label = columns[index] ?? '';
    return /reason|evidence|reference/i.test(label) ? 48 : /site|book|vehicle|equipment|driver|operator/i.test(label) ? 30 : xlsxColumnWidth(label);
  })));
  const pane = freeze ? `<pane ySplit="${navigation}" topLeftCell="A${navigation + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  yield `${declaration}<worksheet xmlns="${spreadsheet}" xmlns:r="${office}"><sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>`;
  yield '<sheetFormatPr defaultRowHeight="16"/><cols>' + widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('') + '</cols><sheetData>';
  let index = 1, filter = '', detailStart = 0;
  yield rowXml([title], index++, letters, 3, 24);
  for (const note of notes) yield rowXml([note], index++, letters, 4);
  if (freeze) yield rowXml(['Period summary', 'Source and checks', 'Detail rows'], index++, letters, 4);
  for (const section of sections) {
    index++;
    if (section.title) yield rowXml([section.title], index++, letters, 3, 22);
    const heading = index;
    yield rowXml(section.columns, index++, letters, 5, xlsxHeadingHeight(section.columns, widths));
    let written = 0;
    for (const row of section.rows) {
      if (row.length > section.columns.length) throw new Error('An Excel row has more cells than its column headings.');
      if (index > 1048576) throw new Error('This date has more rows than Excel can open in one sheet.');
      yield rowXml(row, index++, letters, 0);
      written++;
    }
    if (!written) yield rowXml(['No matching records'], index++, letters, 4);
    if (section.filter) {
      detailStart = heading;
      filter = `<autoFilter ref="A${heading}:${letters[section.columns.length - 1]}${Math.max(heading, index - 1)}"/>`;
    }
  }
  yield '</sheetData>' + filter;
  const localLinks = freeze ? [
    [`A${navigation}`, `'${summaryName}'!A1`],
    [`B${navigation}`, `'${checksName}'!A1`],
    ...(detailStart ? [[`C${navigation}`, `A${detailStart}`]] : []),
  ] : [];
  const references = [...localLinks, ...links];
  if (references.length) yield '<hyperlinks>' + references.map(([cell, location]) => `<hyperlink ref="${cell}" location="${xml(location)}"/>`).join('') + '</hyperlinks>';
  if (drawing) yield '<drawing r:id="rId1"/>';
  yield '</worksheet>';
}

export function createDailyReportWorkbook() {
  const zip = createReportZip(mime), names = [];
  let chartSheet = 0;
  async function append(name, sheet) {
    names.push(name);
    if (sheet.drawing) chartSheet = names.length;
    await zip.add(`xl/worksheets/sheet${names.length}.xml`, sheetXml(sheet));
  }
  async function finish(chart = null) {
    await zip.add('xl/styles.xml', REPORT_XLSX_STYLES);
    const sheets = names.map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('');
    await zip.add('xl/workbook.xml', `${declaration}<workbook xmlns="${spreadsheet}" xmlns:r="${office}"><bookViews><workbookView/></bookViews><sheets>${sheets}</sheets></workbook>`);
    await zip.add('_rels/.rels', relationships([['rId1', 'officeDocument', 'xl/workbook.xml']]));
    await zip.add('xl/_rels/workbook.xml.rels', relationships([
      ...names.map((_, index) => [`rId${index + 1}`, 'worksheet', `worksheets/sheet${index + 1}.xml`]),
      [`rId${names.length + 1}`, 'styles', 'styles.xml'],
    ]));
    const parts = [
      ['/xl/workbook.xml', 'spreadsheetml.sheet.main+xml'],
      ['/xl/styles.xml', 'spreadsheetml.styles+xml'],
      ...names.map((_, index) => [`/xl/worksheets/sheet${index + 1}.xml`, 'spreadsheetml.worksheet+xml']),
    ];
    if (chart) {
      await addChart(zip, chartSheet, chart);
      parts.push(['/xl/drawings/drawing1.xml', 'drawing+xml'], ['/xl/charts/chart1.xml', 'drawingml.chart+xml']);
    }
    await zip.add('[Content_Types].xml', `${declaration}<Types xmlns="${packageNs}content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${parts.map(([part, type]) => `<Override PartName="${part}" ContentType="${contentType}${type}"/>`).join('')}</Types>`);
    return zip.finish();
  }
  return {append, finish};
}

async function addChart(zip, sheet, {categories, values, column, anchorColumn, firstRow, label}) {
  const chartNs = 'http://schemas.openxmlformats.org/drawingml/2006/chart';
  const drawingNs = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
  const rowEnd = firstRow + categories.length - 1;
  const dataRange = `'${summaryName}'!$${columnLetter(column)}$${firstRow}:$${columnLetter(column)}$${rowEnd}`;
  const dates = `'${summaryName}'!$A$${firstRow}:$A$${rowEnd}`;
  const cache = items => items.map((value, index) => `<c:pt idx="${index}"><c:v>${xml(value)}</c:v></c:pt>`).join('');
  await zip.add(`xl/worksheets/_rels/sheet${sheet}.xml.rels`, relationships([['rId1', 'drawing', '../drawings/drawing1.xml']]));
  await zip.add('xl/drawings/_rels/drawing1.xml.rels', relationships([['rId1', 'chart', '../charts/chart1.xml']]));
  const anchor = (tag, col, row) => `<xdr:${tag}><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`;
  await zip.add('xl/drawings/drawing1.xml', `${declaration}<xdr:wsDr xmlns:xdr="${drawingNs}" xmlns:r="${office}"><xdr:twoCellAnchor>${anchor('from', anchorColumn, 3)}${anchor('to', anchorColumn + 10, 22)}<xdr:graphicFrame><xdr:nvGraphicFramePr><xdr:cNvPr id="1" name="Trips loaded by date"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="${chartNs}"><c:chart xmlns:c="${chartNs}" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`);
  const count = categories.length;
  const series = `<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>${xml(label)}</c:v></c:tx><c:cat><c:strRef><c:f>${xml(dates)}</c:f><c:strCache><c:ptCount val="${count}"/>${cache(categories)}</c:strCache></c:strRef></c:cat><c:val><c:numRef><c:f>${xml(dataRange)}</c:f><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${count}"/>${cache(values)}</c:numCache></c:numRef></c:val></c:ser>`;
  await zip.add('xl/charts/chart1.xml', `${declaration}<c:chartSpace xmlns:c="${chartNs}"><c:chart><c:plotArea><c:layout/><c:barChart><c:barDir val="col"/><c:grouping val="clustered"/>${series}<c:axId val="1"/><c:axId val="2"/></c:barChart><c:catAx><c:axId val="1"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:axPos val="b"/><c:crossAx val="2"/><c:crosses val="autoZero"/><c:tickLblSkip val="${Math.ceil(count / 12)}"/></c:catAx><c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/><c:min val="0"/></c:scaling><c:axPos val="l"/><c:crossAx val="1"/><c:crosses val="autoZero"/></c:valAx></c:plotArea><c:legend><c:legendPos val="b"/></c:legend><c:plotVisOnly val="1"/></c:chart></c:chartSpace>`);
}

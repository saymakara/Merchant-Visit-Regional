/* (18 Dec 2026) A small .xlsx writer for the portal's reports (Performance Report, KHQR Refreshment Plan).
 * The same layout and styles as the Merchant Visit app's report: no gridlines, a navy header row, bordered tables.
 * Cell styles: 0 normal · 1 title · 2 header · 3 section · 4 section number · 5 total · 6 total number · 7 number · 8 muted
 * · 9 zero · 10 section % · 11 total % · 12 table text · 13 table % · 14 report name · 15 header centred · 16 header right
 * · 17 section centred · 18 table centred · 19 total label centred · 20 table number centred.
 * (1 Jan 2027) For a report to print: 21 big title · 22 section heading, underlined · 23 table text, wrapped · 24 header, wrapped
 * · 25 header centred, wrapped · 26 number centred · 27 the same, bold · 28 % with one decimal · 29 the same, bold · 30 one decimal
 * · 31 change · 32 change in points · 33 text, wrapped, no border · 34 bold, no border · 35 muted bold, right · 36 a line to sign on · 37 1,900 · 38 1,900.5. */
export type XCell = string | number | null | undefined | { n: number; s?: number } | { t: string; s?: number };
export interface XRow { s?: number; w?: number; /** row height */ h?: number; c: XCell[] }
/** A4. scale: % · breaks: a new page after these rows · titles: the first and last row repeated on every page · a3: paper size */
export interface XPrint { portrait?: boolean; scale?: number; breaks?: number[]; titles?: [number, number]; a3?: boolean; footer?: string }
export interface XSheet { name: string; rows: XRow[]; widths?: number[]; freeze?: number; filterRow?: number; filter?: boolean; merges?: string[]; fit?: boolean; print?: XPrint }

const esc = (v: unknown) => String(v == null ? '' : v)
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colNum = (s: string) => { let n = 0; for (let i = 0; i < s.length; i++) n = n * 26 + s.charCodeAt(i) - 64; return n - 1; };
export const colName = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

const L = 'vertical="center"', W = 'horizontal="left" vertical="center" wrapText="1" indent="1"', C = 'horizontal="center" vertical="center" wrapText="1"';
const STYLES_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<numFmts count="5"><numFmt numFmtId="174" formatCode="#,##0.0"/><numFmt numFmtId="170" formatCode="0.0&quot;%&quot;"/><numFmt numFmtId="171" formatCode="0.0"/><numFmt numFmtId="172" formatCode="+0;-0;0"/><numFmt numFmtId="173" formatCode="+0.0&quot; points&quot;;-0.0&quot; points&quot;;0"/></numFmts>' +
  '<fonts count="8"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="14"/><color rgb="FF0B3D5C"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font>' +
  '<font><sz val="11"/><color rgb="FF8A96A0"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FF0B3D5C"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="18"/><color rgb="FF0B3D5C"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF8A96A0"/><name val="Calibri"/></font></fonts>' +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF0B3D5C"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE3EEF6"/><bgColor indexed="64"/></patternFill></fill></fills>' +
  '<borders count="5"><border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="thin"><color rgb="FFD5DCE3"/></left><right style="thin"><color rgb="FFD5DCE3"/></right><top style="thin"><color rgb="FFD5DCE3"/></top><bottom style="thin"><color rgb="FFD5DCE3"/></bottom><diagonal/></border>' +
  '<border><left style="thin"><color rgb="FFD5DCE3"/></left><right style="thin"><color rgb="FFD5DCE3"/></right><top style="thin"><color rgb="FF7F8C99"/></top><bottom style="thin"><color rgb="FFD5DCE3"/></bottom><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="medium"><color rgb="FF0B3D5C"/></bottom><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF8A96A0"/></bottom><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="39">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="3" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="3" fontId="3" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="3" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="9" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>' +
  '<xf numFmtId="9" fontId="3" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
  '<xf numFmtId="9" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
  '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right"/></xf>' +
  '<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center"/></xf>' +
  [[0, 6, 0, 0, L], [0, 5, 0, 3, L], [0, 0, 0, 1, W], [0, 2, 2, 1, W], [0, 2, 2, 1, C], [1, 0, 0, 1, C], [1, 3, 0, 1, C], [170, 0, 0, 1, C], [170, 3, 0, 1, C], [171, 0, 0, 1, C],
    [172, 0, 0, 1, C], [173, 0, 0, 1, C], [0, 0, 0, 0, 'vertical="center" wrapText="1"'], [0, 3, 0, 0, L], [0, 7, 0, 0, 'horizontal="right" vertical="center"'], [0, 0, 0, 4, L], [3, 0, 0, 1, C], [174, 0, 0, 1, C]]
    .map(([nf, font, fill, border, al]) => `<xf numFmtId="${nf}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${al}/></xf>`).join('') +
  '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';

const PAD = 1;                                                     // a narrow blank column A: the data starts in column B
function sheetXml(sh: XSheet): { xml: string; filterRef: string } {
  const shift = (ref: string) => ref.replace(/([A-Z]+)(\d+)/g, (_x, col: string, row: string) => colName(colNum(col) + PAD) + row);
  const out: string[] = ['<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'];
  if (sh.fit) out.push('<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  if (sh.freeze) out.push(`<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`);
  else out.push('<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>');
  out.push('<sheetFormatPr defaultRowHeight="15"/>');
  const widths = [2.7, ...(sh.widths || [])];
  out.push('<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>');
  out.push('<sheetData>');
  let maxC = 0;
  sh.rows.forEach((row, ri) => {
    const r = ri + 1;
    out.push(`<row r="${r}"${row.h ? ` ht="${row.h}" customHeight="1"` : ''}>`);
    const cells = row.c.slice();
    while (row.w && cells.length < row.w) cells.push('');
    cells.forEach((v, ci) => {
      const ref = colName(ci + PAD) + r;
      if (v === '' || v == null) {
        if (row.w && ci < row.w) out.push(`<c r="${ref}" s="${row.s || 0}"/>`);
        return;
      }
      maxC = Math.max(maxC, ci + 1);
      if (typeof v === 'object' && 't' in v) {
        out.push(`<c r="${ref}" s="${v.s != null ? v.s : (row.s || 0)}" t="inlineStr"><is><t xml:space="preserve">${esc(v.t)}</t></is></c>`);
      } else if (typeof v === 'object' || typeof v === 'number') {
        const n = typeof v === 'number' ? v : v.n;
        const own = typeof v === 'object' ? v.s : undefined;
        const st = own != null ? own : (row.s === 5 ? 6 : row.s === 3 ? 4 : n === 0 ? 9 : 7);
        out.push(`<c r="${ref}" s="${st}"><v>${Number.isFinite(n) ? n : 0}</v></c>`);
      } else {
        out.push(`<c r="${ref}" s="${row.s || 0}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`);
      }
    });
    out.push('</row>');
  });
  out.push('</sheetData>');
  const fr = sh.filterRow || 1;
  let filterRef = '';
  if (sh.filter && sh.rows.length > fr && maxC) {
    filterRef = `$${colName(PAD)}$${fr}:$${colName(maxC - 1 + PAD)}$${sh.rows.length}`;
    out.push(`<autoFilter ref="${colName(PAD)}${fr}:${colName(maxC - 1 + PAD)}${sh.rows.length}"/>`);
  }
  if (sh.merges && sh.merges.length) out.push(`<mergeCells count="${sh.merges.length}">` + sh.merges.map((m) => `<mergeCell ref="${shift(m)}"/>`).join('') + '</mergeCells>');
  const pr = sh.print;
  if (pr) {
    out.push('<printOptions horizontalCentered="1"/><pageMargins left="0.45" right="0.45" top="0.5" bottom="0.7" header="0.3" footer="0.3"/>' +
      `<pageSetup paperSize="${pr.a3 ? 8 : 9}" orientation="${pr.portrait ? 'portrait' : 'landscape'}"${pr.scale ? ` scale="${pr.scale}"` : ''}${sh.fit ? ' fitToWidth="1" fitToHeight="0"' : ''}/>` +
      `<headerFooter><oddFooter>&amp;L${esc(pr.footer || '')}&amp;RPage &amp;P of &amp;N</oddFooter></headerFooter>`);
    if (pr.breaks?.length) out.push(`<rowBreaks count="${pr.breaks.length}" manualBreakCount="${pr.breaks.length}">${pr.breaks.map((b) => `<brk id="${b}" max="16383" man="1"/>`).join('')}</rowBreaks>`);
  } else out.push('<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' + (sh.fit ? '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>' : ''));
  out.push('</worksheet>');
  return { xml: out.join(''), filterRef };
}

function parts(sheets: XSheet[]): Array<{ name: string; text: string }> {
  const built = sheets.map(sheetXml);
  const names = sheets.map((s) => s.name.replace(/[\\/?*:[\]]/g, ' ').slice(0, 31));
  const p: Array<{ name: string; text: string }> = [];
  p.push({ name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets.map((_s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
    '</Types>' });
  p.push({ name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' });
  const named = (i: number) => `'${esc(names[i].replace(/'/g, "''"))}'!`;
  const defined = built.map((b, i) => (b.filterRef ? `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${named(i)}${b.filterRef}</definedName>` : '') +
    (sheets[i].print?.titles ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${named(i)}$${sheets[i].print!.titles![0]}:$${sheets[i].print!.titles![1]}</definedName>` : '')).join('');
  p.push({ name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
    names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets>' + (defined ? `<definedNames>${defined}</definedNames>` : '') + '</workbook>' });
  p.push({ name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets.map((_s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
  p.push({ name: 'xl/styles.xml', text: STYLES_XML });
  built.forEach((b, i) => p.push({ name: `xl/worksheets/sheet${i + 1}.xml`, text: b.xml }));
  return p;
}

// ---- a ZIP file (stored, no compression) ----
let CRC: Uint32Array | null = null;
function crc32(b: Uint8Array): number {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
  const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n >>> 0, true);
  files.forEach((f) => {
    const name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
    const h = new Uint8Array(30 + name.length), hv = new DataView(h.buffer);
    u32(hv, 0, 0x04034b50); u16(hv, 4, 20); u16(hv, 6, 0x0800); u16(hv, 8, 0); u16(hv, 10, 0); u16(hv, 12, 0x21);
    u32(hv, 14, crc); u32(hv, 18, size); u32(hv, 22, size); u16(hv, 26, name.length); u16(hv, 28, 0); h.set(name, 30);
    const c = new Uint8Array(46 + name.length), cv = new DataView(c.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0x21);
    u32(cv, 16, crc); u32(cv, 20, size); u32(cv, 24, size); u16(cv, 28, name.length); u16(cv, 30, 0); u16(cv, 32, 0);
    u16(cv, 34, 0); u16(cv, 36, 0); u32(cv, 38, 0); u32(cv, 42, offset); c.set(name, 46);
    chunks.push(h, f.data); central.push(c);
    offset += h.length + size;
  });
  const cdSize = central.reduce((a, c) => a + c.length, 0);
  const end = new Uint8Array(22), ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 4, 0); u16(ev, 6, 0); u16(ev, 8, files.length); u16(ev, 10, files.length);
  u32(ev, 12, cdSize); u32(ev, 16, offset); u16(ev, 20, 0);
  const all = [...chunks, ...central, end];
  const out = new Uint8Array(all.reduce((a, c) => a + c.length, 0));
  let at = 0; all.forEach((c) => { out.set(c, at); at += c.length; });
  return out;
}

/** The .xlsx file of these sheets (bytes). */
export function buildXlsx(sheets: XSheet[]): Uint8Array {
  const enc = new TextEncoder();
  return zip(parts(sheets).map((p) => ({ name: p.name, data: enc.encode(p.text) })));
}

/** Builds the file and saves it in the browser (Downloads). */
export function downloadXlsx(fileName: string, sheets: XSheet[]): void {
  const bytes = buildXlsx(sheets);
  const blob = new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName.replace(/[\\/:*?"<>|]+/g, '_');
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

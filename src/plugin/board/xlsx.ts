import type { SheetLayout } from './spreadsheet'
import { storedZip } from './zip'

/**
 * A board as an Excel workbook (#19): the grid from {@link buildBoardLayout},
 * with what CSV can't do. Column groups and spanning cards are merged cells,
 * the header rows and the row-name columns are bold and frozen, columns get
 * widths, and cells wrap their text.
 *
 * Written by hand as the smallest valid .xlsx (a zip of six XML parts) rather
 * than with a spreadsheet library, which would multiply the size of main.js.
 * Every cell is an inline string: Excel never turns a title like "1/2" into a
 * date or reads "=…" as a formula, so CSV's leading apostrophe isn't needed.
 *
 * Pure: no Obsidian API.
 */

const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** Excel's limit on the text in one cell. */
const CELL_MAX = 32767
/** Points per line of 11 pt Calibri, Excel's default row height. */
const LINE_PT = 15
const LEAD_WIDTH = { min: 8, max: 40 }
const COL_WIDTH = { min: 12, max: 30 }

/** Style ids, matching `cellXfs` in styles.xml (filled card cells come after these, #38). */
const STYLE = { body: 1, bold: 2, group: 3 }

/** 0 → A, 25 → Z, 26 → AA … */
export function columnName(index: number): string {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

const cellRef = (row: number, col: number): string => `${columnName(col)}${row + 1}`

/**
 * The text without the characters `drop` picks, tested by code point.
 * Written as a loop rather than a regex: control characters in a regex
 * trip the `no-control-regex` lint rule (#32).
 */
function dropChars(text: string, drop: (code: number) => boolean): string {
  let out = ''
  for (const ch of text) if (!drop(ch.codePointAt(0) ?? 0)) out += ch
  return out
}

/**
 * Whether XML 1.0 cannot hold this code point: control characters other than
 * tab, LF and CR, U+FFFE and U+FFFF, and unpaired surrogates (`for...of`
 * yields a paired surrogate as one code point above U+FFFF).
 */
const notXmlChar = (code: number): boolean =>
  (code < 0x20 && code !== 0x09 && code !== 0x0A && code !== 0x0D) ||
  (code >= 0xD800 && code <= 0xDFFF) ||
  code === 0xFFFE || code === 0xFFFF

/**
 * Text as XML character data: markup escaped, and the characters XML 1.0
 * cannot hold at all (control characters, unpaired surrogates) dropped.
 */
export function xmlText(text: string): string {
  return dropChars(text.replace(/\r\n?/g, '\n'), notXmlChar)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** A sheet name Excel accepts: at most 31 characters, none of `[]:*?/\`, not starting or ending with `'`. */
export function sheetName(name: string): string {
  const clean = dropChars(name.replace(/[[\]:*?/\\]/g, ' '), code => code < 0x20)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31)
    .replace(/^'+|'+$/g, '')
    .trim()
  return clean || 'Board'
}

const clamp = (n: number, { min, max }: { min: number; max: number }): number => Math.min(max, Math.max(min, n))
const longestLine = (text: string): number => Math.max(0, ...text.split('\n').map((l) => l.length))

/** Column widths, in Excel's character units. Merged cells don't widen a column. */
function columnWidths(layout: SheetLayout): number[] {
  const { cells, merges, leadCols } = layout
  const width = cells[0]?.length ?? 0
  const merged = new Set(merges.map((m) => `${m.row}:${m.col}`))
  const widths: number[] = []
  for (let c = 0; c < width; c++) {
    let longest = 0
    cells.forEach((row, r) => {
      if (!merged.has(`${r}:${c}`)) longest = Math.max(longest, longestLine(row[c] ?? ''))
    })
    widths.push(clamp(longest + 2, c < leadCols ? LEAD_WIDTH : COL_WIDTH))
  }
  return widths
}

/**
 * Row heights in points, or null for one line. Excel doesn't size a row to a
 * merged cell's wrapped text, so every row taller than one line gets its
 * height set, from the lines its cells need at their column widths.
 */
function rowHeights(layout: SheetLayout, widths: number[]): (number | null)[] {
  const span = new Map(layout.merges.map((m) => [`${m.row}:${m.col}`, m.cols]))
  return layout.cells.map((row, r) => {
    let lines = 1
    row.forEach((text, c) => {
      if (!text) return
      const cols = span.get(`${r}:${c}`) ?? 1
      const room = Math.max(1, widths.slice(c, c + cols).reduce((n, w) => n + w, 0) - 1)
      const need = text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / room)), 0)
      lines = Math.max(lines, need)
    })
    return lines > 1 ? lines * LINE_PT : null
  })
}

function sheetXml(layout: SheetLayout, fillStyles: Map<string, number>): string {
  const { cells, merges, headerRows, leadCols } = layout
  const widths = columnWidths(layout)
  const heights = rowHeights(layout, widths)
  const groupStarts = new Set(merges.filter((m) => m.row < headerRows).map((m) => `${m.row}:${m.col}`))

  const pane = ((): string => {
    if (headerRows === 0 && leadCols === 0) return ''
    const active = headerRows && leadCols ? 'bottomRight' : headerRows ? 'bottomLeft' : 'topRight'
    const split = `${leadCols ? ` xSplit="${leadCols}"` : ''}${headerRows ? ` ySplit="${headerRows}"` : ''}`
    return `<pane${split} topLeftCell="${cellRef(headerRows, leadCols)}" activePane="${active}" state="frozen"/><selection pane="${active}"/>`
  })()

  const cols = widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')
  const rows = cells
    .map((row, r) => {
      const cellsXml = row
        .map((text, c) => {
          if (!text) return ''
          const style =
            r < headerRows ? (groupStarts.has(`${r}:${c}`) ? STYLE.group : STYLE.bold) : c < leadCols ? STYLE.bold : (fillStyles.get(`${r}:${c}`) ?? STYLE.body)
          const value = xmlText(text.length > CELL_MAX ? text.slice(0, CELL_MAX) : text)
          return `<c r="${cellRef(r, c)}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${value}</t></is></c>`
        })
        .join('')
      const height = heights[r]
      return `<row r="${r + 1}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cellsXml}</row>`
    })
    .join('')
  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges
        .map((m) => `<mergeCell ref="${cellRef(m.row, m.col)}:${cellRef(m.row + m.rows - 1, m.col + m.cols - 1)}"/>`)
        .join('')}</mergeCells>`
    : ''
  return (
    XML_HEAD +
    `<worksheet xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
    `<sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="${LINE_PT}"/>` +
    (cols ? `<cols>${cols}</cols>` : '') +
    `<sheetData>${rows}</sheetData>` +
    mergeXml +
    `</worksheet>`
  )
}

/** `#rrggbb` as Excel's ARGB. */
const argb = (hex: string): string => `FF${hex.slice(1).toUpperCase()}`

/**
 * styles.xml, plus the style id of each filled card cell (#38). Each distinct
 * colour gets a solid fill and a wrapping, top-aligned style like the plain
 * card cells; a colour that needs light text gets it.
 */
function stylesXml(layout: SheetLayout): { xml: string; fillStyles: Map<string, number> } {
  const fills: string[] = []
  /** One entry per distinct look (colour and text), and its cell style. */
  const looks: string[] = []
  const xfs: string[] = []
  const fillStyles = new Map<string, number>()
  const lightFonts = new Map<string, number>()
  const fonts = [
    `<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>`,
    `<font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font>`
  ]
  const BASE_FILLS = 2
  const BASE_XFS = 4
  for (const f of layout.fills ?? []) {
    const look = `${f.background}|${f.text ?? ''}`
    let index = looks.indexOf(look)
    if (index < 0) {
      looks.push(look)
      index = looks.length - 1
      let fill = fills.indexOf(f.background)
      if (fill < 0) {
        fills.push(f.background)
        fill = fills.length - 1
      }
      let font = 0
      if (f.text) {
        if (!lightFonts.has(f.text)) {
          fonts.push(`<font><color rgb="${argb(f.text)}"/><sz val="11"/><name val="Calibri"/><family val="2"/></font>`)
          lightFonts.set(f.text, fonts.length - 1)
        }
        font = lightFonts.get(f.text)!
      }
      xfs.push(`<xf numFmtId="0" fontId="${font}" fillId="${BASE_FILLS + fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>`)
    }
    fillStyles.set(`${f.row}:${f.col}`, BASE_XFS + index)
  }
  const fillXml = fills.map((hex) => `<fill><patternFill patternType="solid"><fgColor rgb="${argb(hex)}"/><bgColor indexed="64"/></patternFill></fill>`).join('')
  const xml =
    XML_HEAD +
    `<styleSheet xmlns="${MAIN_NS}">` +
    `<fonts count="${fonts.length}">${fonts.join('')}</fonts>` +
    `<fills count="${BASE_FILLS + fills.length}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fillXml}</fills>` +
    `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${BASE_XFS + xfs.length}">` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>` +
    `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="top" wrapText="1"/></xf>` +
    xfs.join('') +
    `</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  return { xml, fillStyles }
}

const CONTENT_TYPES_XML =
  XML_HEAD +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
  `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
  `<Default Extension="xml" ContentType="application/xml"/>` +
  `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
  `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
  `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
  `</Types>`

const ROOT_RELS_XML =
  XML_HEAD +
  `<Relationships xmlns="${PKG_REL_NS}">` +
  `<Relationship Id="rId1" Type="${REL_NS}/officeDocument" Target="xl/workbook.xml"/>` +
  `</Relationships>`

const WORKBOOK_RELS_XML =
  XML_HEAD +
  `<Relationships xmlns="${PKG_REL_NS}">` +
  `<Relationship Id="rId1" Type="${REL_NS}/worksheet" Target="worksheets/sheet1.xml"/>` +
  `<Relationship Id="rId2" Type="${REL_NS}/styles" Target="styles.xml"/>` +
  `</Relationships>`

const workbookXml = (name: string): string =>
  XML_HEAD +
  `<workbook xmlns="${MAIN_NS}" xmlns:r="${REL_NS}">` +
  `<sheets><sheet name="${xmlText(sheetName(name))}" sheetId="1" r:id="rId1"/></sheets>` +
  `</workbook>`

/** The .xlsx file's bytes: one sheet, named after the board. */
export function toXlsx(layout: SheetLayout, boardName: string): Uint8Array {
  const utf8 = new TextEncoder()
  const part = (name: string, xml: string): { name: string; data: Uint8Array } => ({ name, data: utf8.encode(xml) })
  const styles = stylesXml(layout)
  return storedZip([
    part('[Content_Types].xml', CONTENT_TYPES_XML),
    part('_rels/.rels', ROOT_RELS_XML),
    part('xl/workbook.xml', workbookXml(boardName)),
    part('xl/_rels/workbook.xml.rels', WORKBOOK_RELS_XML),
    part('xl/styles.xml', styles.xml),
    part('xl/worksheets/sheet1.xml', sheetXml(layout, styles.fillStyles))
  ])
}

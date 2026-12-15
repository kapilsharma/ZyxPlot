import { describe, expect, it } from 'vitest'
import { crc32 as nodeCrc32 } from 'node:zlib'
import { crc32, storedZip } from '../../src/plugin/board/zip'
import { columnName, sheetName, toXlsx, xmlText } from '../../src/plugin/board/xlsx'
import type { SheetLayout } from '../../src/plugin/board/spreadsheet'

/** Read a stored zip back through its central directory, checking every header on the way. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = bytes.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  const cdSize = view.getUint32(end + 12, true)
  let at = view.getUint32(end + 16, true)
  expect(at + cdSize).toBe(end)
  const decoder = new TextDecoder()
  const files = new Map<string, string>()
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLen = view.getUint16(at + 28, true)
    const local = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLen))
    expect(view.getUint32(local, true)).toBe(0x04034b50)
    expect(view.getUint16(local + 8, true)).toBe(0) // stored
    expect(view.getUint32(local + 14, true)).toBe(crc)
    const localName = view.getUint16(local + 26, true)
    const start = local + 30 + localName + view.getUint16(local + 28, true)
    const data = bytes.subarray(start, start + size)
    expect(nodeCrc32(data)).toBe(crc)
    files.set(name, decoder.decode(data))
    at += 46 + nameLen
  }
  return files
}

describe('zip writer (#19)', () => {
  it('computes the standard CRC-32', () => {
    const data = new TextEncoder().encode('The quick brown fox jumps over the lazy dog')
    expect(crc32(data)).toBe(0x414fa339)
    expect(crc32(new Uint8Array())).toBe(0)
  })

  it('writes entries a reader can find and check', () => {
    const enc = new TextEncoder()
    const files = unzip(storedZip([
      { name: 'a.txt', data: enc.encode('hello') },
      { name: 'dir/b.xml', data: enc.encode('<x>é</x>') }
    ]))
    expect([...files.entries()]).toEqual([
      ['a.txt', 'hello'],
      ['dir/b.xml', '<x>é</x>']
    ])
  })

  it('writes the same bytes for the same content', () => {
    const entry = { name: 'a', data: new Uint8Array([1, 2, 3]) }
    expect(storedZip([entry])).toEqual(storedZip([entry]))
  })
})

const layout: SheetLayout = {
  cells: [
    ['Part', 'Part 1', '', 'Part 2'],
    ['Character', 'S1', 'S2', 'S3'],
    ['Aria', 'Long arc', '', 'One\nTwo & <three>'],
    ['Bob', '', '=SUM(A1)', '']
  ],
  merges: [
    { row: 0, col: 1, rows: 1, cols: 2 },
    { row: 2, col: 1, rows: 1, cols: 2 }
  ],
  headerRows: 2,
  leadCols: 1,
  fills: []
}

describe('toXlsx (#19)', () => {
  const files = unzip(toXlsx(layout, 'Main plot'))
  const sheet = files.get('xl/worksheets/sheet1.xml') ?? ''

  it('holds the parts of a minimal workbook', () => {
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml'
    ])
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Main plot" sheetId="1" r:id="rId1"/>')
  })

  it('writes every non-empty cell as text, escaped, keeping line breaks', () => {
    expect(sheet).toContain('<c r="B3" s="1" t="inlineStr"><is><t xml:space="preserve">Long arc</t></is></c>')
    expect(sheet).toContain('<t xml:space="preserve">One\nTwo &amp; &lt;three&gt;</t>')
    // Never a formula: it stays the text the card shows.
    expect(sheet).toContain('<c r="C4" s="1" t="inlineStr"><is><t xml:space="preserve">=SUM(A1)</t></is></c>')
    expect(sheet).not.toContain('<f>')
    expect(sheet).not.toContain('r="C3"') // empty cells are left out
  })

  it('merges, and styles headers and row names bold', () => {
    expect(sheet).toContain('<mergeCells count="2"><mergeCell ref="B1:C1"/><mergeCell ref="B3:C3"/></mergeCells>')
    expect(sheet).toContain('<c r="B1" s="3"') // group header: bold, centred
    expect(sheet).toContain('<c r="D1" s="2"') // a group of one column: bold
    expect(sheet).toContain('<c r="A3" s="2"') // row name: bold
  })

  it('freezes the header rows and the row names', () => {
    expect(sheet).toContain('<pane xSplit="1" ySplit="2" topLeftCell="B3" activePane="bottomRight" state="frozen"/>')
  })

  it('makes a row taller for a cell of several lines', () => {
    expect(sheet).toMatch(/<row r="3" ht="30" customHeight="1">/)
    expect(sheet).toMatch(/<row r="4">/)
  })

  it('keeps its parts in the order Excel requires', () => {
    const order = ['<sheetViews>', '<sheetFormatPr', '<cols>', '<sheetData>', '<mergeCells']
    const at = order.map((tag) => sheet.indexOf(tag))
    expect(at.every((n) => n >= 0)).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
  })
})

describe('xlsx helpers (#19)', () => {
  it('names columns as Excel does', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'BA', 'ZZ', 'AAA'])
  })

  it('makes a valid sheet name from any board name', () => {
    expect(sheetName('Act 1: The [Fall]?')).toBe('Act 1 The Fall')
    expect(sheetName('a/b\\c*d')).toBe('a b c d')
    expect(sheetName("'quoted'")).toBe('quoted')
    expect(sheetName('x'.repeat(40))).toHaveLength(31)
    expect(sheetName('  ')).toBe('Board')
    expect(sheetName('a\u0000b\u001fc\td')).toBe('abcd')
  })

  it('drops characters XML cannot hold', () => {
    expect(xmlText('a\u0001b\u000bc\td')).toBe('abc\td')
    expect(xmlText('r\r\nn')).toBe('r\nn')
    expect(xmlText('ok 😀 \uD800 lone')).toBe('ok 😀  lone')
    expect(xmlText('low \uDC00 alone')).toBe('low  alone')
    expect(xmlText('a\u0000\u001f￾￿b\n')).toBe('ab\n')
    expect(xmlText('é 中 �')).toBe('é 中 �')
  })
})

describe('card colours in Excel (#38)', () => {
  const coloured: SheetLayout = {
    ...layout,
    fills: [
      { row: 2, col: 1, background: '#fbe0e3', text: null },
      { row: 2, col: 3, background: '#1a237e', text: '#f5f5f5' },
      { row: 3, col: 2, background: '#fbe0e3', text: null }
    ]
  }
  const files = unzip(toXlsx(coloured, 'Main plot'))
  const styles = files.get('xl/styles.xml') ?? ''
  const sheet = files.get('xl/worksheets/sheet1.xml') ?? ''

  it('adds one solid fill per colour, and light text where a colour needs it', () => {
    expect(styles).toContain('<fills count="4">')
    expect(styles).toContain('<fgColor rgb="FFFBE0E3"/>')
    expect(styles).toContain('<fgColor rgb="FF1A237E"/>')
    expect(styles).toContain('<font><color rgb="FFF5F5F5"/>')
    expect(styles).toContain('<cellXfs count="6">')
  })

  it('styles each filled card cell, sharing a style between cells of one colour', () => {
    expect(sheet).toContain('<c r="B3" s="4"')
    expect(sheet).toContain('<c r="D3" s="5"')
    expect(sheet).toContain('<c r="C4" s="4"')
  })

  it('writes the plain styles when nothing is coloured', () => {
    const plain = unzip(toXlsx(layout, 'Main plot')).get('xl/styles.xml') ?? ''
    expect(plain).toContain('<fills count="2">')
    expect(plain).toContain('<cellXfs count="4">')
  })
})

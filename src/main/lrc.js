'use strict'

const fs = require('node:fs/promises')
const iconv = require('iconv-lite')

/**
 * 编码判定顺序：
 *  1. UTF-8 BOM        -> utf8-bom
 *  2. 严格 UTF-8 合法  -> utf8
 *  3. GB18030 可解释   -> gbk
 *  4. 否则             -> unknown（只读）
 */
function detectEncoding(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return 'utf8-bom'
  }
  if (buf.length >= 2) {
    if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) {
      return 'unknown'
    }
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf)
    return 'utf8'
  } catch {
    // fallthrough
  }
  const gbk = iconv.decode(buf, 'gb18030')
  if (!gbk.includes('\uFFFD') && !hasControlGarbage(gbk)) return 'gbk'
  return 'unknown'
}

function hasControlGarbage(text) {
  let bad = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 32 && code !== 9 && code !== 10 && code !== 13 && code !== 12) bad++
  }
  return bad > Math.max(2, text.length * 0.02)
}

function detectEol(text) {
  const i = text.indexOf('\n')
  if (i === -1) {
    return text.includes('\r') ? 'cr' : 'crlf'
  }
  return i > 0 && text[i - 1] === '\r' ? 'crlf' : 'lf'
}

function decode(buf, encoding) {
  if (encoding === 'utf8-bom') return buf.subarray(3).toString('utf8')
  if (encoding === 'gbk') return iconv.decode(buf, 'gb18030')
  return buf.toString('utf8')
}

function encode(text, encoding) {
  if (encoding === 'gbk') return iconv.encode(text, 'gb18030')
  if (encoding === 'utf8-bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')])
  return Buffer.from(text, 'utf8')
}

function normalizeEol(text, eol) {
  const eolStr = eol === 'lf' ? '\n' : eol === 'cr' ? '\r' : '\r\n'
  return text.replace(/\r\n|\r|\n/g, eolStr)
}

const ENCODING_LABEL = {
  utf8: 'UTF-8',
  'utf8-bom': 'UTF-8 BOM',
  gbk: 'GBK',
  unknown: '未知编码'
}

const EOL_LABEL = { crlf: 'CRLF', lf: 'LF', cr: 'CR' }

async function read(file) {
  const buf = await fs.readFile(file)
  const encoding = detectEncoding(buf)
  const st = await fs.stat(file)
  if (encoding === 'unknown') {
    return {
      ok: false,
      encoding,
      encodingLabel: ENCODING_LABEL.unknown,
      eol: 'crlf',
      eolLabel: 'CRLF',
      content: '',
      mtimeMs: st.mtimeMs,
      size: st.size,
      message: '编码无法识别，已切换为只读'
    }
  }
  const raw = decode(buf, encoding)
  const eol = detectEol(raw)
  return {
    ok: true,
    encoding,
    encodingLabel: ENCODING_LABEL[encoding],
    eol,
    eolLabel: EOL_LABEL[eol],
    content: raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n'),
    rawLength: raw.length,
    mtimeMs: st.mtimeMs,
    size: st.size,
    lineCount: raw.length ? raw.split(/\r\n|\r|\n/).length : 0
  }
}

async function save(file, content, encoding, eol) {
  if (!encoding || encoding === 'unknown') {
    throw new Error('编码未知，禁止写入')
  }
  const text = normalizeEol(content, eol)
  const buf = encode(text, encoding)
  await fs.writeFile(file, buf)
  const st = await fs.stat(file)
  return {
    mtimeMs: st.mtimeMs,
    size: st.size,
    eol,
    encoding,
    encodingLabel: ENCODING_LABEL[encoding],
    eolLabel: EOL_LABEL[eol]
  }
}

module.exports = { read, save, detectEncoding, detectEol, ENCODING_LABEL, EOL_LABEL }

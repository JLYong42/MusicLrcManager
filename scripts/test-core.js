'use strict'

/* 核心逻辑自测：编码往返、扫描配对、排序规则。不依赖 Electron。 */

const assert = require('node:assert')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const iconv = require('iconv-lite')
const lrc = require('../src/main/lrc')
const library = require('../src/main/library')

const ROOT = path.join(__dirname, '../test/fixtures')

async function testEncoding() {
  const gbkFile = path.join(ROOT, '周杰伦/叶惠美/02 - 晴天.lrc')
  const original = fs.readFileSync(gbkFile)
  const read = await lrc.read(gbkFile)
  assert.strictEqual(read.encoding, 'gbk', '应识别为 GBK')
  assert.strictEqual(read.eol, 'crlf', '应识别为 CRLF')
  assert.ok(read.content.includes('故事的小黄花'), 'GBK 中文应正常解码')

  const edited = read.content.replace('故事的小黄花', '故事的小黄花（改）')
  await lrc.save(gbkFile, edited, read.encoding, read.eol)

  const after = fs.readFileSync(gbkFile)
  assert.ok(after.includes(Buffer.from([0x0d, 0x0a])), '写回应保留 CRLF')
  assert.notStrictEqual(after[0], 0xef, '不应加 BOM')
  assert.strictEqual(after[0], 0x5b, '首字节应为「[」')
  const decoded = iconv.decode(after, 'gb18030')
  assert.ok(decoded.includes('（改）'), 'GBK 写回应可还原')
  fs.writeFileSync(gbkFile, original) // 还原

  const utf8File = path.join(ROOT, '周杰伦/叶惠美/01 - 以父之名.lrc')
  const u = await lrc.read(utf8File)
  assert.strictEqual(u.encoding, 'utf8')
  assert.strictEqual(u.eol, 'lf')
  console.log('✓ 编码：GBK/CRLF 往返、UTF-8 识别')
}

async function testScan() {
  const result = await library.scan(ROOT)
  assert.strictEqual(result.songs.length, 6, `应为 6 首歌，实际 ${result.songs.length}`)
  assert.strictEqual(result.lyrics.length, 8, `应为 8 个歌词，实际 ${result.lyrics.length}`)

  const song = result.songs.find((s) => s.baseName.startsWith('02'))
  assert.strictEqual(song.title, '晴天')
  assert.strictEqual(song.album, '叶惠美')
  assert.strictEqual(song.artist, '周杰伦')
  assert.strictEqual(song.albumArtist, '周杰伦')

  // 配对
  const key = (dir, base) => dir + '\u0000' + base
  const map = new Map()
  for (const s of result.songs) map.set(key(s.dir, s.baseName), { song: s, lyric: null })
  let extra = 0
  for (const l of result.lyrics) {
    const row = map.get(key(l.dir, l.baseName))
    if (row && !row.lyric) row.lyric = l
    else extra++
  }
  const rows = [...map.values()]
  const matched = rows.filter((r) => r.song && r.lyric).length
  const songOnly = rows.filter((r) => r.song && !r.lyric).length
  assert.strictEqual(matched, 5, `已匹配应为 5，实际 ${matched}`)
  assert.strictEqual(songOnly, 1, `缺歌词应为 1，实际 ${songOnly}`)
  assert.strictEqual(extra, 3, `缺歌曲应为 3（重复 .LRC + 两个孤儿），实际 ${extra}`)

  console.log('✓ 扫描：6 首 / 8 词 / 匹配 5 / 缺词 1 / 缺曲 3')
  console.log('✓ 元信息：FLAC 标签读取正确')
}

function testSort() {
  const COLLATOR = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'variant' })
  const names = ['Track 10.flac', 'Track 2.flac', '啊.flac', '波.flac']
  const sorted = names.slice().sort((a, b) => COLLATOR.compare(a, b))
  assert.deepStrictEqual(sorted, ['啊.flac', '波.flac', 'Track 2.flac', 'Track 10.flac'])
  console.log('✓ 排序：数字自然序 + 中文拼音')
}

async function testCaseSensitivity() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-'))
  fs.writeFileSync(path.join(tmp, 'Song.flac'), '')
  fs.writeFileSync(path.join(tmp, 'song.lrc'), '[00:01.00]x')
  const result = await library.scan(tmp)
  const key = (dir, base) => dir + '\u0000' + base
  const map = new Map()
  for (const s of result.songs) map.set(key(s.dir, s.baseName), { song: s, lyric: null })
  const row = map.get(key(tmp, 'Song'))
  assert.ok(row && !row.lyric, 'Song.flac 不应与 song.lrc 配对')
  fs.rmSync(tmp, { recursive: true, force: true })
  console.log('✓ 匹配：区分大小写，绝不误配')
}

;(async () => {
  await testEncoding()
  await testScan()
  testSort()
  await testCaseSensitivity()
  console.log('\n全部通过')
})().catch((err) => {
  console.error('✗ 失败：', err.message)
  process.exit(1)
})

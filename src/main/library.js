'use strict'

const fs = require('node:fs/promises')
const path = require('node:path')
const mm = require('music-metadata')

const AUDIO_EXT = new Set(['.flac', '.mp3', '.m4a', '.aac', '.wav', '.ogg', '.ape'])
const LRC_EXT = new Set(['.lrc'])
const IGNORE_NAMES = new Set(['thumbs.db', 'desktop.ini', '.ds_store'])

/** path -> { mtimeMs, size, meta } */
const metaCache = new Map()

function isIgnored(name) {
  if (!name) return true
  if (name.startsWith('.')) return true
  if (name.startsWith('~$')) return true
  const low = name.toLowerCase()
  if (IGNORE_NAMES.has(low)) return true
  const ext = path.extname(low)
  if (ext === '.bak' || ext === '.tmp') return true
  return false
}

async function walk(dir, out, skipped) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (err) {
    skipped.push({ path: dir, error: err.message })
    return
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    if (isIgnored(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(full, out, skipped)
    } else if (entry.isFile()) {
      out.push(full)
    }
  }
}

async function statSafe(p) {
  try {
    const st = await fs.stat(p)
    return st.isFile() ? st : null
  } catch {
    return null
  }
}

function normalizeArtist(value) {
  if (Array.isArray(value)) return value.filter(Boolean).join('; ') || null
  if (typeof value === 'string' && value.trim()) return value.trim()
  return null
}

async function parseMeta(file, st) {
  const cached = metaCache.get(file)
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.meta
  }
  let meta = { title: null, album: null, artist: null, albumArtist: null }
  try {
    const parsed = await mm.parseFile(file, { duration: false, skipCovers: true })
    const c = parsed.common || {}
    meta = {
      title: normalizeArtist(c.title),
      album: normalizeArtist(c.album),
      artist: normalizeArtist(c.artist),
      albumArtist: normalizeArtist(c.albumartist || c['album artist'] || c.album_artist)
    }
  } catch {
    // 损坏或无标签：保持空值，不阻断扫描
  }
  metaCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, meta })
  return meta
}

async function mapLimit(items, limit, fn, onTick) {
  let index = 0
  let done = 0
  const workers = new Array(Math.min(limit, items.length || 1)).fill(0).map(async () => {
    while (index < items.length) {
      const current = index++
      await fn(items[current], current)
      done += 1
      if (onTick) onTick(done, items.length)
    }
  })
  await Promise.all(workers)
}

/**
 * 扫描一个音乐库根目录，返回 { songs, lyrics, skipped, tookMs }
 * 元信息按 mtime+size 缓存，重复扫描只解析变化的文件。
 */
async function scan(root, onProgress) {
  const startedAt = Date.now()
  const files = []
  const skipped = []
  await walk(root, files, skipped)

  const audioFiles = []
  const lyricFiles = []

  for (const file of files) {
    const ext = path.extname(file).toLowerCase()
    if (AUDIO_EXT.has(ext)) audioFiles.push(file)
    else if (LRC_EXT.has(ext)) lyricFiles.push(file)
  }

  const songs = []
  let lastTick = 0
  await mapLimit(audioFiles, 8, async (file) => {
    const st = await statSafe(file)
    if (!st) return
    const meta = await parseMeta(file, st)
    songs.push({
      path: file,
      dir: path.dirname(file),
      baseName: path.basename(file, path.extname(file)),
      ext: path.extname(file).slice(1).toLowerCase(),
      fileName: path.basename(file),
      title: meta.title,
      album: meta.album,
      artist: meta.artist,
      albumArtist: meta.albumArtist,
      size: st.size,
      mtimeMs: st.mtimeMs
    })
  }, (done) => {
    const now = Date.now()
    if (onProgress && (now - lastTick > 120 || done === audioFiles.length)) {
      lastTick = now
      onProgress({ phase: 'meta', done, total: audioFiles.length })
    }
  })

  const lyrics = []
  for (const file of lyricFiles) {
    const st = await statSafe(file)
    if (!st) continue
    lyrics.push({
      path: file,
      dir: path.dirname(file),
      baseName: path.basename(file, path.extname(file)),
      ext: path.extname(file).slice(1).toLowerCase(),
      fileName: path.basename(file),
      size: st.size,
      mtimeMs: st.mtimeMs
    })
  }

  // 清理已不存在的缓存
  const alive = new Set(audioFiles)
  for (const key of metaCache.keys()) {
    if (!alive.has(key)) metaCache.delete(key)
  }

  return { root, songs, lyrics, skipped, tookMs: Date.now() - startedAt }
}

module.exports = { scan, AUDIO_EXT, LRC_EXT }

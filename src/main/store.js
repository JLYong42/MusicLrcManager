'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { app } = require('electron')

const DEFAULTS = {
  libraries: [],
  lastLibraryId: null,
  sortChain: null,
  filter: 'all',
  theme: 'system',
  windowBounds: null,
  columnWidths: null,
  paneWidths: null,
  selections: {}
}

let cache = null
let writeTimer = null

function configPath() {
  return path.join(app.getPath('userData'), 'config.json')
}

function load() {
  if (cache) return cache
  try {
    const raw = fs.readFileSync(configPath(), 'utf8')
    cache = Object.assign({}, DEFAULTS, JSON.parse(raw))
  } catch {
    cache = Object.assign({}, DEFAULTS)
  }
  return cache
}

function flush() {
  try {
    fs.mkdirSync(path.dirname(configPath()), { recursive: true })
    fs.writeFileSync(configPath(), JSON.stringify(cache, null, 2), 'utf8')
  } catch (err) {
    console.error('保存配置失败', err)
  }
}

function all() {
  return JSON.parse(JSON.stringify(load()))
}

function patch(partial) {
  load()
  Object.assign(cache, partial || {})
  if (writeTimer) clearTimeout(writeTimer)
  writeTimer = setTimeout(() => {
    writeTimer = null
    flush()
  }, 250)
  return all()
}

function flushNow() {
  if (writeTimer) {
    clearTimeout(writeTimer)
    writeTimer = null
  }
  if (cache) flush()
}

module.exports = { all, patch, flushNow }

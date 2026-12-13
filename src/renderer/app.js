(() => {
'use strict'

const api = window.api
const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))

const COLLATOR = new Intl.Collator('zh-Hans-CN', { numeric: true, sensitivity: 'variant' })
const DEFAULT_CHAIN = [
  { key: 'file', dir: 'asc' },
  { key: 'title', dir: 'asc' },
  { key: 'album', dir: 'asc' },
  { key: 'artist', dir: 'asc' },
  { key: 'albumArtist', dir: 'asc' }
]
const KEY_LABEL = {
  file: '文件名',
  title: '名称',
  album: '专辑',
  artist: '艺术家',
  albumArtist: '专辑艺术家'
}
const MIN_PAIR = 620
const MIN_RIGHT = 340

const state = {
  config: { libraries: [], selections: {} },
  lib: null,
  all: [],
  view: [],
  chain: [],
  pinned: 0,
  filter: 'all',
  selectedIndex: -1,
  selectedPath: null,
  selectedEl: null,
  scanToken: 0,
  scanning: false,
  editor: { path: null, encoding: null, eol: null, dirty: false, canEdit: false, row: null },
  colWidths: {},
  pairW: 940,
  leftW: 640,
  theme: 'system',
  renaming: null
}

let saveTimer = null
function persist(patch, immediate = false) {
  Object.assign(state.config, patch)
  if (saveTimer) clearTimeout(saveTimer)
  if (immediate) {
    saveTimer = null
    api.setConfig(patch)
    return
  }
  saveTimer = setTimeout(() => {
    saveTimer = null
    api.setConfig(patch)
  }, 200)
}

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

const fmtNum = (n) => Number(n || 0).toLocaleString('zh-CN')

let toastTimer = null
function toast(message) {
  const el = $('#toast')
  el.textContent = message
  el.classList.remove('hidden')
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2400)
}

/* ---------------- init ---------------- */

async function init() {
  const cfg = (await api.getConfig()) || {}
  state.config = Object.assign({ libraries: [], selections: {} }, cfg)

  state.chain =
    Array.isArray(cfg.sortChain) && cfg.sortChain.length
      ? cfg.sortChain.filter((k) => KEY_LABEL[k.key]).map((k) => ({ key: k.key, dir: k.dir === 'desc' ? 'desc' : 'asc' }))
      : cloneChain(DEFAULT_CHAIN)
  state.pinned = Math.max(0, Math.min(Number(cfg.sortPinned) || 0, state.chain.length))
  state.filter = ['all', 'unmatched', 'songOnly', 'lyricOnly'].includes(cfg.filter) ? cfg.filter : 'all'
  state.theme = ['system', 'light', 'dark'].includes(cfg.theme) ? cfg.theme : 'system'
  state.colWidths = Object.assign({}, cfg.columnWidths || {})
  const pw = cfg.paneWidths || {}
  state.pairW = Number(pw.pair) || 940
  state.leftW = Number(pw.left) || 640

  applyTheme()
  applySizes()
  renderFilter()
  renderChain()
  renderLibrarySelect()
  bindEvents()

  const last = (state.config.libraries || []).find((lib) => lib.id === cfg.lastLibraryId)
  if (last) await openLibrary(last)
  else $('#welcome').classList.remove('hidden')
}

const cloneChain = (chain) => chain.map((k) => ({ key: k.key, dir: k.dir }))

function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.theme)
}

function applySizes() {
  const root = document.documentElement.style
  root.setProperty('--pair-w', state.pairW + 'px')
  root.setProperty('--left-w', state.leftW + 'px')
  for (const key of Object.keys(state.colWidths)) {
    const value = state.colWidths[key]
    if (typeof value === 'number' && value > 0) root.setProperty('--c-' + key, value + 'px')
    else root.removeProperty('--c-' + key)
  }
}

/* ---------------- library ---------------- */

function renderLibrarySelect() {
  const select = $('#libSelect')
  const libs = state.config.libraries || []
  if (!libs.length) {
    select.innerHTML = '<option value="">（未选择音乐库）</option>'
    return
  }
  select.innerHTML = libs.map((lib) => `<option value="${esc(lib.id)}">${esc(lib.name)}</option>`).join('')
  if (state.lib) select.value = state.lib.id
}

async function addLibrary() {
  const folder = await api.pickFolder()
  if (!folder) return
  const libs = state.config.libraries || []
  let lib = libs.find((item) => item.path === folder)
  if (!lib) {
    const name = folder.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || folder
    lib = { id: crypto.randomUUID(), path: folder, name }
    libs.push(lib)
    state.config.libraries = libs
    persist({ libraries: libs }, true)
  }
  renderLibrarySelect()
  await openLibrary(lib)
}

async function openLibrary(lib) {
  state.lib = lib
  state.selectedPath = null
  state.selectedIndex = -1
  state.selectedEl = null
  clearEditor('从左侧或中间选择一行')
  renderLibrarySelect()
  persist({ lastLibraryId: lib.id })
  $('#statusPath').textContent = lib.path
  $('#welcome').classList.add('hidden')
  await scan({ restore: true })
}

async function scan({ restore = false, selectPath = null, silent = false } = {}) {
  if (!state.lib) return
  const token = ++state.scanToken
  state.scanning = true
  const hint = $('#scanHint')
  if (!silent) hint.textContent = '正在扫描…'

  const result = await api.scan(state.lib.path, token)
  if (token !== state.scanToken) return
  state.scanning = false
  hint.textContent = ''

  if (result.error) {
    toast('扫描失败：' + result.error)
    return
  }

  state.all = buildRows(result.songs || [], result.lyrics || [])

  const remembered = restore ? (state.config.selections || {})[state.lib.id] : null
  const targetPath = selectPath || (remembered && remembered.path) || null
  const rememberedScroll = restore && remembered ? Number(remembered.scrollTop) || 0 : 0

  applyFilterAndSort()
  renderTable()
  renderCounts()

  let index = 0
  if (targetPath) {
    const found = state.view.findIndex((row) => row.id === targetPath)
    if (found >= 0) index = found
  }
  if (state.view.length) {
    await selectRow(index, { keepScroll: Boolean(rememberedScroll) })
    if (rememberedScroll) $('#pairScroll').scrollTop = rememberedScroll
  } else {
    renderEmptyState()
  }

  api.watch(state.lib.path)
  $('#statusMsg').textContent = result.skipped && result.skipped.length ? `已跳过 ${result.skipped.length} 个无法读取的位置` : ''
}

function buildRows(songs, lyrics) {
  const map = new Map()
  const rows = []
  const keyOf = (dir, base) => dir + '\u0000' + base

  for (const song of songs) {
    const key = keyOf(song.dir, song.baseName)
    let row = map.get(key)
    if (!row) {
      row = { id: song.path, key, song: null, lyric: null }
      map.set(key, row)
      rows.push(row)
    }
    row.song = song
  }

  const sorted = lyrics.slice().sort((a, b) => COLLATOR.compare(a.fileName, b.fileName))
  for (const lyric of sorted) {
    const key = keyOf(lyric.dir, lyric.baseName)
    const row = map.get(key)
    if (row && !row.lyric) {
      row.lyric = lyric
      continue
    }
    rows.push({ id: lyric.path, key: key + '\u0000' + lyric.path, song: null, lyric, extra: true })
  }

  for (const row of rows) {
    row.status = row.song && row.lyric ? 'matched' : row.song ? 'songOnly' : 'lyricOnly'
  }
  return rows
}

function applyFilterAndSort() {
  let list = state.all
  if (state.filter === 'unmatched') list = list.filter((row) => row.status !== 'matched')
  else if (state.filter === 'songOnly') list = list.filter((row) => row.status === 'songOnly')
  else if (state.filter === 'lyricOnly') list = list.filter((row) => row.status === 'lyricOnly')

  const chain = state.chain
  state.view = list.slice().sort((a, b) => {
    for (const key of chain) {
      const va = sortValue(a, key.key)
      const vb = sortValue(b, key.key)
      if (!va && !vb) continue
      if (!va) return 1
      if (!vb) return -1
      const cmp = COLLATOR.compare(va, vb)
      if (cmp !== 0) return key.dir === 'desc' ? -cmp : cmp
    }
    return COLLATOR.compare(a.id, b.id)
  })
}

function sortValue(row, key) {
  if (key === 'file') return row.song ? row.song.fileName : row.lyric ? row.lyric.fileName : ''
  if (!row.song) return ''
  return row.song[key] || ''
}

/* ---------------- table ---------------- */

function renderTable() {
  const body = $('#pairBody')
  if (!state.view.length) {
    body.innerHTML = ''
    renderEmptyState()
    return
  }

  const html = []
  for (let i = 0; i < state.view.length; i++) {
    const row = state.view[i]
    const sel = state.selectedPath && row.id === state.selectedPath ? ' sel' : ''

    let left
    if (row.song) {
      const tag = row.status === 'songOnly' ? '<span class="tag">缺歌词</span>' : ''
      left =
        `<div class="lrow">` +
        `<div class="cell filecell" data-side="song"><span class="nm">${esc(row.song.fileName)}</span>${tag}</div>` +
        `<div class="cell"><span class="nm">${esc(row.song.title || '')}</span></div>` +
        `<div class="cell"><span class="nm">${esc(row.song.album || '')}</span></div>` +
        `<div class="cell"><span class="nm">${esc(row.song.artist || '')}</span></div>` +
        `<div class="cell"><span class="nm">${esc(row.song.albumArtist || '')}</span></div>` +
        `</div>`
    } else {
      left = `<div class="lrow"><div class="cell vacant" style="grid-column:1/-1"></div></div>`
    }

    let mid
    if (row.lyric) {
      const tag = row.status === 'lyricOnly' ? '<span class="tag blue">缺歌曲</span>' : ''
      mid = `<div class="mrow" data-side="lyric"><span class="nm">${esc(row.lyric.fileName)}</span>${tag}</div>`
    } else {
      mid = `<div class="mrow vacant"></div>`
    }

    html.push(`<div class="prow${sel}" data-i="${i}" data-id="${esc(row.id)}">${left}${mid}</div>`)
  }

  body.innerHTML = html.join('')
  state.selectedEl = state.selectedPath ? body.querySelector(`.prow[data-id="${cssEscape(state.selectedPath)}"]`) : null
}

function cssEscape(value) {
  if (window.CSS && CSS.escape) return CSS.escape(value)
  return String(value).replace(/["\\]/g, '\\$&')
}

function renderEmptyState() {
  const message = state.all.length ? '没有符合条件的行' : '这个文件夹里没有找到音频或歌词文件'
  $('#pairBody').innerHTML = `<div class="emptyhint">${message}</div>`
  clearEditor(message)
}

function renderCounts() {
  const songs = state.all.filter((r) => r.song).length
  const lyrics = state.all.filter((r) => r.lyric).length
  const matched = state.all.filter((r) => r.status === 'matched').length
  const songOnly = state.all.filter((r) => r.status === 'songOnly').length
  const lyricOnly = state.all.filter((r) => r.status === 'lyricOnly').length
  $('#statusCounts').textContent =
    `${fmtNum(songs)} 首 · ${fmtNum(lyrics)} 词 · 已匹配 ${fmtNum(matched)} · 缺歌词 ${fmtNum(songOnly)} · 缺歌曲 ${fmtNum(lyricOnly)}` +
    (state.filter !== 'all' ? ` · 当前 ${fmtNum(state.view.length)} 行` : '')
}

function selectRowDom(id) {
  if (state.selectedEl) state.selectedEl.classList.remove('sel')
  const el = id ? $('#pairBody').querySelector(`.prow[data-id="${cssEscape(id)}"]`) : null
  if (el) el.classList.add('sel')
  state.selectedEl = el
}

/* ---------------- selection & editor ---------------- */

async function selectRow(index, options = {}) {
  if (index < 0 || index >= state.view.length) return
  if (state.editor.dirty) setDirty(false)

  state.selectedIndex = index
  const row = state.view[index]
  state.selectedPath = row.id
  selectRowDom(row.id)
  if (!options.keepScroll) scrollRowIntoView(index)
  rememberSelection()

  if (row.lyric) await loadEditor(row)
  else clearEditor('该歌曲没有同名歌词文件')
}

function rememberSelection() {
  if (!state.lib) return
  const selections = state.config.selections || {}
  selections[state.lib.id] = { path: state.selectedPath, scrollTop: $('#pairScroll').scrollTop }
  state.config.selections = selections
  persist({ selections })
}

let rememberTimer = null
function rememberSelectionDebounced() {
  if (rememberTimer) clearTimeout(rememberTimer)
  rememberTimer = setTimeout(rememberSelection, 350)
}

function scrollRowIntoView(index) {
  const scroller = $('#pairScroll')
  const body = $('#pairBody')
  const el = body.children[index]
  if (!el) return
  const headH = $('#pairHead').offsetHeight
  const top = el.offsetTop
  const bottom = top + el.offsetHeight
  if (top < scroller.scrollTop + headH) scroller.scrollTop = top - headH
  else if (bottom > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = bottom - scroller.clientHeight
}

async function loadEditor(row) {
  const res = await api.readLyric(row.lyric.path)
  const editor = $('#editor')

  state.editor.path = row.lyric.path
  state.editor.encoding = res.encoding
  state.editor.eol = res.eol
  state.editor.canEdit = Boolean(res.ok)
  state.editor.row = row

  $('#edName').textContent = row.lyric.fileName
  $('#edMeta').textContent = `${res.encodingLabel || ''} · ${res.eolLabel || ''}`
  $('#edEmpty').classList.add('hidden')
  editor.disabled = !res.ok
  editor.value = res.content || ''
  editor.scrollTop = 0
  updateGutter()
  updateCaret()
  setDirty(false)
  updateEditorState()

  if (!res.ok) $('#edMeta').textContent = res.message || '编码无法识别，只读'
}

function clearEditor(message) {
  state.editor.path = null
  state.editor.encoding = null
  state.editor.eol = null
  state.editor.canEdit = false
  state.editor.row = null
  const editor = $('#editor')
  editor.value = ''
  editor.disabled = true
  $('#edName').textContent = '未选择'
  $('#edMeta').textContent = ''
  $('#gutter').textContent = ''
  $('#edLines').textContent = ''
  $('#edPos').textContent = ''
  const empty = $('#edEmpty')
  empty.textContent = message || '从左侧或中间选择一行'
  empty.classList.remove('hidden')
  setDirty(false)
}

function updateEditorState() {
  const el = $('#edState')
  el.classList.toggle('dirty', state.editor.dirty)
  if (!state.editor.path) el.textContent = ''
  else if (!state.editor.canEdit) el.textContent = '只读'
  else el.textContent = state.editor.dirty ? '未保存 ●' : '已保存'
}

function setDirty(dirty) {
  state.editor.dirty = dirty
  api.setDirty(dirty)
  updateEditorState()
}

function updateGutter() {
  const editor = $('#editor')
  if (editor.disabled || !editor.value) {
    $('#gutter').textContent = ''
    $('#edLines').textContent = ''
    return
  }
  const count = editor.value.split('\n').length
  let out = ''
  for (let i = 1; i <= count; i++) out += (i === 1 ? '' : '\n') + i
  $('#gutter').textContent = out
  $('#gutter').scrollTop = editor.scrollTop
  $('#edLines').textContent = `${count} 行`
}

function updateCaret() {
  const editor = $('#editor')
  if (!state.editor.path) {
    $('#edPos').textContent = ''
    return
  }
  const pos = editor.selectionStart || 0
  const before = editor.value.slice(0, pos)
  const line = before.split('\n').length
  const col = pos - before.lastIndexOf('\n')
  $('#edPos').textContent = `第 ${line} 行，第 ${col} 列`
}

async function saveEditor({ advance = false } = {}) {
  const ed = state.editor
  if (!ed.path) return false
  if (!ed.canEdit) {
    toast('该文件编码无法识别，禁止写入')
    return false
  }
  const res = await api.saveLyric({
    path: ed.path,
    content: $('#editor').value,
    encoding: ed.encoding,
    eol: ed.eol
  })
  if (!res.ok) {
    toast('保存失败：' + res.error)
    return false
  }
  setDirty(false)
  if (ed.row && ed.row.lyric) ed.row.lyric.mtimeMs = res.mtimeMs
  $('#statusMsg').textContent = '已保存 · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false })
  if (advance) {
    const next = state.selectedIndex + 1
    if (next < state.view.length) await selectRow(next)
  } else {
    $('#editor').focus()
  }
  return true
}

/* ---------------- sort ---------------- */

function renderChain() {
  $('#sortChain').innerHTML = state.chain
    .map(
      (item, i) =>
        `<span class="chip" draggable="true" data-index="${i}" data-key="${item.key}">` +
        `${esc(KEY_LABEL[item.key] || item.key)} <b>${item.dir === 'asc' ? '↑' : '↓'}</b>` +
        `<i data-remove="${i}" title="移除">×</i></span>`
    )
    .join('')
  renderHeaderArrows()
}

function renderHeaderArrows() {
  $$('.hcell[data-key]').forEach((cell) => {
    const found = state.chain.find((item) => item.key === cell.dataset.key)
    const arrow = cell.querySelector('.arrow')
    if (arrow) arrow.textContent = found ? (found.dir === 'asc' ? '▲' : '▼') : ''
  })
}

function toggleSort(key) {
  const idx = state.chain.findIndex((item) => item.key === key)
  if (idx >= 0 && idx < state.pinned) {
    // 已是显式指定的键：切换升降序
    state.chain[idx].dir = state.chain[idx].dir === 'asc' ? 'desc' : 'asc'
  } else {
    // 新键插入到已指定键之后、默认键之前
    let item
    if (idx >= 0) item = state.chain.splice(idx, 1)[0]
    else item = { key, dir: 'asc' }
    const at = Math.min(state.pinned, state.chain.length)
    state.chain.splice(at, 0, item)
    state.pinned = Math.min(state.pinned + 1, state.chain.length)
  }
  persist({ sortChain: state.chain, sortPinned: state.pinned })
  renderChain()
  refreshView()
}

function refreshView() {
  const keepId = state.selectedPath
  applyFilterAndSort()
  renderTable()
  renderCounts()
  if (keepId) {
    const idx = state.view.findIndex((row) => row.id === keepId)
    if (idx >= 0) {
      state.selectedIndex = idx
      selectRowDom(keepId)
      scrollRowIntoView(idx)
    }
  }
}

/* ---------------- filter ---------------- */

function renderFilter() {
  $$('#filterSeg button').forEach((btn) => btn.classList.toggle('on', btn.dataset.filter === state.filter))
}

function setFilter(filter) {
  state.filter = filter
  persist({ filter })
  renderFilter()
  applyFilterAndSort()
  renderTable()
  renderCounts()
  if (state.view.length) selectRow(0)
  else renderEmptyState()
}

/* ---------------- context menu ---------------- */

let menuActions = []

function showContextMenu(x, y, row, side) {
  const menu = $('#ctxMenu')
  const file = side === 'song' ? row.song && row.song.path : row.lyric && row.lyric.path
  if (!file) return hideContextMenu()

  menuActions = [
    { label: '重命名', key: 'F2', action: () => startRename(row, side) },
    { sep: true },
    {
      label: '打开所在文件夹',
      action: async () => {
        try {
          const r = await api.openFolder(file)
          if (r && r.ok === false) {
            toast(r.error)
            if (r.error.includes('不存在')) scan({ silent: true })
          }
        } catch (err) {
          toast(`打开失败：${err && err.message ? err.message : '未知错误'}`)
        }
      }
    },
    { label: '复制完整路径', action: () => api.copyText(file) },
    { label: '复制文件名', action: () => api.copyText(file.split(/[\\/]/).pop()) },
    {
      label: '用默认程序打开',
      action: async () => {
        const r = await api.openPath(file)
        if (r && r.ok === false) toast(r.error)
      }
    },
    { sep: true },
    { label: '删除到回收站', danger: true, action: () => trashFile(file) }
  ]

  let idx = 0
  menu.innerHTML = menuActions
    .map((item) => {
      if (item.sep) return '<div class="sep"></div>'
      const i = idx++
      return `<div class="item${item.danger ? ' danger' : ''}" data-action="${i}">${esc(item.label)}${
        item.key ? `<span class="key">${item.key}</span>` : ''
      }</div>`
    })
    .join('')

  menu.querySelectorAll('.item').forEach((el) => {
    el.addEventListener('click', () => {
      const action = menuActions[Number(el.dataset.action)]
      hideContextMenu()
      if (action) action.action()
    })
  })

  menu.classList.remove('hidden')
  const rect = menu.getBoundingClientRect()
  menu.style.left = Math.min(x, window.innerWidth - rect.width - 8) + 'px'
  menu.style.top = Math.min(y, window.innerHeight - rect.height - 8) + 'px'
}

function hideContextMenu() {
  $('#ctxMenu').classList.add('hidden')
}

async function trashFile(file) {
  const ok = await api.confirm({ message: '删除到回收站？', detail: file, confirmLabel: '删除' })
  if (!ok) return
  const res = await api.trash(file)
  if (!res.ok) return toast('删除失败：' + res.error)
  await scan({ silent: true })
}

/* ---------------- rename ---------------- */

function startRename(row, side) {
  const index = state.view.indexOf(row)
  if (index < 0) return
  const prow = $('#pairBody').querySelector(`.prow[data-i="${index}"]`)
  if (!prow) return
  const cell = side === 'song' ? prow.querySelector('.lrow .cell.filecell') : prow.querySelector('.mrow')
  const target = side === 'song' ? row.song : row.lyric
  if (!cell || !target) return

  const current = target.baseName
  const oldHtml = cell.innerHTML
  cell.innerHTML = ''
  const input = document.createElement('input')
  input.className = 'renameInput'
  input.value = current
  cell.appendChild(input)
  input.focus()
  input.select()

  const finish = async (commit) => {
    if (!state.renaming) return
    state.renaming = null
    const value = input.value
    if (!commit || value === current) {
      cell.innerHTML = oldHtml
      return
    }
    const res = await api.rename(target.path, value)
    if (!res.ok) {
      toast(res.error)
      cell.innerHTML = oldHtml
      return
    }
    await scan({ silent: true, selectPath: res.path })
    toast('已重命名为 ' + res.path.split(/[\\/]/).pop())
  }

  state.renaming = { row, side }
  input.addEventListener('keydown', (e) => {
    e.stopPropagation()
    if (e.key === 'Enter') {
      e.preventDefault()
      finish(true)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      finish(false)
    }
  })
  input.addEventListener('blur', () => finish(false))
}

/* ---------------- events ---------------- */

function bindEvents() {
  $('#libSelect').addEventListener('change', async (e) => {
    const lib = (state.config.libraries || []).find((item) => item.id === e.target.value)
    if (lib) await openLibrary(lib)
  })

  $('#libSelect').addEventListener('contextmenu', async (e) => {
    e.preventDefault()
    if (!state.lib) return
    const ok = await api.confirm({
      message: `移除音乐库「${state.lib.name}」？`,
      detail: '只会从列表中移除，不会删除磁盘上的任何文件。',
      confirmLabel: '移除'
    })
    if (!ok) return
    const libs = (state.config.libraries || []).filter((lib) => lib.id !== state.lib.id)
    state.config.libraries = libs
    persist({ libraries: libs, lastLibraryId: null }, true)
    state.lib = null
    state.all = []
    state.view = []
    state.selectedPath = null
    renderTable()
    renderCounts()
    renderLibrarySelect()
    clearEditor('从左侧或中间选择一行')
    $('#statusPath').textContent = '未选择音乐库'
    if (libs.length) await openLibrary(libs[0])
    else $('#welcome').classList.remove('hidden')
  })

  $('#btnAddLib').addEventListener('click', addLibrary)
  $('#btnPick').addEventListener('click', addLibrary)
  $('#btnRefresh').addEventListener('click', () => scan({ silent: true }))

  $('#btnTheme').addEventListener('click', () => {
    const order = ['system', 'light', 'dark']
    state.theme = order[(order.indexOf(state.theme) + 1) % order.length]
    applyTheme()
    persist({ theme: state.theme })
    toast({ system: '跟随系统', light: '浅色', dark: '深色' }[state.theme])
  })

  $('#btnResetSort').addEventListener('click', () => {
    state.chain = cloneChain(DEFAULT_CHAIN)
    state.pinned = 0
    persist({ sortChain: state.chain, sortPinned: 0 })
    renderChain()
    refreshView()
  })

  $('#sortChain').addEventListener('click', (e) => {
    const remove = e.target.closest('[data-remove]')
    if (!remove) return
    const removedAt = Number(remove.dataset.remove)
    state.chain.splice(removedAt, 1)
    if (removedAt < state.pinned) state.pinned = Math.max(0, state.pinned - 1)
    if (!state.chain.length) {
      state.chain = cloneChain(DEFAULT_CHAIN)
      state.pinned = 0
    }
    persist({ sortChain: state.chain, sortPinned: state.pinned })
    renderChain()
    refreshView()
  })

  let dragIndex = -1
  $('#sortChain').addEventListener('dragstart', (e) => {
    const chip = e.target.closest('.chip')
    if (!chip) return
    dragIndex = Number(chip.dataset.index)
    e.dataTransfer.effectAllowed = 'move'
  })
  $('#sortChain').addEventListener('dragover', (e) => {
    const chip = e.target.closest('.chip')
    if (!chip) return
    e.preventDefault()
    $$('.chip', $('#sortChain')).forEach((el) => el.classList.remove('dragover'))
    chip.classList.add('dragover')
  })
  $('#sortChain').addEventListener('drop', (e) => {
    const chip = e.target.closest('.chip')
    if (!chip || dragIndex < 0) return
    e.preventDefault()
    const target = Number(chip.dataset.index)
    const [moved] = state.chain.splice(dragIndex, 1)
    state.chain.splice(target, 0, moved)
    dragIndex = -1
    state.pinned = state.chain.length
    persist({ sortChain: state.chain, sortPinned: state.pinned })
    renderChain()
    refreshView()
  })

  $$('#filterSeg button').forEach((btn) => btn.addEventListener('click', () => setFilter(btn.dataset.filter)))

  $$('.hcell[data-key]').forEach((cell) => {
    cell.addEventListener('click', (e) => {
      if (e.target.classList.contains('rs')) return
      toggleSort(cell.dataset.key)
    })
  })

  // 列宽
  $$('.rs').forEach((handle) => {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      const col = handle.dataset.col
      const cell = handle.parentElement
      const startX = e.clientX
      const startW = cell.getBoundingClientRect().width
      const move = (ev) => {
        const width = Math.max(70, Math.round(startW + (ev.clientX - startX)))
        state.colWidths[col] = width
        document.documentElement.style.setProperty('--c-' + col, width + 'px')
      }
      const up = () => {
        document.removeEventListener('pointermove', move)
        document.removeEventListener('pointerup', up)
        persist({ columnWidths: Object.assign({}, state.colWidths) })
      }
      document.addEventListener('pointermove', move)
      document.addEventListener('pointerup', up)
    })
  })

  // 左/中分界
  $('#colSplit').addEventListener('pointerdown', (e) => {
    e.preventDefault()
    const startX = e.clientX
    const startLeft = state.leftW
    const move = (ev) => {
      const max = state.pairW - 200
      state.leftW = Math.round(Math.max(320, Math.min(startLeft + (ev.clientX - startX), max)))
      document.documentElement.style.setProperty('--left-w', state.leftW + 'px')
    }
    const up = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      persist({ paneWidths: { pair: state.pairW, left: state.leftW } })
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  })

  // 右栏分界
  $('.vsplit[data-split="pair"]').addEventListener('pointerdown', (e) => {
    e.preventDefault()
    const startX = e.clientX
    const startPair = state.pairW
    const move = (ev) => {
      const max = window.innerWidth - MIN_RIGHT
      state.pairW = Math.round(Math.max(MIN_PAIR, Math.min(startPair + (ev.clientX - startX), max)))
      if (state.leftW > state.pairW - 200) state.leftW = state.pairW - 200
      applySizes()
    }
    const up = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      persist({ paneWidths: { pair: state.pairW, left: state.leftW } })
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  })

  // 行交互
  $('#pairBody').addEventListener('mousedown', (e) => {
    if (e.button !== 0) return
    const prow = e.target.closest('.prow')
    if (!prow) return
    selectRow(Number(prow.dataset.i))
  })

  $('#pairBody').addEventListener('dblclick', (e) => {
    const prow = e.target.closest('.prow')
    if (!prow) return
    const item = state.view[Number(prow.dataset.i)]
    if (!item) return
    const side = e.target.closest('.mrow') ? 'lyric' : 'song'
    const file = side === 'song' ? item.song && item.song.path : item.lyric && item.lyric.path
    if (file) api.openPath(file)
  })

  $('#pairBody').addEventListener('contextmenu', (e) => {
    const prow = e.target.closest('.prow')
    if (!prow) return
    e.preventDefault()
    const item = state.view[Number(prow.dataset.i)]
    if (!item) return
    const side = e.target.closest('.mrow') ? 'lyric' : 'song'
    showContextMenu(e.clientX, e.clientY, item, side)
  })

  document.addEventListener('mousedown', (e) => {
    if (!e.target.closest('#ctxMenu')) hideContextMenu()
  })
  document.addEventListener('scroll', hideContextMenu, true)

  $('#pairScroll').addEventListener('scroll', rememberSelectionDebounced)

  // 编辑器
  const editor = $('#editor')
  editor.addEventListener('input', () => {
    updateGutter()
    updateCaret()
    if (!state.editor.dirty) setDirty(true)
  })
  editor.addEventListener('scroll', () => {
    $('#gutter').scrollTop = editor.scrollTop
  })
  editor.addEventListener('click', updateCaret)
  editor.addEventListener('keyup', updateCaret)
  editor.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {
      e.preventDefault()
      const start = editor.selectionStart
      const end = editor.selectionEnd
      editor.value = editor.value.slice(0, start) + '\t' + editor.value.slice(end)
      editor.selectionStart = editor.selectionEnd = start + 1
      editor.dispatchEvent(new Event('input'))
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      saveEditor()
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      saveEditor({ advance: true })
    }
  })

  document.addEventListener('keydown', (e) => {
    const inEditor = document.activeElement === editor
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault()
      saveEditor()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      saveEditor({ advance: true })
      return
    }
    if (e.key === 'F5') {
      e.preventDefault()
      scan({ silent: true })
      return
    }
    if (e.key === 'F2') {
      e.preventDefault()
      const row = state.view[state.selectedIndex]
      if (row) startRename(row, row.lyric ? 'lyric' : 'song')
      return
    }
    if (inEditor) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      selectRow(Math.min(state.selectedIndex + 1, state.view.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      selectRow(Math.max(state.selectedIndex - 1, 0))
    } else if (e.key === 'PageDown') {
      e.preventDefault()
      selectRow(Math.min(state.selectedIndex + 20, state.view.length - 1))
    } else if (e.key === 'PageUp') {
      e.preventDefault()
      selectRow(Math.max(state.selectedIndex - 20, 0))
    } else if (e.key === 'Enter') {
      const row = state.view[state.selectedIndex]
      if (row && row.lyric) editor.focus()
    }
  })

  api.onScanProgress((data) => {
    if (data.requestId !== state.scanToken) return
    $('#scanHint').textContent = `正在扫描 ${fmtNum(data.done)} / ${fmtNum(data.total)}`
    if (data.done >= data.total) setTimeout(() => { $('#scanHint').textContent = '' }, 500)
  })

  api.onFsChanged(async (data) => {
    if (!state.lib || data.root !== state.lib.path) return
    const keep = state.selectedPath
    await scan({ silent: true, selectPath: keep })
    $('#statusMsg').textContent = '已同步外部变化'
  })

  api.onSaveAndQuit(async () => {
    if (state.editor.dirty) {
      const ok = await saveEditor()
      if (!ok) return
    }
    api.saveAndQuitSaved()
  })

  window.addEventListener('resize', () => {
    const max = window.innerWidth - MIN_RIGHT
    if (state.pairW > max) {
      state.pairW = Math.max(MIN_PAIR, max)
      state.leftW = Math.min(state.leftW, state.pairW - 200)
      applySizes()
    }
  })
}

document.addEventListener('DOMContentLoaded', init)

})()

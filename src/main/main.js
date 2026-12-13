'use strict'

const { app, BrowserWindow, ipcMain, dialog, shell, clipboard } = require('electron')
const path = require('node:path')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const chokidar = require('chokidar')
const store = require('./store')
const library = require('./library')
const lrc = require('./lrc')

let win = null
let watcher = null
let watchTimer = null
let editorDirty = false
let allowClose = false
let saveAndQuitPending = false

const REVEAL_LOG_LIMIT = 64 * 1024

/**
 * 记录「打开所在文件夹」的实际执行情况，便于用户反馈问题时定位。
 * 写到 userData/open.log，超过 64KB 自动清空重来。
 */
function logOpen(entry) {
  try {
    const file = path.join(app.getPath('userData'), 'open.log')
    try {
      const st = fsSync.statSync(file)
      if (st.size > REVEAL_LOG_LIMIT) fsSync.unlinkSync(file)
    } catch {
      /* 文件不存在，正常继续 */
    }
    const line = `${new Date().toISOString()} ${JSON.stringify(entry)}\n`
    fsSync.appendFileSync(file, line)
  } catch {
    /* 日志失败不能影响主流程 */
  }
}

/**
 * 从旧版（MusicManager）沿用配置：新配置不存在时，把旧目录里的 config.json 复制过来，
 * 避免改名后用户需要重新选音乐库。
 */
function migrateLegacyConfig() {
  try {
    const target = path.join(app.getPath('userData'), 'config.json')
    if (fsSync.existsSync(target)) return
    const appData = app.getPath('appData')
    for (const dir of ['MusicManager', 'musicmanager']) {
      const legacy = path.join(appData, dir, 'config.json')
      if (fsSync.existsSync(legacy)) {
        fsSync.mkdirSync(path.dirname(target), { recursive: true })
        fsSync.copyFileSync(legacy, target)
        console.log('[migrate] 已沿用旧配置：', legacy)
        return
      }
    }
  } catch (err) {
    console.error('[migrate] 旧配置迁移失败', err && err.message)
  }
}

function createWindow() {
  const saved = store.all().windowBounds
  const bounds = saved && saved.width ? saved : { width: 1440, height: 900 }

  win = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 1200,
    minHeight: 720,
    title: 'MusicLrcManager',
    backgroundColor: '#f7f8fa',
    autoHideMenuBar: true,
    icon: path.join(__dirname, '../../assets/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  })

  win.loadFile(path.join(__dirname, '../renderer/index.html'))

  win.webContents.on('console-message', (_event, level, message, line, source) => {
    if (process.env.MM_DEBUG || level >= 2) console.log(`[renderer:${level}] ${message} (${source}:${line})`)
  })
  win.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error('preload error', preloadPath, error)
  })

  if (process.env.MM_SHOT || process.env.MM_EVAL) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        if (process.env.MM_EVAL) {
          try {
            const code = await fs.readFile(process.env.MM_EVAL, 'utf8')
            const out = await win.webContents.executeJavaScript(code, true)
            console.log('EVAL_RESULT ' + JSON.stringify(out))
          } catch (err) {
            console.error('EVAL_ERROR', err && err.message)
          }
          await new Promise((resolve) => setTimeout(resolve, 700))
        }
        if (process.env.MM_SHOT) {
          try {
            const image = await win.webContents.capturePage()
            await fs.writeFile(process.env.MM_SHOT, image.toPNG())
          } catch (err) {
            console.error('截图失败', err)
          }
        }
        app.exit(0)
      }, Number(process.env.MM_SHOT_DELAY || 3500))
    })
  }

  win.on('resize', persistBounds)
  win.on('move', persistBounds)

  win.on('close', (event) => {
    if (allowClose) return
    if (!editorDirty) return
    event.preventDefault()
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      title: '有未保存的歌词',
      message: '编辑器里还有未保存的内容。',
      detail: '保存后会按原编码写回该 .lrc 文件。',
      buttons: ['取消', '不保存退出', '保存并退出'],
      defaultId: 2,
      cancelId: 0,
      noLink: true
    })
    if (choice === 0) return
    if (choice === 1) {
      allowClose = true
      win.close()
      return
    }
    saveAndQuitPending = true
    win.webContents.send('editor:save-and-quit')
  })

  win.on('closed', () => {
    win = null
  })
}

let boundsTimer = null
function persistBounds() {
  if (!win) return
  if (boundsTimer) clearTimeout(boundsTimer)
  boundsTimer = setTimeout(() => {
    boundsTimer = null
    if (!win || win.isDestroyed() || win.isMinimized() || win.isMaximized()) return
    store.patch({ windowBounds: win.getBounds() })
  }, 300)
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
}

function startWatch(root) {
  stopWatch()
  if (!root) return
  watcher = chokidar.watch(root, {
    ignoreInitial: true,
    persistent: true,
    followSymlinks: false,
    ignored: (p) => {
      const base = path.basename(p)
      return base.startsWith('.') || base.startsWith('~$') || /\.(bak|tmp)$/i.test(base)
    }
  })
  const onChange = () => {
    if (watchTimer) clearTimeout(watchTimer)
    watchTimer = setTimeout(() => {
      watchTimer = null
      send('library:fs-changed', { root })
    }, 400)
  }
  watcher.on('add', onChange).on('unlink', onChange).on('change', onChange).on('addDir', onChange).on('unlinkDir', onChange)
  watcher.on('error', (err) => console.error('watch error', err))
}

function stopWatch() {
  if (watchTimer) {
    clearTimeout(watchTimer)
    watchTimer = null
  }
  if (watcher) {
    watcher.close().catch(() => {})
    watcher = null
  }
}

const INVALID_NAME = /[<>:"/\\|?*\u0000-\u001f]/

function validateBaseName(name) {
  const trimmed = String(name || '')
  if (!trimmed.trim()) return '文件名不能为空'
  if (INVALID_NAME.test(trimmed)) return '文件名包含非法字符：< > : " / \\ | ? *'
  if (/[. ]$/.test(trimmed)) return '文件名不能以空格或点结尾'
  if (trimmed.length > 180) return '文件名过长'
  return null
}

function registerIpc() {
  ipcMain.handle('config:get', () => store.all())
  ipcMain.handle('config:set', (_e, patch) => store.patch(patch || {}))

  ipcMain.handle('dialog:pickFolder', async () => {
    const result = await dialog.showOpenDialog(win, {
      title: '选择音乐文件夹',
      properties: ['openDirectory', 'dontAddToRecent']
    })
    if (result.canceled || !result.filePaths.length) return null
    return result.filePaths[0]
  })

  ipcMain.handle('library:scan', async (event, { root, requestId }) => {
    if (!root) return { error: '缺少目录' }
    try {
      const data = await library.scan(root, (progress) => {
        send('scan:progress', Object.assign({ requestId, root }, progress))
      })
      return Object.assign({ requestId }, data)
    } catch (err) {
      return { requestId, error: err.message }
    }
  })

  ipcMain.handle('library:watch', (_e, { root }) => {
    startWatch(root)
    return true
  })

  ipcMain.handle('library:unwatch', () => {
    stopWatch()
    return true
  })

  ipcMain.handle('lyric:read', async (_e, { path: file }) => {
    try {
      return await lrc.read(file)
    } catch (err) {
      return { ok: false, error: err.message, encoding: 'unknown', encodingLabel: '读取失败', eol: 'crlf', eolLabel: 'CRLF', content: '' }
    }
  })

  ipcMain.handle('lyric:save', async (_e, payload) => {
    try {
      const result = await lrc.save(payload.path, payload.content, payload.encoding, payload.eol)
      editorDirty = false
      return { ok: true, ...result }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('file:rename', async (_e, { path: file, newBase }) => {
    const invalid = validateBaseName(newBase)
    if (invalid) return { ok: false, error: invalid }
    const dir = path.dirname(file)
    const ext = path.extname(file)
    const target = path.join(dir, newBase + ext)
    if (target === file) return { ok: true, path: file, unchanged: true }
    try {
      await fs.access(target)
      return { ok: false, error: '目标文件名已存在' }
    } catch {
      // 不存在才能继续
    }
    try {
      await fs.rename(file, target)
      return { ok: true, path: target, oldPath: file }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('file:trash', async (_e, { path: file }) => {
    try {
      await shell.trashItem(file)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('file:openFolder', async (_e, { path: file }) => {
    try {
      const dir = path.dirname(file)
      if (!fsSync.existsSync(dir)) {
        return { ok: false, error: '所在文件夹不存在，可能已被移动或删除' }
      }
      const err = await shell.openPath(dir)
      logOpen({ stage: 'openFolder', ok: !err, dir, error: err || undefined })
      return err ? { ok: false, error: err } : { ok: true }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('file:open', async (_e, { path: file }) => {
    const err = await shell.openPath(file)
    return err ? { ok: false, error: err } : { ok: true }
  })

  ipcMain.handle('clipboard:write', (_e, { text }) => {
    clipboard.writeText(String(text ?? ''))
    return true
  })

  ipcMain.handle('dialog:confirm', async (_e, { message, detail, confirmLabel }) => {
    const result = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'MusicLrcManager',
      message,
      detail,
      buttons: ['取消', confirmLabel || '确定'],
      defaultId: 0,
      cancelId: 0,
      noLink: true
    })
    return result.response === 1
  })

  ipcMain.on('editor:dirty', (_e, dirty) => {
    editorDirty = Boolean(dirty)
  })

  ipcMain.on('app:force-quit', () => {
    allowClose = true
    app.quit()
  })

  ipcMain.on('app:save-and-quit-saved', () => {
    if (saveAndQuitPending) {
      saveAndQuitPending = false
      allowClose = true
      app.quit()
    }
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(() => {
    migrateLegacyConfig()
    registerIpc()
    createWindow()
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    stopWatch()
    store.flushNow()
    if (process.platform !== 'darwin') app.quit()
  })

  app.on('before-quit', () => {
    stopWatch()
    store.flushNow()
  })
}

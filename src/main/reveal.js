'use strict'

const path = require('node:path')
const { spawn } = require('node:child_process')

/**
 * 生成 Windows 下 explorer 的 /select 命令。
 * 用 win32 规则规范化：正斜杠转反斜杠、去掉 `.` 之类的冗余段。
 */
function windowsSelect(target) {
  const full = path.win32.normalize(String(target || '').replace(/\//g, '\\'))
  return { command: 'explorer.exe', args: [`/select,"${full}"`], target: full }
}

/**
 * 在系统文件管理器中定位文件。
 *
 * Windows 上 shell.showItemInFolder 走 SHOpenFolderAndSelectItems，在路径含点段、
 * 目录已在资源管理器中打开、Explorer 正忙时会静默失败（点了没反应），
 * 因此改为直接调 explorer.exe /select —— 它自己会复用已有窗口并选中文件。
 */
function revealItem(target, options = {}) {
  const platform = options.platform || process.platform
  const shell = options.shell
  const spawnImpl = options.spawnImpl || spawn

  if (platform !== 'win32') {
    if (shell) shell.showItemInFolder(String(target || ''))
    return { mode: 'shell' }
  }

  const { command, args, target: full } = windowsSelect(target)

  const fallback = () => {
    try {
      if (shell) shell.showItemInFolder(full)
    } catch {
      /* 两条路都失败时，由上层提示用户 */
    }
  }

  try {
    const child = spawnImpl(command, args, {
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: true
    })
    if (child && typeof child.on === 'function') child.on('error', fallback)
    if (child && typeof child.unref === 'function') child.unref()
    return { mode: 'explorer', command, args, target: full }
  } catch {
    fallback()
    return { mode: 'shell-fallback', target: full }
  }
}

module.exports = { revealItem, windowsSelect }

'use strict'
// 用纯 JS 写入 exe 图标与版本信息，不需要 wine
const fs = require('node:fs')
const path = require('node:path')
const ResEdit = require('resedit')

const pkg = require('../package.json')
const exePath = process.argv[2] || path.join(__dirname, '../dist/MusicLrcManager-win32-x64/MusicLrcManager.exe')
const icoPath = path.join(__dirname, '../assets/icon.ico')

const backup = exePath + '.bak'
if (!fs.existsSync(backup)) fs.copyFileSync(exePath, backup)

const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath))
const res = ResEdit.NtExecutableResource.from(exe)

const iconFile = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath))
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
  res.entries,
  1,
  1033,
  iconFile.icons.map((i) => i.data)
)

const vis = ResEdit.Resource.VersionInfo.fromEntries(res.entries)
if (vis.length) {
  const vi = vis[0]
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      ProductName: 'MusicLrcManager',
      FileDescription: 'MusicLrcManager - 音乐与歌词配对整理',
      CompanyName: 'MusicLrcManager',
      LegalCopyright: 'MIT License',
      OriginalFilename: 'MusicLrcManager.exe',
      InternalName: 'MusicLrcManager'
    }
  )
  const parts = String(pkg.version).split('.').map((n) => Number(n) || 0)
  vi.setFileVersion(parts[0] || 0, parts[1] || 0, parts[2] || 0, 0)
  vi.setProductVersion(parts[0] || 0, parts[1] || 0, parts[2] || 0, 0)
  vi.outputToResourceEntries(res.entries)
}

res.outputResource(exe)
const out = Buffer.from(exe.generate())
fs.writeFileSync(exePath, out)
console.log('图标与版本信息已写入：', (out.length / 1024 / 1024).toFixed(1), 'MB')

// 重新解析校验完整性
const check = ResEdit.NtExecutableResource.from(ResEdit.NtExecutable.from(fs.readFileSync(exePath)))
console.log('校验通过，资源条目', check.entries.length, '项')

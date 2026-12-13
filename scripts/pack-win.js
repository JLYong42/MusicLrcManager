'use strict'

/**
 * 组装 Windows 免安装版（绿色版）
 * 产物：dist/MusicLrcManager-win32-x64/ 与 dist/MusicLrcManager-win32-x64.zip
 *
 * 说明：在 Linux 上交叉打包，使用官方 Windows 版 Electron 内核，
 * 不依赖 wine；代价是无法写入 exe 图标与版本信息（窗口图标不受影响）。
 */

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const https = require('node:https')

const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')
const CACHE = path.join(ROOT, '.cache')
const STAGE = path.join(DIST, 'stage')
const OUT_DIR = path.join(DIST, 'MusicLrcManager-win32-x64')
const OUT_ZIP = path.join(DIST, 'MusicLrcManager-win32-x64.zip')

const electronVersion = require('electron/package.json').version
const electronZip = path.join(CACHE, `electron-v${electronVersion}-win32-x64.zip`)
const mirror = process.env.ELECTRON_MIRROR || 'https://npmmirror.com/mirrors/electron/'
const url = `${mirror.replace(/\/?$/, '/')}${electronVersion}/electron-v${electronVersion}-win32-x64.zip`

function download(urlStr, target, depth = 0) {
  return new Promise((resolve, reject) => {
    const file = fs.createWriteStream(target)
    https
      .get(urlStr, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          file.close()
          fs.rmSync(target, { force: true })
          return download(new URL(res.headers.location, urlStr).toString(), target, depth + 1).then(resolve, reject)
        }
        if (res.statusCode !== 200) {
          file.close()
          fs.rmSync(target, { force: true })
          return reject(new Error(`下载失败 HTTP ${res.statusCode}`))
        }
        res.pipe(file)
        file.on('finish', () => file.close(resolve))
      })
      .on('error', (err) => {
        file.close()
        fs.rmSync(target, { force: true })
        reject(err)
      })
  })
}

async function ensureElectron() {
  await fsp.mkdir(CACHE, { recursive: true })
  if (fs.existsSync(electronZip)) {
    console.log('使用缓存内核：', electronZip)
    return
  }
  console.log('下载 Windows Electron 内核：', url)
  await download(url, electronZip)
  console.log('下载完成')
}

async function prepareStage() {
  await fsp.rm(STAGE, { recursive: true, force: true })
  await fsp.mkdir(STAGE, { recursive: true })

  const pkg = JSON.parse(await fsp.readFile(path.join(ROOT, 'package.json'), 'utf8'))
  const stagePkg = {
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    description: pkg.description,
    main: pkg.main,
    author: pkg.author,
    license: pkg.license,
    dependencies: pkg.dependencies
  }
  await fsp.writeFile(path.join(STAGE, 'package.json'), JSON.stringify(stagePkg, null, 2), 'utf8')
  await fsp.cp(path.join(ROOT, 'src'), path.join(STAGE, 'src'), { recursive: true })
  await fsp.cp(path.join(ROOT, 'assets'), path.join(STAGE, 'assets'), { recursive: true })

  console.log('安装生产依赖…')
  execFileSync('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: STAGE,
    stdio: 'inherit',
    env: Object.assign({}, process.env, { npm_config_registry: 'https://registry.npmjs.org/' })
  })
}

async function assemble() {
  await fsp.rm(OUT_DIR, { recursive: true, force: true })
  console.log('解压 Electron 内核…')
  execFileSync('unzip', ['-q', '-o', electronZip, '-d', OUT_DIR], { stdio: 'inherit' })

  const resources = path.join(OUT_DIR, 'resources')
  await fsp.rm(path.join(resources, 'default_app.asar'), { force: true })
  await fsp.rm(path.join(STAGE, 'package-lock.json'), { force: true })
  await fsp.cp(STAGE, path.join(resources, 'app'), { recursive: true })

  const exe = path.join(OUT_DIR, 'electron.exe')
  if (fs.existsSync(exe)) await fsp.rename(exe, path.join(OUT_DIR, 'MusicLrcManager.exe'))

  console.log('写入图标与版本信息…')
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/set-icon.js'), path.join(OUT_DIR, 'MusicLrcManager.exe')], { stdio: 'inherit' })
  await fsp.rm(path.join(OUT_DIR, 'MusicLrcManager.exe.bak'), { force: true })

  const readme = [
    `MusicLrcManager ${require('../package.json').version}`,
    '',
    '双击 MusicLrcManager.exe 启动。',
    '首次启动会让你选择音乐文件夹，之后会自动记住上次使用的库。',
    '',
    '说明：',
    '- 免安装，不写注册表；整个文件夹可以拷走。',
    '- 未做代码签名，Windows 可能提示“未知发布者”，点“更多信息 → 仍要运行”即可。',
    '- 删除文件夹即完全卸载（配置保存在 %APPDATA%\\MusicLrcManager）。'
  ].join('\r\n')
  await fsp.writeFile(path.join(OUT_DIR, '使用说明.txt'), readme, 'utf8')

  console.log('压缩…')
  await fsp.rm(OUT_ZIP, { force: true })
  execFileSync('zip', ['-q', '-r', OUT_ZIP, 'MusicLrcManager-win32-x64'], { cwd: DIST, stdio: 'inherit' })
}

;(async () => {
  await ensureElectron()
  await prepareStage()
  await assemble()
  const stat = fs.statSync(OUT_ZIP)
  console.log(`\n完成：${OUT_ZIP}`)
  console.log(`大小：${(stat.size / 1024 / 1024).toFixed(1)} MB`)
})().catch((err) => {
  console.error('打包失败：', err)
  process.exit(1)
})

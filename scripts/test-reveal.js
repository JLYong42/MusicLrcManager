'use strict'
const assert = require('node:assert')
const { revealItem, windowsSelect } = require('../src/main/reveal')

// 1. 含中文、空格、正斜杠的路径
let r = windowsSelect('D:/Music/周杰伦/叶惠美/01 - 以父之名.lrc')
assert.strictEqual(r.command, 'explorer.exe')
assert.strictEqual(r.args.length, 1, '必须是单个参数，explorer 才认')
assert.strictEqual(r.args[0], '/select,"D:\\Music\\周杰伦\\叶惠美\\01 - 以父之名.lrc"')

// 2. 含 `.` 段与重复分隔符（shell.showItemInFolder 的已知失效场景）
r = windowsSelect('C:\\Music\\.\\专辑\\\\02 - 晴天.lrc')
assert.strictEqual(r.args[0], '/select,"C:\\Music\\专辑\\02 - 晴天.lrc"')

// 3. Windows 分支走 explorer，参数原样传递
let called = null
revealItem('D:/a/b.lrc', {
  platform: 'win32',
  shell: {
    showItemInFolder() {
      throw new Error('不应回退到 shell')
    }
  },
  spawnImpl(command, args, opts) {
    called = { command, args, opts }
    return { on() {}, unref() {} }
  }
})
assert.strictEqual(called.command, 'explorer.exe')
assert.deepStrictEqual(called.args, ['/select,"D:\\a\\b.lrc"'])
assert.strictEqual(called.opts.windowsVerbatimArguments, true)
assert.strictEqual(called.opts.detached, true)
assert.strictEqual(called.opts.stdio, 'ignore')

// 4. spawn 失败时退回 shell
let shellCalled = null
revealItem('D:/a/b.lrc', {
  platform: 'win32',
  shell: {
    showItemInFolder(p) {
      shellCalled = p
    }
  },
  spawnImpl() {
    throw new Error('ENOENT')
  }
})
assert.strictEqual(shellCalled, 'D:\\a\\b.lrc')

// 5. 非 Windows 仍走 shell
let posix = null
revealItem('/home/u/a.lrc', {
  platform: 'darwin',
  shell: {
    showItemInFolder(p) {
      posix = p
    }
  }
})
assert.strictEqual(posix, '/home/u/a.lrc')

console.log('✓ 定位：/select 参数格式、点段规范化、explorer 与回退分支')

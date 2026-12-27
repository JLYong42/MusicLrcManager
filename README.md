# MusicLrcManager

一个只做一件事的本地工具：把一个文件夹里的音频与 `.lrc` 按文件名对齐，让你一眼看出谁缺词、谁缺歌，并就地编辑、保存歌词。

不是播放器，不是媒体库管理器，不是标签编辑器。

![界面](docs/screenshots/light.png)

## 获取可执行文件（Windows 免安装）

仓库只含源码：109 MB 的打包产物超过 GitHub 单文件 100 MB 上限，不随仓库分发。自行生成：

```bash
npm install
npm run pack:win
```

然后解压 `dist/MusicLrcManager-win32-x64.zip`，双击 `MusicLrcManager.exe`。首次启动选择音乐文件夹，之后自动回到上次的库。

从旧版 `MusicManager` 升级时，首次启动会自动沿用原有配置（音乐库、列宽、排序等），无需重新选择目录；旧版配置目录不会被删除。

未做代码签名，Windows 可能提示“未知发布者”，点「更多信息 → 仍要运行」。

## 开发

```bash
npm install
npm start
```

要求 Node 18+。Electron 二进制若未自动下载：

```bash
ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js
```

## 打包 Windows 绿色版

```bash
npm run pack:win
```

产物：

- `dist/MusicLrcManager-win32-x64/` 解压即用的目录
- `dist/MusicLrcManager-win32-x64.zip` 分发用压缩包

打包脚本会下载官方 Windows 版 Electron 内核，用纯 JS（resedit）写入 exe 图标与版本信息，不需要 wine。如需安装包（`Setup.exe`），需要额外引入 NSIS 与 wine，本项目未包含。

## 自测

```bash
node scripts/test-core.js
```

覆盖：GBK/UTF-8 编码判定与往返写回、CRLF 保留、FLAC 标签读取、配对计数、大小写敏感匹配、自然排序。夹具位于 `test/fixtures/`，随仓库分发。

界面回归用 xvfb 截图：

```bash
MM_SHOT=/tmp/shot.png MM_SHOT_DELAY=4000 xvfb-run -a npx electron . --no-sandbox
```

## 目录结构

```
src/main/main.js      Electron 主进程、IPC、窗口与关闭确认
src/main/library.js   扫描、元信息解析（带缓存）、忽略规则
src/main/lrc.js       编码判定、读、写回
src/main/store.js     JSON 配置持久化
src/preload/preload.js contextBridge 暴露的 API
src/renderer/         index.html / styles.css / app.js（无框架）
scripts/pack-win.js   交叉打包
scripts/test-core.js  核心逻辑自测
scripts/eval-*.js     xvfb 下的界面回归脚本（配 MM_EVAL 使用）
```

## 关键规则

| 项目 | 规则 |
|---|---|
| 匹配 | 同目录 + 文件名逐字符相同（**区分大小写**），仅扩展名大小写不敏感 |
| 元信息 | 只读内嵌标签，取不到留空，不回退文件名解析 |
| 排序 | 点列头逐级叠加；已指定的键在前，其余按默认链；空值恒沉底 |
| 过滤 | 全部 / 未匹配 / 缺歌词 / 缺歌曲 |
| 保存 | `Ctrl+S`，按原编码与原换行写回；无备份、无冲突检测 |
| 编码 | 自动判定 UTF-8 / UTF-8 BOM / GBK；判定失败则只读 |
| 边界 | 无播放器、无批量操作、不允许新建 `.lrc` |

完整规格见同目录的 `REQUIREMENTS.md`。

## 配置位置

- Windows：`%APPDATA%\MusicLrcManager\config.json`
- 删除配置即恢复首次启动状态

## 交接

接手开发请看 [HANDOFF.md](HANDOFF.md)：工程地图、已定稿的设计决策、踩过的坑、测试与打包说明。

## 已知限制

- 未签名：SmartScreen 会提示
- 交叉打包：exe 的内嵌图标与版本信息已写入，但未经过 Windows 侧运行验证（功能冒烟测试在 Linux 上以同一份生产依赖完成）
- 5000 首以内不做虚拟滚动（普通表格渲染，更大量级会变慢）

## 「打开所在文件夹」打不开时

右键菜单用的是 `shell.openPath(目录)`，走 Windows ShellExecute，正常情况下不需要额外程序。失败时看日志：

```
%APPDATA%\MusicLrcManager\open.log
```

每条记录包含目录、是否成功与错误描述。若日志显示 `ok:false` 且 `error` 为 "A required tool could not be found"，说明系统的默认文件管理器关联被改坏了（例如某个第三方文件管理器卸载后没还回去），在「设置 → 应用 → 默认应用」里把「文件资源管理器」恢复即可。

> 早期版本提供过「在资源管理器中显示」（`explorer.exe /select`），在当前环境下会被系统拦掉，已移除，只保留打开文件夹。

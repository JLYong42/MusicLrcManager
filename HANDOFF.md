# MusicLrcManager 交接说明

> 给接手的开发者或 AI 助手。读完这一份即可在此基础上继续开发，不需要回溯原始对话。

当前版本：**1.0.3**（仓库 `JLYong42/MusicLrcManager`，`main` 分支）

---

## 1. 这是什么

Windows 桌面应用（Electron），用于整理一个音乐目录里的音频与 `.lrc` 歌词：

- 扫描本地目录（可多个库），按「同目录 + 文件名逐字符相同（区分大小写）」配对音频与歌词
- 三栏界面：左「音乐」（文件名 + 名称/专辑/艺术家/专辑艺术家）、中「歌词」（仅文件名）、右「歌词编辑器」（纯文本 + 行号）
- 配对的两条在同一行展示，未配对的一侧用斜纹空位占位并打标签（缺歌词 / 缺歌曲）
- 编辑器保存时按**原编码**（UTF-8 / UTF-8 BOM / GBK）与**原换行符**写回原文件
- 支持四档过滤、多级排序（点击列头逐级叠加，链可删可拖）、右键重命名/打开所在文件夹/回收站删除

详细的字段定义、交互规则、验收清单在 `REQUIREMENTS.md`。

---

## 2. 快速开始

```bash
git clone https://github.com/JLYong42/MusicLrcManager.git
cd MusicLrcManager
npm install
npm start                 # 启动应用
node scripts/test-core.js # 核心逻辑自测（不需要 Electron）
```

环境：Node 18+（开发时用的是 22），Windows 10/11。Linux 下需 xvfb 才能看清窗口（见第 6 节）。

---

## 3. 工程地图

| 文件 | 职责 | 接手时注意 |
|---|---|---|
| `src/main/main.js` | 主进程入口：创建窗口、所有 IPC handler、监听目录变化、关闭保护 | IPC 通道都在这；`migrateLegacyConfig` 负责从旧目录名迁移配置 |
| `src/main/library.js` | 扫描目录、读音频标签（music-metadata）、配对、自然排序 | 配对规则、扩展名白名单在这 |
| `src/main/lrc.js` | 歌词读写：编码探测、换行探测、按原编码写回 | 编码判定顺序：BOM → 严格 UTF-8 → GB18030 |
| `src/main/store.js` | 配置读写（`%APPDATA%\MusicLrcManager\config.json`） | 窗口位置、列宽、排序链、上次选中都在这里 |
| `src/preload/preload.js` | `contextBridge` 暴露 `window.api` | 全部是 `invoke`，无 nodeIntegration |
| `src/renderer/index.html` | 结构：顶栏 / 三栏 / 状态栏 | **没有 CSP meta**（曾加过，阻断了内联脚本，已移除） |
| `src/renderer/app.js` | 全部界面逻辑：渲染、排序、过滤、编辑器、右键菜单 | 约 1000 行，按函数分组；`render()` 是核心 |
| `src/renderer/styles.css` | 主题变量、三栏布局、行样式 | 左中两栏用同一套 grid 列宽变量，改其一必须同时改 |
| `scripts/pack-win.js` | 交叉打包 Windows 绿色版（下载内核 → 组装 → 写图标 → zip） | 需要网络下 Electron 内核；产物在 `dist/` |
| `scripts/set-icon.js` | 用 resedit 往 exe 写图标与版本资源（纯 JS，不需要 wine） | 版本号读 `package.json` |
| `scripts/test-core.js` | 核心自测：编码往返、扫描配对计数、排序、匹配 | 依赖 `test/fixtures/`（已入库） |
| `scripts/eval-*.js` | xvfb 下的界面回归脚本，通过 `MM_EVAL` 环境变量注入 | 仅 Linux 沙箱用，Windows 上可忽略 |

---

## 4. 已定稿的设计决策（访谈结论，不要擅自改）

这些是用户逐条确认过的，改动前先问：

| 议题 | 结论 |
|---|---|
| 匹配范围 | **同一目录**，不做跨目录、不做模糊匹配 |
| 匹配精度 | 去扩展名的文件名**逐字符完全一致**，区分大小写；仅扩展名大小写不敏感。`Song.flac` 与 `song.lrc` **不匹配** |
| 元信息 | 只读内嵌标签（FLAC Vorbis / ID3v2），取不到**留空**，不做文件名解析 |
| 中栏 | **只有文件名一列**（历史版本有大小/时间/编码/行数五列，已按用户要求精简）；编码与换行在右栏标题栏显示 |
| 排序 | 点列头**逐级叠加**，顶部显示排序链；默认链 `文件名 → 名称 → 专辑 → 艺术家 → 专辑艺术家`；空值沉底；数字自然序、中文拼音；记住上次排序 |
| 排序实现 | `state.chain` + `state.pinned`：pinned 之前是用户显式指定的优先键，之后是默认补全键；拖拽后 `pinned = chain.length` |
| 保存 | `Ctrl+S` 才写盘；**无 .bak、无版本历史、不做外部修改冲突检测**；切行不提示（只在关闭窗口时提示） |
| 编码 | 打开时自动判定 UTF-8 / UTF-8 BOM / GBK，保存用**同一编码**写回；判定不了只读 |
| 过滤 | 四档：全部 / 未匹配 / 缺歌词 / 缺歌曲 |
| 定位文件 | 只用「打开所在文件夹」（`shell.openPath(dir)`）。**不要恢复** `explorer.exe /select` 或 `showItemInFolder` 菜单项，原因见第 5 节 |
| 新建歌词 | 不支持 |

**明确不做**（用户拒绝过，别加）：内置播放器、批量重命名/删除、撤销栈、新建 `.lrc`、跨目录匹配、模糊匹配、按歌词修改时间排序。

---

## 5. 踩过的坑（重踩会浪费很多时间）

1. **CSP meta 阻断脚本**：`index.html` 里曾写 `Content-Security-Policy`，导致 `file://` 下的内联脚本不执行、界面空白。现在没有 CSP。
2. **左中两栏错行**：早期左栏和中栏各自 `overflow:auto` 滚动，行高/滚动条不同步就错位。现在改成**同一个滚动容器**，一行是一个 `.prow`，内部再分 `.lrow` 和 `.mrow`，从结构上不可能错行。改布局时保持这一点。
3. **中栏长文件名换行**：flex 子项默认 `min-width:auto` 会撑开并折行。`.mrow .nm` 必须写 `min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap`（已在 CSS 里）。
4. **行号不对齐**：`.gutter` 与 textarea 必须用同字体同 `line-height`，且 gutter 要 `white-space:pre`。
5. **`explorer.exe /select` 在本用户环境静默失败**：1.0.0 用 `shell.showItemInFolder`（偶发成功），1.0.1 改 `spawn explorer.exe /select`（完全不响应），1.0.2 去掉 `detached` 仍失败。而同一目录用 `shell.openPath(dir)` 打开稳定成功。结论：这台机器上 CreateProcess 启动 explorer 的请求转发被拦（系统或安全软件层面），与路径/权限无关。**1.0.3 已删除全部 reveal 代码与菜单项**，只保留 `openFolder`。如要重新实现「选中文件」，需换思路并先在目标机器上用 `explorer.exe /select,"路径"` 脱开应用验证。
6. **UTF-8 BOM 写回**：原文件有 BOM 才写 BOM；GBK 文件写回时不能加 BOM（`iconv-lite` 的 `encode` 默认不加，注意不要用会加 BOM 的选项）。
7. **改配置目录名导致旧配置丢失**：改名 MusicManager → MusicLrcManager 后，加了 `migrateLegacyConfig()` 一次性复制旧 `%APPDATA%\MusicManager\config.json`。不要删这段，否则老用户的库列表会丢。
8. **GitHub 推送**：连接器（GitHub App）对这个仓库只有读权限，`git push` 和 API 写都 403。可用方式：设备码授权（OAuth，scope=repo，用 GitHub CLI 的 client_id `178c6fc778ccc68e1d6a`），推完清理。匿名 API 容易 429，核对远程请用 `git ls-remote` / `git fetch`。

---

## 6. 测试与界面回归

```bash
node scripts/test-core.js
```

覆盖：GBK/CRLF 往返写回、无 BOM、UTF-8 判定、FLAC 标签读取、扫描计数（6 首 / 8 词 / 匹配 5 / 缺词 1 / 缺曲 3）、自然排序、大小写敏感匹配。夹具在 `test/fixtures/`（含 GBK 编码歌词、重复扩展名 `.LRC`、超长文件名样本）。

界面回归脚本在 `scripts/eval-*.js`，通过环境变量 `MM_EVAL` 让主进程在页面加载后执行一段脚本并把结果打到 `EVAL_RESULT`，同时在 xvfb 下截图（`MM_SHOT` + `MM_SHOT_DELAY`）。示例：

```bash
xvfb-run -a -s "-screen 0 1600x1000x24" \
  env MM_EVAL=scripts/eval-save.js MM_SHOT=/tmp/shot.png MM_SHOT_DELAY=3000 \
  npx electron . --no-sandbox --disable-gpu
```

在 Windows 上可以不用 xvfb，直接起应用手动测；或把这些脚本改成 Playwright 驱动 Electron。

---

## 7. 打包

```bash
npm run pack:win
```

产物：`dist/MusicLrcManager-win32-x64.zip`（约 109MB，绿色版，解压双击 exe）。

流程：`npm install --omit=dev` 到临时目录 → 下载 Windows 版 Electron 32 zip（镜像 `npmmirror.com`）→ 解压 → 把 stage 放进 `resources/app` → `electron.exe` 改名 `MusicLrcManager.exe` → `set-icon.js` 写图标与版本 → zip。

注意：
- `dist/` 和 `.cache/` 都在 `.gitignore`，不要提交（zip 超 GitHub 单文件 100MB 限制）
- 打包版用 `resources/app/package.json` 决定入口，需保留 `productName`
- 没有做代码签名，首次运行 SmartScreen 会提示「未知发布者」

---

## 8. 可以继续做的事（优先级建议）

1. **Windows 实机验证**（沙箱是 Linux，以下几项从未在真机跑过）：
   - `shell.trashItem` 回收站删除
   - chokidar 监听外部改名/删除后的列表刷新（`F5` 可兜底）
   - 关闭窗口的未保存提示（`beforeunload` 路径）
   - 打包版双击启动、图标、版本信息
2. 超过 1 万首时的虚拟滚动（目前普通渲染，5 千首以内可接受）
3. 可选：把 `eval-*.js` 改写为跨平台端到端测试
4. 可选：自动更新（当前无）

---

## 9. 协作与约定

- 提交信息用 Conventional Commits 风格（`feat:` / `fix:` / `docs:`），中文描述
- 版本号在 `package.json` + `package-lock.json` 同步；`set-icon.js` 自动读取
- 每次改完：`node scripts/test-core.js` → 打包冒烟 → 更新 `README.md` 对应章节
- 文档分工：`REQUIREMENTS.md` 写「应该是什么」（需求），`README.md` 写「怎么用/怎么跑」，本文件写「怎么接手」

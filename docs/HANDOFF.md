# DropShelf 项目开发交接文档 (Handoff Guide)

> **更新时间**：2026-12-29  
> **当前最新版本**：`v0.3.1`  
> **远端仓库**：https://github.com/helloworld856/drop-shelf

---

## 1. 产品定位与三条核心设计铁律

**DropShelf** 是一款跨平台（Windows & macOS）的**桌面边缘磁吸文件暂存架**（对标 macOS 上的 Dropover / Yoink），核心解决“跨多窗口收集零散文件/截图 → 批量原生拖出或原地一键归档/轻加工直接发走”的高频痛点。

后续迭代请严格遵守以下三条项目铁律（详见 `CONTRIBUTING.md`）：
1. **Apple HIG 克制磨砂美学**：保持浅色奶白磨砂（`apple-glass-light`）与深空灰毛玻璃（`apple-glass-dark`）双主题、同心圆角、单一语义蓝强调色（`#007AFF` / `#0A84FF`）与灵动岛式胶囊提示。严禁在主界面堆砌繁杂按钮或高饱和霓虹配色，低频开关统一收纳进底部 `...` 弹出菜单或右键上下文菜单。
2. **100% 本地优先（Local-First）**：零联网、零遥测；任何“移出暂存架 / 清空 / 自动移出”操作**只移除 UI 引用，绝不删除用户磁盘上的原始文件**（仅 `%TEMP%/DropShelf` 下离架超过 24 小时的临时生成产物会被后台自动清理）。
3. **零重型第三方原生依赖 & 低内存防卡顿**：尽量复用 Electron / Chromium / Node 原生能力，避免引入 `sharp` 等体积庞大且跨平台编译易碎的 C++ 原生模块，守护安装包轻巧与 `~124 MB` 级的低后台私有内存占用。

---

## 2. ⚠️ 本机开发、编译与发版环境注意事项（必读避坑）

1. **工作区路径含末尾单引号 `'`**：
   - 当前路径为 `D:\workplace\drop-shelf'`。在 PowerShell 或脚本传参时务必使用双引号包裹路径，或通过环境变量 / `stdin` 传参，防止单引号截断报错。
2. **Node.js 运行时调用方式（系统全局 `PATH` 未装独立 `node`/`npm`）**：
   - 直接复用项目 `node_modules\electron\dist\electron.exe` 内置的 **Node `v20.18.3`** 运行时即可完成全部类型检查、构建与测试！
   - **执行 TypeScript 类型检查与 Vite 生产编译**（注意 `electron.exe` 为 GUI 子系统程序，PowerShell 中需通过 `2>&1 | Out-String` 管道捕获输出）：
     ```powershell
     $env:ELECTRON_RUN_AS_NODE = "1"
     (& ".\node_modules\electron\dist\electron.exe" ".\node_modules\typescript\bin\tsc" --noEmit 2>&1 | Out-String).Trim()
     (& ".\node_modules\electron\dist\electron.exe" ".\node_modules\vite\bin\vite.js" build 2>&1 | Out-String).Trim()
     Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
     ```
   - **本地启动桌面端 GUI 验证**：
     先运行上方 `vite.js build` 生成 `dist/` 与 `dist-electron/`，**务必先清除 `ELECTRON_RUN_AS_NODE` 环境变量**，再通过管道驻留启动：
     ```powershell
     Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
     & ".\node_modules\electron\dist\electron.exe" . 2>&1 | ForEach-Object { $_ }
     ```
   - **提交前清理**：Git 提交前请删除本地验证生成的 `dist/` 与 `dist-electron/` 目录，保持工作树干净。
3. **Git 与自动化发版（GitHub Actions）**：
   - 本机已安装 Git for Windows（`2.56.1`），若子进程未刷新 `PATH`，执行：
     ```powershell
     $env:PATH = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
     ```
   - 仓库本地 `user.name` (`helloworld`)、`user.email` (`3372669346@qq.com`) 及 GitHub Credential Manager 授权均已配置妥当。
   - **发版流程**：同步更新 `package.json` 与 `package-lock.json` 顶层版本号 → 提交 `chore(release): vX.Y.Z` → 打附注标签 `git tag -a vX.Y.Z -m "Release vX.Y.Z"` → `git push origin main vX.Y.Z`。
   - GitHub Actions (`.github/workflows/release.yml`) 会自动并行构建 Windows (`Setup.exe` + `Portable.exe`) 与 macOS (`arm64`/`x64` `.dmg` + `.zip`) 并创建正式 Release。（注：GitHub 官方 `macos-latest` arm64 共享池偶发排队超时报错 `The job was not acquired by Runner`，遇到时在 Actions 页面点 `Re-run failed jobs` 或重推一次 tag 即可恢复）。

---

## 3. 代码结构与核心模块职责

```text
drop-shelf/
├── electron/
│   ├── main.ts         # 主进程入口：引擎瘦身开关、透明置顶窗、边缘磁吸与晃动召唤传感器、多屏跟随、后台空闲内存回收、原生右键菜单、托盘/热键与 IPC 路由
│   ├── fileService.ts  # 文件核心服务：全异步文件检视、异步缩略图与 O(1) 拖拽图标缓存、双向剪贴板、流式 ZIP、多图合并 PDF、重命名副本、Quick Look 读取与 24h 临时包清理
│   ├── preload.ts      # ContextBridge 安全桥（window.dropShelf）+ webUtils 真实路径提取 + webFrame.clearCache() 渲染层缓存清理监听
│   ├── iconHelper.ts   # 零外部图片依赖的纯 TS PNG 编码器，动态绘制苹果蓝渐变托盘图标与单/多文件拖拽角标
│   └── store.ts        # userData/preferences.json 原子持久化（.tmp + renameSync），保存 dockSide、isPinned 与 shakeToWake
├── src/
│   ├── App.tsx         # 主界面：收起态 DOM 休眠卸载状态机、双主题切换、快捷键（Ctrl+V/C/A、Space 预览、↑↓ 切换、Del、Esc）、图片轻加工弹出层、重命名副本与偏好菜单
│   ├── components/
│   │   ├── FileCard.tsx       # React.memo 单行卡片：content-visibility 视口虚拟化、Shift 连选、原生拖出、右键菜单触发与悬浮快捷操作
│   │   ├── QuickLookModal.tsx # macOS 风格空格快速预览浮层：Blob URL 图片预览（自动 revoke）、32KB 有界文本快览与文件详情卡片
│   │   └── AppleIcons.tsx     # 拟物微缩图标：带相纸白框异步缩略图、天蓝文件夹、金属拉链 ZIP、分类文档矢量图标（内置纯矢量底影，无 CSS filter）
│   ├── types/shelf.ts         # 主进程、Preload 与前端共享的完整 TypeScript 接口契约
│   ├── utils/
│   │   ├── format.ts          # 字节单位格式化 + Unicode 安全（不切碎 Emoji 代理对）的中英文视觉等宽中间截断（保留扩展名）
│   │   └── imageProcessor.ts  # 零依赖渲染层图片格式互转（JPG/PNG/WebP）与等比缩放压缩（createImageBitmap + OffscreenCanvas）
│   └── index.css              # Apple 浅色/深色毛玻璃多层阴影、弹簧曲线动画、视口虚拟化样式与 prefers-reduced-motion 无障碍适配
└── .github/workflows/         # ci.yml（push/PR 类型检查与打包校验）与 release.yml（v* 标签双平台自动发版）
```

---

## 4. 已落地核心机制与不可破坏的性能不变量 (Invariants)

后续修改代码时，请特别留意以下已精细打磨的机制，**切勿回退或破坏**：

1. **低后台内存架构（实测总私有内存从 `255.7 MB` 降至 `~124 MB`，常驻进程 `4 → 3`）**：
   - `main.ts` 顶部启用了 `NetworkServiceInProcess2`（省去 50MB+ 独立网络子进程）、`spellcheck: false`、`--max-old-space-size=128`，并在 **Windows 平台调用 `app.disableHardwareAcceleration()`**（省去 ~120MB D3D11 驱动私有堆并根除双显卡笔记本唤醒首帧顿挫，实测 `372×588` 窗口帧耗时稳定在 `16.7ms` 满帧，**请勿在 Windows 下轻易移除**）。
   - **收起态 DOM 休眠卸载（`App.tsx`）**：收起滑出动画结束 `320ms` 后，`isSheetMounted` 置为 `false`，将整个 `332×516` 浮动面板从 DOM 彻底卸载（后台仅剩 `13` 个基础节点）；重新展开时通过**双层 `requestAnimationFrame`** 确保先在屏外挂载一帧再触发 `translate-x-0` 过渡动画，保证滑入丝滑不跳帧。
   - **10 秒空闲主动回收**：收起满 `10s` 后，`main.ts` 自动启用 `setBackgroundThrottling(true)`（展开前务必先恢复 `false`）、通知 `preload.ts` 执行 `webFrame.clearCache()` 释放 Blink 位图缓存，并调用 `trimFileServiceCaches()` 清空主进程缩略图与拖拽图标缓存。
2. **边缘磁吸与多显示器交互（`main.ts`）**：
   - 触发参数为 **贴边 `5px` + `110ms` 微悬停**（彻底避开最大化浏览器/编辑器的 `14px` 右侧垂直滚动条），且外侧边界限制 `+2px` 容差（防止多显示器横向拼接时副屏无限触发）。
   - 收起态下 `setIgnoreMouseEvents(true)` **不传 `{ forward: true }`**（避免 Electron 在后台开启高频鼠标钩子转发定时器）。
   - 单屏环境（`displayCount <= 1`）在轮询中跳过 `screen.getDisplayNearestPoint`；多屏环境下，收起态或 `Alt+S` 呼出时自动吸附至当前光标所在屏幕，展开/图钉固定期间则锚定在原屏幕不乱跳。
3. **全链路防卡顿设计（`fileService.ts` & `src/`）**：
   - **`startDrag` 严禁同步解码大图**：`getDragIconForPaths` 直接 `O(1)` 读取检视阶段异步预生成的 `64×64` `dragIconCache`（未命中时仅允许 `<= 512KB` 小图同步解码，大图直接回退默认托盘图标），保证按住 4K 大图拖出零延迟。
   - **UI“粘贴”按钮走 `triggerPaste()` → `mainWindow.webContents.paste()`**：直接复用 Chromium 原生 C++ 剪贴板文件读取管道，避免在 Windows 下冷启动 PowerShell 造成 600ms 卡顿。
   - **严禁逐行 CSS 高斯滤镜**：`AppleIcons.tsx` 已改用内置纯矢量投影替代 `filter: drop-shadow(...)`，`...` 菜单已去除高开销 `backdrop-blur-xl`，列表行启用了 `.shelf-row-virtual` (`content-visibility: auto`)，确保 200+ 文件滚动依然满帧。
   - **原生拖出与自动移出判定**：前端 `onDragStart` 调用 `e.preventDefault()` 后由 Electron `webContents.startDrag` 接管（HTML5 `dragend` 不会触发），拖出完成事件统一由 `main.ts` 校验落点位于 `cachedCardBounds` 卡片外部后通过 `shelf:drag-out-completed` 下发。

---

## 5. 版本演进记录与后续可选方向

已完成里程碑：
- **`v0.1.1`**：性能优化（边缘传感器自适应轮询、异步缩略图、流式 ZIP 加速、React 虚拟化渲染）
- **`v0.2.0`**：效率进出闭环包（双向剪贴板 + 拖出自动移出 + 多屏跟随）
- **`v0.2.1`**：后台内存减半与防卡顿专项（收起态 DOM 卸载、10s 空闲回收、`startDrag` O(1) 缓存）
- **`v0.3.0`**：原地轻加工包 + 召唤与整理体验精修
  - 图片原地格式互转（JPG / PNG / WebP）与三档体积压缩瘦身（`OffscreenCanvas`，零依赖）
  - 多张图片一键合并为单个 A4 PDF（临时沙盒隐藏 `BrowserWindow` + `printToPDF()`，即用即毁）
  - 晃动鼠标召唤（Shake-to-Wake 自适应双档采样，托盘与 `...` 菜单可开关）
  - 空格键快速预览（Quick Look + `↑`/`↓` 连续预览，Blob URL 即时释放 + 32KB 有界文本读取）
  - 卡片原生右键上下文菜单 + “重命名副本”（`%TEMP%/DropShelf/copies/<slot>/` 独立槽位保证干净文件名且不动原文件）
- **`v0.3.1`**：安装包打包与归档修复专项
  - 将纯 JS 的 `archiver` 及其依赖树由 Vite 直接内联打包进 `dist-electron/main.js`（并在 `electron-builder` 中排除冗余 `node_modules`），彻底根除 `electron-builder@25.1.8` 漏收传递依赖 `archiver-utils` 导致安装包启动报 `Cannot find module 'archiver-utils'` 的问题。
  - 修复 `packPathsToZip` 中原始路径与 `realpath` 共用同一去重 `Set` 导致普通路径在归档校验时被误跳过的隐患。

后续可选演进方向（按需开启）：
- **开机自启开关**：在托盘菜单或 `...` 菜单提供 `app.setLoginItemSettings` 一键开机静默驻留开关。
- **多分组暂存栈 / 历史最近批次恢复**：支持一键恢复刚清空或自动移出的上一批暂存条目。
- **自定义全局快捷键设置**：支持用户在偏好菜单中自定义呼出热键。

---

## 6. 开启新对话的快捷提示词

在新对话中直接发送下面这句话即可无缝续接：

> 请先阅读 `docs/HANDOFF.md` 了解项目现状、本机编译运行方式与性能约束，然后我们继续下一步开发。

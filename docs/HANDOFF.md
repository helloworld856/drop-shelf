# DropShelf 项目开发交接文档 (Handoff Guide)

> **更新时间**：2026-12-30  
> **当前最新正式版本**：`v0.3.1`（发布标签提交：`ee14f08`，全部双平台安装包已在 GitHub Releases 上线；注：`v0.3.0` 因打包器漏收传递依赖已被 `v0.3.1` 取代并清理标签与 Release）  
> **远端仓库**：https://github.com/helloworld856/drop-shelf

---

## 1. 产品定位与三条核心设计铁律

**DropShelf** 是一款跨平台（Windows & macOS）的**桌面边缘磁吸文件暂存架**（对标 macOS 上的 Dropover / Yoink），核心解决“跨多窗口收集零散文件/截图 → 批量原生拖出或原地一键归档/轻加工直接发走”的高频痛点。

后续迭代请严格遵守以下三条项目铁律（详见 `CONTRIBUTING.md`）：
1. **Apple HIG 克制磨砂美学**：保持浅色奶白磨砂（`apple-glass-light`）与深空灰毛玻璃（`apple-glass-dark`）双主题、同心圆角、单一语义蓝强调色（`#007AFF` / `#0A84FF`）与灵动岛式胶囊提示。严禁在主界面堆砌繁杂按钮或高饱和霓虹配色，低频开关统一收纳进底部 `...` 弹出菜单、按需显现的上下文工具层或原生右键菜单。
2. **100% 本地优先（Local-First）**：零联网、零遥测；任何“移出暂存架 / 清空 / 自动移出 / 重命名副本”操作**只操作 UI 引用或临时目录副本，绝不修改或删除用户磁盘上的原始文件**（仅 `%TEMP%/DropShelf` 下离架超过 24 小时的临时生成产物会被后台自动清理）。
3. **零重型第三方原生依赖 & 低内存防卡顿**：尽量复用 Electron / Chromium / Node 原生能力，避免引入 `sharp` 等体积庞大且跨平台编译易碎的 C++ 原生模块，守护安装包轻巧（Windows `~78 MB`）与 `~124 MB` 级的低后台私有内存占用。

---

## 2. ⚠️ 本机开发、编译与发版环境注意事项（必读避坑）

1. **当前工作区路径**：
   - 路径为 `D:\workplace\drop-shelf`。在 PowerShell 传参含空格或中文测试路径时请统一使用双引号包裹，或通过环境变量传参。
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
     先运行上方 `vite.js build` 生成 `dist/` 与 `dist-electron/`，**务必先清除 `ELECTRON_RUN_AS_NODE` 环境变量**，再启动：
     ```powershell
     Remove-Item Env:\ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
     & ".\node_modules\electron\dist\electron.exe" . 2>&1 | ForEach-Object { $_ }
     ```
   - **提交前清理**：Git 提交前请删除本地验证生成的 `dist/` 与 `dist-electron/` 目录，保持工作树干净。
3. **⚠️ 零运行时 `node_modules` 自包含打包约束（极重要）**：
   - `package.json` 的 `build.files` 已配置 `"!node_modules/**/*"`，`vite.config.ts` 会将主进程用到的纯 JS 依赖（如 `archiver` 及其完整子依赖树）**直接由 Vite/Rollup 内联打包进单文件 `dist-electron/main.js`**，从而彻底绕开 `electron-builder@25.1.8` 依赖收集器漏收传递依赖（如 `archiver-utils`）的顽疾，并削减约 `15 MB` ASAR 冗余体积。
   - **后续开发切记**：切勿在 `vite.config.ts` 中随意把 npm 包加入 `rollupOptions.external`！若未来在主进程新增纯 JS 依赖，保持由 Vite 内联进 `dist-electron/main.js`，并在发版前检查 `dist-electron/main.js` 中的 `require(...)` 仅含 `electron` 与 Node 内置模块（`node:*` / `builtinModules`）。
4. **Git 与自动化发版（GitHub Actions）**：
   - 本机已安装 Git for Windows（`2.56.1`），仓库本地 `user.name` (`helloworld`)、`user.email` (`3372669346@qq.com`) 及 GitHub Credential Manager 授权均已配置妥当。
   - **发版流程**：同步更新 `package.json` 与 `package-lock.json` 顶层版本号 → 提交 `chore(release): vX.Y.Z` → 打附注标签 `git tag -a vX.Y.Z -m "Release vX.Y.Z"` → `git push origin main vX.Y.Z`。
   - GitHub Actions (`.github/workflows/release.yml`) 会自动并行构建 Windows (`Setup.exe` + `Portable.exe`) 与 macOS (`arm64`/`x64` `.dmg` + `.zip`) 并创建正式 Release。（注：GitHub 官方 `macos-latest` arm64 共享池偶发排队满 15 分钟超时报错 `The job was not acquired by Runner`，遇到时在 Actions 页面点 `Re-run failed jobs` 或删除重推一次远端 tag 即可恢复）。

---

## 3. 代码结构与核心模块职责

```text
drop-shelf/
├── electron/
│   ├── main.ts         # 主进程入口：引擎瘦身开关、透明置顶窗、边缘磁吸与晃动召唤传感器、多屏跟随、后台空闲内存回收、原生右键菜单、托盘/热键与 IPC 路由
│   ├── fileService.ts  # 文件核心服务：全异步文件检视、异步缩略图与 O(1) 拖拽图标缓存、双向剪贴板、流式 ZIP、多图合并 PDF、独立槽位重命名副本、Quick Look 有界读取与 24h 临时产物清理
│   ├── preload.ts      # ContextBridge 安全桥（window.dropShelf）+ webUtils 真实路径提取 + webFrame.clearCache() 渲染层缓存清理监听
│   ├── iconHelper.ts   # 零外部图片依赖的纯 TS PNG 编码器，动态绘制苹果蓝渐变托盘图标与单/多文件拖拽角标
│   └── store.ts        # userData/preferences.json 原子持久化（.tmp + renameSync），保存 dockSide、isPinned 与 shakeToWake
├── src/
│   ├── App.tsx         # 主界面：收起态 DOM 休眠卸载状态机、双主题切换、全局键盘交互（Ctrl+V/C/A、Space 预览、↑↓ 切换、Del、Esc）、图片轻加工弹出层、重命名副本表单与偏好菜单
│   ├── components/
│   │   ├── FileCard.tsx       # React.memo 单行卡片：content-visibility 视口虚拟化、Shift 连选、原生拖出、右键菜单触发、临时产物语义标签与悬浮快捷操作
│   │   ├── QuickLookModal.tsx # macOS 风格空格快速预览浮层：Blob URL 高清图片预览（自动 revoke）、32KB 有界文本/代码快览（支持选中复制）与文件信息卡
│   │   └── AppleIcons.tsx     # 拟物微缩图标：带相纸白框异步缩略图、天蓝文件夹、金属拉链 ZIP、分类文档矢量图标（内置纯矢量底影，无 CSS filter）
│   ├── types/shelf.ts         # 主进程、Preload 与前端共享的完整 TypeScript 接口契约
│   ├── utils/
│   │   ├── format.ts          # 字节单位格式化 + Unicode 安全（不切碎 Emoji 代理对）的中英文视觉等宽中间截断（保留扩展名）
│   │   └── imageProcessor.ts  # 零依赖渲染层图片格式互转（JPG/PNG/WebP）与三档等比缩放压缩（createImageBitmap + OffscreenCanvas）
│   └── index.css              # Apple 浅色/深色毛玻璃多层阴影、弹簧曲线动画、视口虚拟化样式与 prefers-reduced-motion 无障碍适配
└── .github/workflows/         # ci.yml（push/PR 类型检查与编译校验）与 release.yml（v* 标签双平台自动发版）
```

---

## 4. 已落地核心机制与不可破坏的性能不变量 (Invariants)

后续修改代码时，请特别留意以下已精细打磨的机制，**切勿回退或破坏**：

1. **低后台内存架构（实测总私有内存 `~124 MB`，常驻进程 `3` 个）**：
   - `main.ts` 顶部启用了 `NetworkServiceInProcess2`（省去 50MB+ 独立网络子进程）、`spellcheck: false`、`--max-old-space-size=128`，并在 **Windows 平台调用 `app.disableHardwareAcceleration()`**（省去 ~120MB D3D11 驱动私有堆并根除双显卡笔记本唤醒首帧顿挫，实测 `372×588` 窗口稳定 `16.7ms` 满帧，**请勿在 Windows 下轻易移除**）。
   - **收起态 DOM 休眠卸载（`App.tsx`）**：收起滑出动画结束 `320ms` 后，`isSheetMounted` 置为 `false`，将整个 `332×516` 浮动面板（含所有浮层/图片节点）从 DOM 彻底卸载，同时清空 `quickLookItem` 等浮层状态释放预览资源；重新展开时通过**双层 `requestAnimationFrame`** 确保先在屏外挂载一帧再触发 `translate-x-0` 过渡动画。
   - **10 秒空闲主动回收**：收起满 `10s` 后，`main.ts` 自动启用 `setBackgroundThrottling(true)`（展开前务必先恢复 `false`）、通知 `preload.ts` 执行 `webFrame.clearCache()` 释放 Blink 位图缓存，并调用 `trimFileServiceCaches()` 清空主进程缩略图与拖拽图标缓存。
2. **边缘磁吸、晃动鼠标召唤与多显示器交互（`main.ts`）**：
   - **贴边唤醒**：触发参数为 **贴边 `5px` + `110ms` 微悬停**（避开最大化窗口 `14px` 右侧滚动条），外侧边界限制 `+2px` 容差（防止横向拼接副屏误触）。
   - **晃动鼠标召唤（Shake-to-Wake）**：采用**自适应双档采样**——收起态空闲时维持 `140ms` 低频（关闭晃动开关时为 `220ms`），仅当检测到首次水平快速位移（`|dx| >= 28px`）时才短暂切入 `30ms` 爆发采样窗口（持续 `850ms`），检测 `450ms` 内 `>= 3` 次水平极值反转（单程 `>= 38px` 且单程耗时 `<= 230ms`，过滤斜向跨屏、纵向滚动与慢速往返）。呼出后给予 `5.5s` 宽限期，且光标一旦实际进入 `cachedCardBounds` 卡片即自动将剩余宽限期收敛至 `900ms`，保证拖入松手移开后干脆收起。
   - **模态防误收起**：系统文件选择框、另存为对话框及**原生卡片右键菜单 `menu.popup` 弹出期间**，必须维持 `isModalOpen = true`（并在 `callback` 中 `setImmediate` 恢复），防止鼠标移出 `332px` 卡片点选菜单项时触发自动收起。
   - 收起态下 `setIgnoreMouseEvents(true)` **不传 `{ forward: true }`**；单屏环境（`displayCount <= 1`）在轮询中跳过 `screen.getDisplayNearestPoint`。
3. **全链路防卡顿与轻加工内存安全（`fileService.ts` & `src/`）**：
   - **`startDrag` 严禁同步解码大图**：`getDragIconForPaths` 直接 `O(1)` 读取检视阶段异步预生成的 `64×64` `dragIconCache`。
   - **UI“粘贴”按钮走 `triggerPaste()` → `mainWindow.webContents.paste()`**：复用 Chromium 原生 C++ 剪贴板管道，零子进程冷启动延迟。
   - **图片轻加工与 PDF 合并**：渲染层 `convertImageBytes` 逐张串行解码并在 `finally` 中立即 `bitmap.close()`（转 JPG 自动铺 `#FFFFFF` 白底）；主进程 `mergeImagesToPdf` 通过临时静态 HTML `file://` 引用磁盘原图，在 `sandbox: true, javascript: false` 的隐藏 `BrowserWindow` 中调用 `printToPDF()`，在 `finally` 中立即 `destroy()` 窗口并删除临时 HTML。
   - **Quick Look 与重命名副本**：图片预览使用 `Blob` + `URL.createObjectURL` 并在组件卸载/切换时立即 `URL.revokeObjectURL`；文本快览通过文件句柄只读取前 `32 KB`（含 UTF-16 BOM 与二进制 NUL 字节检测）；重命名副本统一写入 `%TEMP%/DropShelf/copies/<随机槽位>/<干净文件名>`，既 100% 不触碰原文件，又避免同名副本出现 `-2` 后缀污染。
   - **严禁逐行 CSS 高斯滤镜**：图标采用内置纯矢量底影，弹出层与 Quick Look 均使用高不透明度磨砂实色底而非 `backdrop-blur-xl`，列表行启用 `.shelf-row-virtual` (`content-visibility: auto`)。

---

## 5. 已完成里程碑与下一阶段候选路线图

### 已完成版本
- **`v0.1.0` ~ `v0.1.1`**：基础磁吸暂存架、双主题 Apple 磨砂 UI、流式 ZIP 归档与全链路性能优化。
- **`v0.2.0`**：双向剪贴板（`Ctrl+V` 暂存文件/截图/文本、`Ctrl+C` 复制文件）、拖出自动移出开关、多显示器光标跟随。
- **`v0.2.1`**：后台内存减半（`~124 MB`）、收起态 DOM 休眠卸载、10s 空闲缓存回收与防卡顿专项。
- **`v0.3.1`**：原地图片轻加工（JPG/PNG/WebP 互转 + 三档压缩瘦身）、多图一键合并 A4 PDF、晃动鼠标召唤（Shake-to-Wake）、空格键快速预览（Quick Look + `↑↓` 切换）、卡片原生右键菜单与“重命名副本”、主进程全内联零外部 `node_modules` 打包架构及 `packPathsToZip` 双集合去重修复。

### 下一阶段可选演进方向（按需推进，继续保持零重型依赖）
1. **开机自启（Launch at Login）与静默驻留**：
   - 基于 Electron 原生 `app.setLoginItemSettings({ openAtLogin, args: ['--hidden'] })`，在系统托盘与底部 `...` 菜单提供“开机自动启动”开关；带 `--hidden` 启动时默认以收起态静默停靠在屏幕边缘，不打扰桌面。
2. **误操作一键撤销（`Ctrl/Cmd + Z` 最近批次恢复）**：
   - 在前端维护轻量级最近移除历史栈（记录“清空暂存架 / 批量删除 / 拖出自动移出”前的路径列表，零额外磁盘开销），按 `Ctrl/Cmd + Z` 或点击提示胶囊即可一键重新检视恢复上架。
3. **批量序号重命名副本**：
   - 当选中多张杂乱命名的截图/素材右键选择“批量重命名副本…”时，支持输入前缀（如 `商品图`）一键按序生成 `商品图-01.jpg`、`商品图-02.jpg`… 整齐上架拖出。
4. **自定义全局呼出快捷键**：
   - 支持在偏好菜单中自定义录制呼出热键（校验 `globalShortcut.register` 可用性并持久化至 `preferences.json`）。

---

## 6. 开启新对话的快捷提示词

在新对话中直接发送下面这句话即可无缝续接：

> 请先阅读 `docs/HANDOFF.md` 了解项目现状、本机编译运行方式与性能约束，然后我们继续下一步开发。

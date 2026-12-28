<div align="center">

<img src="./build/icon.png" width="84" height="84" alt="DropShelf App Icon" />

# DropShelf

**A magnetic screen-edge file drop shelf crafted with Apple HIG frosted-glass aesthetics.**  
**桌面边缘“磁吸暂存架” —— 随手甩入屏幕边缘暂存文件，跨窗口批量拖出，或一键归档为 ZIP 直接拖走。**

[![CI](https://github.com/helloworld856/drop-shelf/actions/workflows/ci.yml/badge.svg)](https://github.com/helloworld856/drop-shelf/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/helloworld856/drop-shelf?color=007AFF&label=Release)](https://github.com/helloworld856/drop-shelf/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/helloworld856/drop-shelf/total?color=34C759&label=Downloads)](https://github.com/helloworld856/drop-shelf/releases)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS-1D1D1F.svg)](https://github.com/helloworld856/drop-shelf/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-8E8E93.svg)](./LICENSE)

<br />

<img src="./docs/assets/hero-preview.svg" width="100%" alt="DropShelf Light & Dark Frosted Glass UI Preview" />

</div>

---

## ✨ Why DropShelf? / 为什么做这个工具？

在日常办公和开发中，你是否经常遇到这些抓狂瞬间：
- 想从 **3 个不同的文件夹** 挑几张图和文档发给微信 / 飞书好友，结果窗口来回切到眼花？
- 下载了一堆零散素材想合并成一个 `.zip` 发出去，还得专门去桌面新建文件夹、复制、右键压缩、发完再删掉？

**DropShelf** 将 macOS 上备受好评的临时文件暂存体验（类似 Dropover / Yoink）带到了 **Windows 与 macOS**，并遵循 **Apple Human Interface Guidelines** 重新打磨了极简磨砂界面与原地归档体验：

1. **磁吸呼出，平时隐形**：收起时化作屏幕边缘一条 **iPadOS Slide Over 风格半透明细条**（底层采用系统级点击穿透，绝不遮挡最大化窗口的滚动条与关闭按钮）；拖着文件贴近屏幕侧边或按下 `Alt + S`，磨砂抽屉自动丝滑滑出。
2. **原生拖入 & 批量拖出**：支持任意文件、高清图片（带相纸边框实时缩略图）、文件夹混装；按住单行或底部 **`↗ 拖出`** 胶囊，即可通过操作系统原生拖拽直接丢进微信、浏览器上传框或资源管理器。
3. **原地一键归档 ZIP**：点击底部 **`归档为 ZIP`** 胶囊，瞬间将零散文件与文件夹打包成压缩包并置顶选中，按住新生成的 `.zip` 即可直接拖走发送。
4. **100% 本地优先（Local-First）**：零联网、零遥测，移出或清空暂存架绝不误删本地磁盘原文件。

---

## 📦 Download / 下载安装

前往 [**GitHub Releases**](https://github.com/helloworld856/drop-shelf/releases/latest) 下载最新打包好的安装包：

| 平台 | 安装包类型 | 说明 |
| :--- | :--- | :--- |
| **Windows (x64)** | `DropShelf-*-Windows-x64-Portable.exe` | **免安装便携版**，双击即用 |
| **Windows (x64)** | `DropShelf-*-Windows-x64-Setup.exe` | 标准安装向导版（支持自定义安装目录与桌面快捷方式） |
| **macOS (Apple Silicon)** | `DropShelf-*-macOS-arm64.dmg` | 适用于 M1 / M2 / M3 / M4 芯片 Mac |
| **macOS (Intel)** | `DropShelf-*-macOS-x64.dmg` | 适用于 Intel 芯片 Mac |

> **macOS 首次打开提示**：由于开源免费构建未附加付费 Apple 开发者签名，若提示“无法验证开发者”，拖入 `/Applications` 后在终端执行一行 `xattr -cr /Applications/DropShelf.app` 即可正常打开。

---

## 🚀 Key Features / 核心特性

- 🍎 **Apple HIG 双主题磨砂美学**：内置 **浅色奶白磨砂玻璃（Milk-Glass）** 与 **macOS 深空灰毛玻璃（Space Gray Vibrancy）** 一键切换，搭配拟物微质感天蓝文件夹、立体折角文档图标与灵动岛式状态胶囊。
- 🧲 **防误触边缘磁吸 & 多屏跟随**：支持屏幕左 / 右侧边自由切换，自动跟随当前光标所在显示器，精准避开窗口滚动条、右上角关闭按钮与底部托盘区。
- 📋 **双向剪贴板打通**：`Ctrl/Cmd + V` 直接将剪贴板中的**截图、代码/文本片段或已复制文件**落地暂存；`Ctrl/Cmd + C` 一键复制在架文件直发聊天窗口。
- ⌨️ **全局快捷键召唤**：默认 `Alt + S`（若被占用自动回退至 `Ctrl/Cmd + Shift + S`），随时在当前屏幕展开或收起。
- 📌 **图钉常驻 & 自动移出模式**：支持顶部图钉常驻展开，以及可选“拖出后自动移出暂存架”（一次性中转站模式）。
- 🗂️ **智能 ZIP 归档**：支持自定义归档文件名、同名文件自动去重、文件夹层级保留，以及 iOS 风格开关“归档后收起原文件”。

---

## ⌨️ Controls / 快捷操作指南

| 操作 | 说明 |
| :--- | :--- |
| `Alt + S` | 全局呼出 / 收起暂存架（自动定位至当前光标所在屏幕） |
| **拖着文件贴近屏幕侧边中部** | 自动滑出暂存架接住文件 |
| `Ctrl/Cmd + V` | 将剪贴板截图（`.png`）、文本（`.txt`）或已复制文件直接放入暂存架 |
| `Ctrl/Cmd + C` | 将选中（或全部）在架文件复制到系统剪贴板，直发微信 / 飞书 |
| **单击文件行 / `Shift` + 单击** | 选中单项 / 连续范围连选（点击顶部数量胶囊或 `Ctrl/Cmd + A` 全选） |
| **按住文件行或底部 `↗ 拖出` 向外拖** | 原生单文件或批量拖出至微信、浏览器或文件夹 |
| **双击文件行** | 使用系统默认应用打开该文件 |
| **系统托盘右键菜单** | 切换左/右停靠边、图钉固定或退出 DropShelf |

---

## 🛠️ Development & Build / 本地开发与打包

环境要求：**Node.js >= 18**

```bash
# 1. 克隆仓库并安装依赖
git clone https://github.com/helloworld856/drop-shelf.git
cd drop-shelf
npm install

# 2. 启动本地开发模式（支持 Vite HMR 热更新）
npm run dev

# 3. 类型检查与生产编译
npm run typecheck
npm run compile

# 4. 打包当前平台桌面端安装包（输出至 release/ 目录）
npm run build
```

### 自动化发版（GitHub Actions）
仓库已内置 [`.github/workflows/release.yml`](./.github/workflows/release.yml)，推送 `v*` 版本标签即可自动在云端并行构建 Windows `.exe` 与 macOS `.dmg` 并发布至 GitHub Releases：

```bash
git tag v0.1.0
git push origin v0.1.0
```

---

## 🗺️ Roadmap / 后续计划

- [ ] 图片原地无损压缩 & WebP / PNG / JPG 格式互转
- [ ] 多张图片 / 文档一键合并为单个 PDF
- [ ] 晃动鼠标在光标旁召唤临时悬浮窗
- [x] `Ctrl/Cmd + V` 直接粘贴剪贴板截图与文本片段暂存（及 `Ctrl/Cmd + C` 反向复制文件）

---

## 🤝 Contributing & License

欢迎提交 [Issue](https://github.com/helloworld856/drop-shelf/issues) 或 Pull Request！详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。  
本项目基于 [MIT License](./LICENSE) 开源。

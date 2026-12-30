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

1. **磁吸呼出 & 晃动召唤，平时隐形**：收起时化作屏幕边缘一条 **iPadOS Slide Over 风格半透明细条**（底层采用系统级点击穿透，绝不遮挡最大化窗口的滚动条与关闭按钮）；拖着文件**原地晃动鼠标**、贴近屏幕侧边或按下 `Alt + S`，磨砂抽屉自动丝滑滑出。
2. **原生拖入 & 批量拖出**：支持任意文件、高清图片（带相纸边框实时缩略图）、文件夹混装；按住单行或底部 **`↗ 拖出`** 胶囊，即可通过操作系统原生拖拽直接丢进微信、浏览器上传框或资源管理器。
3. **原地一键归档与图片轻加工**：除了零散文件与文件夹一键 **`归档为 ZIP`**，选中图片时还能原地完成 **JPG / PNG / WebP 格式互转、三档压缩瘦身** 以及 **多图合并为单个 A4 PDF**，置顶选中直接拖走。
4. **100% 本地优先（Local-First）**：零联网、零遥测，移出、清空或生成**重命名副本**均绝不触碰或删除本地磁盘原文件。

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
- 🧲 **晃动鼠标召唤 & 多屏边缘磁吸**：支持拖着文件在屏幕任意位置**快速左右晃动鼠标（Shake-to-Wake）**或贴近屏幕侧边呼出，自动跟随当前光标所在显示器，精准避开窗口滚动条与关闭按钮。
- 🖼️ **图片原地轻加工 & 多图合并 PDF**：零外部重型依赖，支持图片一键互转 **JPG / PNG / WebP**、三档体积压缩瘦身，以及多张截图/发票/证件照**一键合并为单个 A4 PDF**。
- 👁️ **macOS 风格空格快速预览（Quick Look）**：选中条目按 `Space` 即可预览高清图片（含分辨率信息）、代码与文本片段（支持选中复制），并可用 `↑` / `↓` 方向键连续切换。
- 🏷️ **原生右键菜单 & 重命名副本**：右键卡片即可生成干净文件名的**重命名副本**（把 `微信图片_xxx.jpg` 变成 `客户报价单.jpg` 直接拖发客户，100% 不改动原文件）。
- 📋 **双向剪贴板打通**：`Ctrl/Cmd + V` 直接将剪贴板中的**截图、代码/文本片段或已复制文件**落地暂存；`Ctrl/Cmd + C` 一键复制在架文件直发聊天窗口。
- 📌 **图钉常驻 & 自动移出模式**：支持顶部图钉常驻展开，以及可选“拖出后自动移出暂存架”（一次性中转站模式）。
- 🗂️ **智能 ZIP 归档**：支持自定义归档文件名、同名文件自动去重、文件夹层级保留，以及 iOS 风格开关“归档后收起原文件”。
- **撤销移出**：单项移出、批量移出、清空、拖出自动移出或归档后收起原文件，都可在本次运行中撤销。最多保留最近 10 批，恢复时跳过已失效路径。
- **自由排序**：拖动行左侧的手柄，或在「… → 文件操作」中按名称、大小、添加时间排序。列表顺序会保留到下次启动，合并 PDF 和批量编号也按此顺序处理。
- **批量重命名副本**：选中多个文件后右键，或打开「… → 文件操作」。输入前缀、分隔符和起始序号（如 `01`），确认预览后生成副本。保留原始扩展名，单文件上限 512 MB，文件夹可先归档。
- **静默自启与全局暂存**：发行版可在「… → 偏好设置」或系统托盘中开启登录时自动启动。自动启动时面板收起，手动启动时正常展开。可单独开启 `Alt + V`，在其他应用中直接暂存剪贴板内容。这两项默认关闭。

空架时可从右上角「…」打开偏好设置。还可以隐藏收起状态的边缘指示条，或临时暂停贴边和晃动呼出。暂停期间仍可通过托盘或呼出快捷键使用，重启后恢复感应。

Windows 便携版使用外层 EXE 路径注册自启，移动或更换 EXE 后请重新设置。开发模式支持 `--hidden` 启动参数，自启开关仅在打包后可用。全局暂存只在按键时读取剪贴板。

---

## ⌨️ Controls / 快捷操作指南

| 操作 | 说明 |
| :--- | :--- |
| **左右快速晃动鼠标** / **贴近屏幕侧边** | 自动在当前光标所在屏幕滑出暂存架接住文件（晃动召唤可在 `...` 或托盘开关） |
| `Alt + S` | 全局呼出 / 收起暂存架（自动定位至当前光标所在屏幕） |
| `Alt + V`（需开启） | 在当前应用中暂存剪贴板的文件、截图或文本，保持暂存架原有展开状态 |
| `Ctrl/Cmd + Z` / 提示中的「撤销」 | 恢复上次移出的项目、位置和选中状态，输入框内保留文本撤销 |
| 拖动行左侧手柄 | 调整列表顺序，按 `Esc` 取消。键盘聚焦手柄后可用 `↑` / `↓` 移动 |
| `Space`（空格键） | 对选中项开启 / 关闭 **快速预览（Quick Look）**，支持 `↑` `↓` 连续切换预览 |
| **右键单击文件卡片** | 打开原生菜单：快速预览、**重命名副本**、存储到、复制、在文件夹中显示、移出 |
| `Ctrl/Cmd + V` | 将剪贴板截图（`.png`）、文本（`.txt`）或已复制文件直接放入暂存架 |
| `Ctrl/Cmd + C` | 将选中（或全部）在架文件复制到系统剪贴板，直发微信 / 飞书 |
| **单击文件行 / `Shift` + 单击** | 选中单项 / 连续范围连选（点击顶部数量胶囊或 `Ctrl/Cmd + A` 全选） |
| **按住文件行或底部 `↗ 拖出` 向外拖** | 原生单文件或批量拖出至微信、浏览器或文件夹 |
| **双击文件行** | 使用系统默认应用打开该文件 |
| **系统托盘右键菜单** | 切换左/右停靠边、图钉固定、晃动鼠标呼出或退出 DropShelf |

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

# 3. 类型检查、自动化测试与生产编译
npm run typecheck
npm test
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

## 🗺️ Roadmap / 演进路线

- [x] `Ctrl/Cmd + V` 直接粘贴剪贴板截图与文本片段暂存（及 `Ctrl/Cmd + C` 反向复制文件）
- [x] 图片原地压缩瘦身 & WebP / PNG / JPG 格式互转
- [x] 多张图片一键合并为单个 A4 PDF
- [x] 晃动鼠标召唤暂存架（Shake-to-Wake）
- [x] 空格键快速预览（Quick Look）与右键“重命名副本”
- [x] 多步撤销、手动排序与批量编号副本
- [x] 开机静默驻留与全局快捷键暂存剪贴板

---

## 🤝 Contributing & License

欢迎提交 [Issue](https://github.com/helloworld856/drop-shelf/issues) 或 Pull Request！详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。  
本项目基于 [MIT License](./LICENSE) 开源。

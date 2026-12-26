# Contributing to DropShelf

感谢你对 **DropShelf** 的关注与贡献！

## 本地开发流程

1. Fork 本仓库并克隆到本地：
   ```bash
   git clone https://github.com/<your-username>/drop-shelf.git
   cd drop-shelf
   npm install
   ```
2. 启动开发窗口：
   ```bash
   npm run dev
   ```
3. 提交代码前请确保通过 TypeScript 类型检查与生产编译：
   ```bash
   npm run typecheck
   npm run compile
   ```
   > 注意：提交前无需保留本地生成的 `dist/`、`dist-electron/` 或 `release/` 目录。

## 设计与代码准则

- **保持 Apple HIG 克制美学**：优先使用半透明磨砂层级、同心圆角与单一语义强调色（`#007AFF`），避免引入高饱和霓虹渐变或繁琐的表单控件。
- **100% 本地优先（Local-First）**：所有文件处理均在用户本地完成，不引入遥测或外部云端依赖，且任何“清空 / 移除”操作不得删除用户磁盘上的原始文件。

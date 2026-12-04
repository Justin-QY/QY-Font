# 字匣 · 查漏补全报告（桌面发布包 → 源码工程）

审计对象：`字匣-分享版-1.7.0-Windows-x64`
用途：判断它是否"完整项目代码"，找出缺口并补全为可维护/可打包的工程。

---

## 一、完整性审计结论

| 项目 | 结果 |
|---|---|
| 与官方发布包比对（逐文件 SHA-256） | **273 / 273 文件哈希完全一致**，0 缺失、0 损坏、0 被改动 |
| 应用源码结构 | 主进程 `app/*.cjs`（18 个）+ 渲染层 `app/ui/*`（index.html / styles.css / renderer.js / taxonomy.js / font-tools-data.js / favorites.js / adobe-link.js / font-workbench.js / close-window.js / dock.html / branding/*）+ `node_modules/fontkit(3.0.0)` 齐全 |
| 语法检查 | `node --check` 全部 23 个 JS/CJS **全部通过** |
| 空文件/截断 | 无 0 字节文件；字体依赖可正常 `import` |
| 运行时 | 根目录 `字匣.exe` + Electron 45.3.1 运行库齐全，可直接运行 |

**判定**：这是**官方完整发布包（可运行的应用源码，未加密、未 asar）**，但**不是"开发工程"**——缺少把源码重新跑起来/打包所需的工程化文件。

## 二、原发布包缺失的工程化项（查漏清单）

| 缺口 | 证据 | 影响 |
|---|---|---|
| `package.json` 无 `scripts` | 原文件仅 `{name,productName,version,main,description}` | 无法 `npm start` / `npm run dist` |
| 无 `dependencies` / `devDependencies` | 仅 `node_modules` 里躺着一个 fontkit | 无法复现安装、无法锁定版本 |
| 无打包配置（electron-builder/forge） | 无 `build` 字段、无 yml | 无法重新打便携包 |
| 无 `package-lock.json` | — | 依赖不可复现 |
| 无 `seed/` 演示库 | `main.cjs` 期望 `../seed/families.json`，官方分享版刻意剔除 | 开发态首屏为空库（需自动扫描或手补） |
| 无工程 `README` / `.gitignore` / 打包图标 | — | 上手与版本管理困难 |
| 项目自身许可缺失 | 原仓库"暂未提供开源许可" | 只能本地维护研究 |
| 无 git 历史 / 签名证书 / 原始私人演示库 | 发布包本就不含 | **无法、也不应还原**（作者私有/隐私） |

## 三、已补全内容（新建 `字匣-源码工程`）

> 保留原发布包不动；新工程复制其 `app/`、`node_modules/`，再补齐工程化文件。

| 新增/生成 | 说明 |
|---|---|
| `package.json`（重写） | 增加 `scripts`（start/dev/dist/dist:dir/pack/gen:seed）、`dependencies.fontkit`、`devDependencies.electron@45.3.1 + electron-builder@^26.18.0`、`build`（asar:false、portable x64、icon、artifactName） |
| `distribution.json` | 设为 `mode:dev`，开发态加载 seed；注释说明如何切回 `share` |
| `build/icon.ico` | 取自 `app/ui/branding/user-logo.ico` |
| `seed/families.json / faces.json / font-metadata.json` | 用 `tools/gen-seed.mjs` 在**本机**扫描重建：**185 族 / 348 字面 / 185 份元数据**（与你在 FontBox 里看到的 185 一致） |
| `tools/gen-seed.mjs` | 可重复执行的 seed 生成器（读注册表+字体目录，fontkit 解析，OFL 自动识别） |
| `docs/` | 使用说明 / 免费使用说明 / 第三方组件说明 |
| `README.md` | 环境、安装、运行、打包、结构、还原边界 |
| `.gitignore` | 忽略 node_modules / release / 用户 catalog 数据 |

## 四、校验记录

- JSON 合法性：`package.json`、`seed/families.json`、`seed/faces.json`、`seed/font-metadata.json`、`distribution.json` 全部 `JSON.parse` 通过。
- 源码语法：`app/` 下 23 个 `.cjs/.js` 全部 `node --check` 通过。
- 依赖解析：`import 'fontkit'` 正常（`create` 为函数）。
- 结构完整性：`main.cjs / preload.cjs / ui/index.html / ui/renderer.js / ui/taxonomy.js / branding / fontkit / seed / icon / distribution / package.json` 均存在。

## 五、如何跑起来

```powershell
cd 字匣-源码工程
npm install        # 安装 electron(45.3.1) / electron-builder
npm start          # 开发运行（加载 seed 的 185 字体族）
npm run dist       # 打便携包 release\ZiXia-1.7.0-Windows-x64.exe
```

## 六、运行验证（实跑，非纸面）

已在本工程实际安装并启动：

- `npm install` 成功：安装 **282 个包**（electron 45.3.1 + electron-builder 26.18.0 + fontkit）。
- Electron 二进制就绪：`node_modules\electron\dist\electron.exe`（`--version` = **v45.3.1**）。
- **冒烟启动**（隔离 `ZIXIA_DATA_DIR` 到临时目录，不动你真实 `%LOCALAPPDATA%\ZiXia`）：进程启动 9 秒仍存活、无 `error.log`、`catalog.json` 成功生成，`format=zixia version=1 **fonts=185**`，`previewText=滚滚长江东逝水 2026forever love`。
- 结论：**源码工程可直接 `npm start` 运行，且 seed 的 185 个字体族与 FontBox 实际扫描数一致。**

## 七、仍属"不可还原"的边界（如实说明）

1. 作者私有 **git 提交历史**、**代码签名证书**、**原始开发版私人演示库**——发布包从未包含，无法也不应凭空补。
2. 应用**自身开源许可证**：原仓库明确"暂未提供开源许可"，本工程记 `UNLICENSED`，仅限本地维护研究。
3. Adobe 换字需本机 PowerShell + COM 且字体已被 PS/AI 识别，属运行时环境依赖，源码已完整。

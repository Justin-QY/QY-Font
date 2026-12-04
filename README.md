# QY Font · 源码工程（还原版）

> 品牌已改为 **QY Font**：包名 `qy-font`、产品名 `QY Font`、exe `QYFont-1.7.0-Windows-x64.exe`、窗口标题「QY Font · 我的本地字体库」、数据目录默认 `%LOCALAPPDATA%\QYFont`、自定义协议 `qyfont://`。
>
> 由官方发布包 `字匣-分享版-1.7.0-Windows-x64`（Electron 便携版）**逆向还原**为可维护、可打包的源码工程。
> 原发布包是"能运行的应用"，但**不是开发工程**（缺 `scripts`、依赖清单、打包配置等）；本工程已把这些补齐。

## 这是什么 / 不是什么

- ✅ 完整应用源码：`app/` 下主进程（`main.cjs`/`library.cjs`/`font-scan*.cjs`/`photoshop.cjs`/`dock.cjs`…）、渲染层（`app/ui/*`）、字体解析依赖（`node_modules/fontkit` 等）。
- ✅ 在还原版基础上新增：**字体市场**（`app/market.cjs`、`app/market-catalog.cjs`、`app/market/*.json`、`app/font-install.ps1`）与**授权自动复核**（`app/license-inference.cjs`）。市场内置约 1,970 款开源字体（精选 13、霞鹜 18、Google Fonts 全量目录约 1,940），支持搜索、来源/语言/分类筛选和“更新目录”。因此 `app/` 已不再与官方发布包逐字节一致；新增功能只使用 Google Fonts / 霞鹜官方 GitHub 源、Fontsource 公共元数据、本地校验与用户级安装。
- ✅ 补齐的工程化：`package.json`（脚本/依赖/打包配置）、`build/icon.ico`、`.gitignore`、`docs/`、`seed/`（演示资料库）、`tools/gen-seed.mjs`。
- ⚠️ 不含：作者私有 git 历史、代码签名证书、原始开发版「私人演示库」（`seed` 原本被官方分享版刻意剔除；本工程用脚本在**你这台机器**上重建了一份）。

## 环境要求

- Node.js ≥ 22.12（推荐 22/24），Windows x64。
- 运行态 Electron 版本与发布包一致：**45.3.1**（见根目录 `version`）。

## 首次准备

```powershell
npm install        # 安装 electron / electron-builder（fontkit 已随工程附带）
# 如 Electron 二进制下载慢，可先设镜像：
# $env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
```

## 运行（开发）

```powershell
npm start          # = electron .
npm run dev        # = electron . --enable-logging
```

> 本工程 `distribution.json` 默认为 `{"mode":"share","initialLibrary":"empty","autoScanDefault":true}`，
> 即**和官方发布包一致：首启自动扫描本机已安装字体后显示**（与你在 FontBox 里看到的 185 一致）。
> 若想开发态直接用 `seed/` 演示库、不扫描，把 `distribution.json` 改成
> `{"mode":"dev","initialLibrary":"seed","autoScanDefault":false}` 并先 `npm run gen:seed`。

## 打 Windows 便携包

```powershell
npm run dist       # 输出到 release\ZiXia-1.7.0-Windows-x64.exe（portable）
npm run dist:dir   # 只生成解包目录 release\win-unpacked\（调试打包用）
```

## 目录结构

```
字匣-源码工程/
├─ app/                     # 应用源码（= 原 resources/app/app）
│  ├─ main.cjs              # 主进程：窗口、IPC、协议、生命周期
│  ├─ preload.cjs           # contextBridge 白名单
│  ├─ library.cjs           # catalog.json 数据层（校验/原子写/备份）
│  ├─ market.cjs            # 字体市场：目录加载/下载校验/用户级安装
│  ├─ market-catalog.cjs    # Google Fonts 目录构建与市场条目校验
│  ├─ font-install.ps1      # 复制到用户字体目录 + HKCU + AddFontResourceEx
│  ├─ market/               # fonts-market.json / lxgw-fonts.json / google-fonts.json
│  ├─ font-scan.cjs / font-scan-worker.cjs   # 系统字体扫描（worker）
│  ├─ glyph-check.cjs / glyph-worker.cjs     # 缺字校验（worker）
│  ├─ watched-folders.cjs   # 文件夹监听
│  ├─ photoshop.cjs / illustrator.cjs + *.ps1 + *.jsx   # Adobe COM 桥
│  ├─ dock.cjs / dock-preload.cjs           # 侧边吸附
│  ├─ close-behavior.cjs
│  └─ ui/                   # 渲染层（原生 DOM）
│     ├─ index.html / styles.css / renderer.js
│     ├─ taxonomy.js（字体分类）/ font-tools-data.js（缺字判定）
│     ├─ favorites.js / adobe-link.js / font-workbench.js
│     └─ branding/（统一 LOGO / 应用图标）
├─ node_modules/            # fontkit 3.0.0 + 依赖（随包附带，可离线）
├─ seed/                    # 演示资料库（gen-seed 生成）
│  ├─ families.json（185）/ faces.json（348）/ font-metadata.json（185）
├─ tools/gen-seed.mjs       # 用本机字体重新生成 seed
├─ tools/build-market-catalog.cjs   # 从 Fontsource + GitHub 生成 Google Fonts 目录
├─ tools/build-lxgw-catalog.cjs     # 从 GitHub Releases 生成霞鹜字库目录
├─ build/icon.ico           # 打包图标
├─ docs/                    # 使用说明 / 免费使用说明 / 第三方组件说明
├─ distribution.json        # 构建模式开关
└─ package.json             # 脚本 + 依赖 + electron-builder 配置
```

## 重新生成演示库（可选）

换电脑或字体变动后，重新扫描本机字体生成 seed：

```powershell
npm run gen:seed
```

## 更新字体市场目录（可选）

```powershell
npm run market:google   # Fontsource API + GitHub API → app/market/google-fonts.json
npm run market:lxgw     # GitHub Releases API → app/market/lxgw-fonts.json
```

Google Fonts 目录会固定到 GitHub 返回的提交 SHA；霞鹜目录会记录每个发布文件的 SHA-256。应用内“更新目录”也会按同样方式刷新用户目录下的缓存，不需要重新打包。

## 已知还原边界

- 原发布包 `resources/app/package.json` 只有 `name/productName/version/main/description`，**没有任何脚本、依赖、打包配置**——这些是本工程新增的（见 `package.json`）。
- `resources/app` 未用 `app.asar` 打包，源码明文；本工程保持 `asar:false`，以免 worker_threads / `.ps1` / `.jsx` 读取异常。
- 应用自身无开源许可证声明（原仓库"暂未提供开源许可"）；本工程 `license` 记为 `UNLICENSED`，仅供本地维护研究。
- Adobe 换字依赖本机 PowerShell + COM，仅 Windows；真正换字需目标字体已被 PS/AI 识别。

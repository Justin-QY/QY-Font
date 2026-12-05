# qyfont-tauri — QY Font 的 Tauri 2 外壳

这是 QY Font 的 Tauri 2 工程。前端直接加载本地的 `ui/index.html`，
不使用 npm / Vite；`ui/` 是完整的前端副本，并额外加了
`fontdesk-shim.js`（把 `window.fontDesk` 适配到 Tauri `invoke`）。

## 目录

```
qyfont-tauri/
├─ Cargo.toml
├─ Cargo.lock
├─ build.rs              # tauri-build + GNU/空格路径 workaround
├─ tauri.conf.json       # 窗口 1500×980，withGlobalTauri=true
├─ src/
│  ├─ main.rs            # 窗口、协议、事件（由后端接线维护）
│  ├─ state.rs
│  ├─ commands.rs
│  └─ commands_ext.rs
├─ assets/               # Adobe 脚本、安装脚本、种子库、市场目录
├─ ui/                   # 前端页面、样式、脚本、branding 与 fontdesk-shim.js
├─ gen/schemas/          # tauri-build 生成的 ACL / 配置 schema
├─ capabilities/         # 如后续启用 ACL 再创建
├─ BACKEND.md            # 后端命令清单 / 事件 / snapshot 约定
└─ README.md
```

## 工具链

本机为 **stable-x86_64-pc-windows-gnu**，没有安装 Visual Studio Build Tools。

| 组件 | 版本 |
|---|---|
| rustc / cargo | 1.100.1 |
| MinGW (WinLibs UCRT POSIX) | GCC 16.2.0 |
| tauri | 2.13.0 |
| tauri-build | 2.8.0 |
| wry | 0.58.2 |
| tao | 0.38.0 |
| webview2-com | 0.39.1 |
| WebView2 Runtime | 158.0.4370.45 |

构建前把 Rust 与 MinGW 放进 PATH：

```powershell
$env:PATH = "C:\Users\GM\.cargo\bin;" +
  "C:\Users\GM\AppData\Local\Microsoft\WinGet\Packages\BrechtSanders.WinLibs.POSIX.UCRT_Microsoft.Winget.Source_8wekyb3d8bbwe\mingw64\bin;" +
  $env:PATH
```

```powershell
cd qyfont-tauri
cargo check
cargo run
```

## GNU / 路径含空格问题

项目路径 `C:\Users\GM\Desktop\QY Font` 含空格。`tauri-build` 调用的
`tauri-winres → embed-resource → windres` 会把 `--include-dir <OUT_DIR>`
传给 MinGW 的 `cc1` 时丢失引号，报：

```
cc1.exe: fatal error: Font\qyfont-tauri\target\...: No such file or directory
windres: preprocessing failed.
```

`build.rs` 的处理：仅当 **Windows + GNU + OUT_DIR 含空格** 时，
捕获并忽略 tauri-build 的资源编译失败，然后用不带 `--include-dir` 的
`windres` 自行编译图标和版本信息。
其余平台/路径仍走标准 `tauri_build::build()`。

结论：**GNU 工具链可行**。Tauri / wry / tao / WebView2 的 Rust crates
均可编译、链接，窗口可正常创建；实际启动后已加载完整 `ui/index.html`
并显示真实字体库（验证时 318 款字体、预览与协议字体均正常）。

## 当前状态

- `cargo build --release` 通过，`dist\QY Font.exe` 已可直接运行。
- 前端界面、字体预览、扫描、市场、监听、Adobe 联动、
  贴边收起、关闭对话框均已接通。
- 发布目录需要同时保留 `WebView2Loader.dll` 和 `market/`。
- `src/core/` 是原 Rust 核心模块的唯一副本；上一版 egui 工程已删除。
- 已知限制：GNU 下 tauri-build 自带图标资源步骤被跳过，由 `build.rs`
  直连 `windres` 补上图标/版本信息（见上节）。

## 打包

`dist/` 只用于本地运行和制作 Releases 压缩包，已在 `.gitignore` 中排除，不提交到仓库。

```powershell
cargo build --release
mkdir dist
copy target\release\qyfont-tauri.exe "dist\QY Font.exe"
copy target\release\build\webview2-com-sys\*\out\x64\WebView2Loader.dll dist\
xcopy /E /I assets\market dist\market
```

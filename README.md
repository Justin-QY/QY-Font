# QY Font · 本地字体管理器

QY Font 是一个 Windows 本地字体管理工具：扫描并整理本机已安装字体，管理收藏、分类、授权与缺字检查，支持文件夹自动收录、字体市场，以及与 Photoshop / Illustrator 的文字图层联动换字。

当前版本为 **Tauri 2 + WebView2** 实现，旧的 Electron/Node.js 版本已移除。

## 功能

- **字体库**：扫描系统字体、当前用户字体和注册表登记的字体路径，直接引用原文件，不复制、不重装。
- **整理**：收藏、搜索、分类、标签、字体类型/语言筛选、字体对比台。
- **授权管理**：按字体名称、文件路径和内嵌许可声明自动推断授权标签，也可手动补充授权书/许可证附件。
- **缺字检查**：按当前字体文件与字重核对样字，标出缺字。
- **监听文件夹**：自动收录指定目录及子目录中的新字体；设置会持久化，重启后恢复。
- **字体市场**：内置精选字体、霞鹜开源字库和 Google Fonts 目录，支持搜索、筛选、下载并用户级安装；「更新目录」会联网刷新 Google Fonts 目录。
- **Adobe 联动**：检测 Photoshop / Illustrator 是否运行、显示当前文档与选中文字图层/对象，一键替换整层文字字体；可选换字后返回 PS/AI。
- **界面**：预览文字、字号、深浅背景、字体颜色（色盘 + HEX/RGB）、贴边收起、关闭确认。

## 下载与运行

可执行文件只通过 GitHub Releases 分发，仓库中不保存 exe。

1. 打开 [Releases](https://github.com/Justin-QY/QY-Font/releases) 下载最新的 `QYFont-*-Windows-x64.zip`
2. 解压后保留以下文件/文件夹，不能只复制 exe：
   - `QY Font.exe`
   - `WebView2Loader.dll`
   - `market\`
3. 双击 `QY Font.exe`

系统需要安装 Microsoft Edge WebView2 Runtime（Windows 10/11 通常已自带）。

## 从源码构建

环境：

- Rust stable（Windows GNU 或 MSVC 工具链均可）
- Windows 10/11
- 如果使用 GNU 工具链，需要 MinGW；项目路径含空格时 `build.rs` 已做 windres workaround。

```powershell
cd qyfont-tauri
cargo build --release
```

将产物复制到发布目录：

```powershell
mkdir dist -Force
copy target\release\qyfont-tauri.exe "dist\QY Font.exe"
copy target\release\build\webview2-com-sys\*\out\x64\WebView2Loader.dll dist\
xcopy /E /I assets\market dist\market
```

## 目录结构

```
qyfont-tauri/
├─ src/                 # Rust 后端：命令、状态、字体库、扫描、市场、监听、Adobe 桥
│  └─ core/             # 数据模型、字体解析、授权推断、种子库、Win32 调用
├─ ui/                  # 前端页面、样式、脚本、图标
├─ assets/              # Adobe 脚本、字体安装脚本、种子库、市场目录
├─ capabilities/        # Tauri 权限配置
├─ dist/                # 本地发布目录（已在 .gitignore 中排除）
├─ tauri.conf.json
└─ Cargo.toml
```

## 数据目录

默认使用 `%LOCALAPPDATA%\QYFont`：

- `catalog.json`：字体资料库
- `fonts\`：由 QY Font 保管的导入字体副本
- `licenses\`：授权书/许可证附件
- `market\`：市场下载缓存与刷新后的 Google Fonts 目录

可通过环境变量 `QYFONT_DATA_DIR` 指定其他数据目录。

## 第三方组件

字体市场目录与下载来源仅使用 Google Fonts、霞鹜（LXGW）官方 GitHub 源、Fontsource 公共元数据；字体安装和 Adobe 联动使用本机 PowerShell / COM，不需要管理员权限。

## 说明

- 扫描或安装字体不等于取得商用授权，商业使用前请核实字体许可。
- Adobe 联动目前面向 Windows 单个活动文字图层/独立文字对象，不支持局部文字选区、串接文本框或已转曲文字。
- 仓库中不包含用户字体资料库或字体二进制文件。

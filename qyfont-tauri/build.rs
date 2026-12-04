// QY Font · Tauri 2 构建脚本
//
// GNU 工具链（x86_64-pc-windows-gnu）下有一个已知问题：
// embed-resource / tauri-winres 调用 windres 时会执行
//   windres --include-dir "<OUT_DIR>"
// 而 windres 把带空格的 OUT_DIR 交给 cc1 时没有加引号，导致
//   cc1.exe: fatal error: Font\qyfont-tauri\...: No such file or directory
// 只要项目路径含空格（本机路径是 “QY Font”）就会失败。
//
// 处理方式：
//   1. 正常调用 tauri-build；若它仅在 Windows 资源编译（windres）阶段失败，
//      忽略该失败（ACL / capabilities / cfg / 资源拷贝等此前的步骤已经完成）。
//   2. 自己用 windres 直接编译一份图标 + 版本信息资源（不带 --include-dir，
//      因此不受空格影响），再交给链接器。
//
// MSVC 工具链或路径不含空格时仍走 tauri-build 的默认流程。

use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::process::Command;

fn main() {
    println!("cargo:rerun-if-changed=tauri.conf.json");
    println!("cargo:rerun-if-changed=ui/icon.ico");

    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let target_env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    let out_dir = std::env::var("OUT_DIR").unwrap_or_default();

    let gnu_with_space = target_os == "windows"
        && target_env == "gnu"
        && out_dir.contains(' ');

    if gnu_with_space {
        run_tauri_build_tolerating_winres();
        write_windows_resource();
    } else {
        tauri_build::build();
    }
}

fn run_tauri_build_tolerating_winres() {
    let previous_hook = std::panic::take_hook();
    // tauri-winres 内部对 embed-resource 的返回结果 unwrap；失败时会 panic。
    // 这里静音 panic 输出，稍后以 cargo:warning 的形式说明。
    std::panic::set_hook(Box::new(|_| {}));
    let result = catch_unwind(AssertUnwindSafe(|| {
        tauri_build::try_build(tauri_build::Attributes::default())
    }));
    std::panic::set_hook(previous_hook);

    match result {
        Ok(Ok(())) => {}
        Ok(Err(error)) => {
            let message = format!("{error:#}");
            if is_winres_error(&message) {
                println!(
                    "cargo:warning=tauri-build 的 Windows 资源步骤已跳过（windres 路径含空格）；将使用自定义资源。"
                );
            } else {
                panic!("tauri-build failed: {message}");
            }
        }
        Err(payload) => {
            let message = panic_message(&payload);
            if is_winres_error(&message) {
                println!(
                    "cargo:warning=tauri-build 的 Windows 资源步骤已跳过（windres 路径含空格）；将使用自定义资源。"
                );
            } else {
                std::panic::resume_unwind(payload);
            }
        }
    }
}

fn is_winres_error(message: &str) -> bool {
    message.contains("windres")
        || message.contains("Windows Resource")
        || message.contains("resource.rc")
        || message.contains("embed-resource")
}

fn panic_message(payload: &Box<dyn std::any::Any + Send>) -> String {
    if let Some(text) = payload.downcast_ref::<&str>() {
        (*text).to_string()
    } else if let Some(text) = payload.downcast_ref::<String>() {
        text.clone()
    } else {
        String::new()
    }
}

/// 直接用 windres 编译图标和版本信息。
/// 参数中不出现 `--include-dir`，避免 windres 的引号缺陷。
fn write_windows_resource() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    let Ok(out_dir) = std::env::var("OUT_DIR") else {
        return;
    };
    let Some(windres) = find_tool("windres.exe").or_else(|| find_tool("windres")) else {
        println!("cargo:warning=未找到 windres，跳过图标/版本资源");
        return;
    };

    let manifest_dir = std::env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".into());
    let icon = Path::new(&manifest_dir).join("ui").join("icon.ico");
    if !icon.is_file() {
        println!("cargo:warning=未找到 ui/icon.ico，跳过图标/版本资源");
        return;
    }

    let out = PathBuf::from(&out_dir);
    let rc_path = out.join("qyfont-resource.rc");
    let obj_path = out.join("qyfont-resource.o");
    let icon = icon.display().to_string().replace('\\', "/");
    let rc = format!(
        r#"#pragma code_page(65001)
1 VERSIONINFO
FILETYPE 0x1
FILESUBTYPE 0x0
FILEFLAGSMASK 0x3f
FILEFLAGS 0x0
FILEVERSION 2, 0, 0, 0
PRODUCTVERSION 2, 0, 0, 0
FILEOS 0x40004
{{
BLOCK "StringFileInfo"
{{
BLOCK "080404b0"
{{
VALUE "FileDescription", "QY Font · 我的本地字体库"
VALUE "FileVersion", "2.0.0"
VALUE "LegalCopyright", "Copyright © 2026 QY Font"
VALUE "ProductVersion", "2.0.0"
VALUE "ProductName", "QY Font"
}}
}}
BLOCK "VarFileInfo" {{
VALUE "Translation", 0x804, 0x04b0
}}
}}
1 ICON "{icon}"
"#
    );
    if std::fs::write(&rc_path, rc).is_err() {
        println!("cargo:warning=写入资源脚本失败，跳过图标/版本资源");
        return;
    }

    let status = Command::new(&windres)
        .arg("--input")
        .arg(&rc_path)
        .arg("--output")
        .arg(&obj_path)
        .arg("--output-format=coff")
        .arg("-c")
        .arg("65001")
        .status();
    if !matches!(status, Ok(s) if s.success()) {
        println!("cargo:warning=windres 编译资源失败，跳过图标/版本资源");
        return;
    }
    // 直接交给链接器；静态库会因没有引用符号而被丢弃。
    println!("cargo:rustc-link-arg={}", obj_path.display());
}

/// 在 PATH 与常见 MinGW/WinGet 安装位置中查找工具。
fn find_tool(name: &str) -> Option<PathBuf> {
    if let Ok(value) = std::env::var(name.to_ascii_uppercase()) {
        let path = PathBuf::from(value);
        if path.is_file() {
            return Some(path);
        }
    }
    if Command::new(name).arg("--version").output().is_ok() {
        return Some(PathBuf::from(name));
    }
    let mut roots = Vec::new();
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        roots.push(
            Path::new(&local)
                .join("Microsoft")
                .join("WinGet")
                .join("Packages"),
        );
    }
    roots.push(PathBuf::from(r"C:\msys64\ucrt64\bin"));
    roots.push(PathBuf::from(r"C:\msys64\mingw64\bin"));
    roots.push(PathBuf::from(r"C:\mingw64\bin"));
    roots.push(PathBuf::from(r"C:\Program Files\mingw64\bin"));
    for root in roots {
        if let Ok(entries) = std::fs::read_dir(&root) {
            for entry in entries.flatten() {
                let candidate = entry.path().join("mingw64").join("bin").join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
        let direct = root.join(name);
        if direct.is_file() {
            return Some(direct);
        }
    }
    None
}

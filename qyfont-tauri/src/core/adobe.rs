//! Photoshop / Illustrator 联动桥接。
//!
//! 复用 Electron 版随包的 PowerShell COM 运行器与 ExtendScript：
//! 脚本在编译期通过 `include_str!` 嵌入二进制，首次调用时写到
//! `%TEMP%\qyfont-native\`，随后用一次性 PowerShell 进程执行。
//! 运行器仍然从 stdin 读取一行 JSON 请求，并把结果 JSON 写到 stdout。

use serde_json::{json, Map, Value};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// 普通状态 / 换字请求的超时时间。
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(20);
/// 启动 Photoshop / Illustrator 可能较慢，单独放宽。
const LAUNCH_TIMEOUT: Duration = Duration::from_secs(60);
/// 与 Electron 版一致，避免异常脚本占满内存。
const MAX_OUTPUT: usize = 2 * 1024 * 1024;
const REQUEST_MARKER: &str = "__QYFONT_REQUEST__";
/// CREATE_NO_WINDOW，避免弹出 PowerShell 控制台窗口。
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const PHOTOSHOP_RUNNER: &str = include_str!("../../assets/photoshop-runner.ps1");
const ILLUSTRATOR_RUNNER: &str = include_str!("../../assets/illustrator-runner.ps1");
const PHOTOSHOP_SCRIPT: &str = include_str!("../../assets/photoshop-script.jsx");
const ILLUSTRATOR_SCRIPT: &str = include_str!("../../assets/illustrator-script.jsx");

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum AdobeApp {
    Photoshop,
    Illustrator,
}

impl AdobeApp {
    pub const fn label(self) -> &'static str {
        match self {
            Self::Photoshop => "Photoshop",
            Self::Illustrator => "Illustrator",
        }
    }

    pub const fn short(self) -> &'static str {
        match self {
            Self::Photoshop => "PS",
            Self::Illustrator => "AI",
        }
    }

    const fn runner_file(self) -> &'static str {
        match self {
            Self::Photoshop => "photoshop-runner.ps1",
            Self::Illustrator => "illustrator-runner.ps1",
        }
    }

    const fn template(self) -> &'static str {
        match self {
            Self::Photoshop => PHOTOSHOP_SCRIPT,
            Self::Illustrator => ILLUSTRATOR_SCRIPT,
        }
    }
}

/// 当前活动文档 / 图层的身份信息。
///
/// Photoshop 使用 `document_id` + `layer_id`（数字字符串），
/// Illustrator 使用 `document_id` + `item_id`。
/// 可通过 [`AdobeTarget::to_target_js`] 生成 `apply` 所需的 `target_js`。
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AdobeTarget {
    pub document_id: String,
    pub layer_id: String,
    pub item_id: String,
}

impl AdobeTarget {
    pub fn photoshop(document_id: i64, layer_id: i64) -> Self {
        Self {
            document_id: document_id.to_string(),
            layer_id: layer_id.to_string(),
            item_id: String::new(),
        }
    }

    pub fn illustrator(document_id: impl Into<String>, item_id: impl Into<String>) -> Self {
        Self {
            document_id: document_id.into(),
            layer_id: String::new(),
            item_id: item_id.into(),
        }
    }

    /// 生成 `apply` 的 `target_js` 参数（JSON 对象文本）。
    pub fn to_target_js(&self) -> String {
        let mut map = Map::new();
        if !self.layer_id.trim().is_empty() {
            // Photoshop 的文档 / 图层 id 在 ExtendScript 中必须是整数。
            if let Ok(value) = self.document_id.trim().parse::<i64>() {
                map.insert("documentId".into(), json!(value));
            }
            if let Ok(value) = self.layer_id.trim().parse::<i64>() {
                map.insert("layerId".into(), json!(value));
            }
        } else {
            if !self.document_id.is_empty() {
                map.insert("documentId".into(), Value::String(self.document_id.clone()));
            }
            if !self.item_id.is_empty() {
                map.insert("itemId".into(), Value::String(self.item_id.clone()));
            }
        }
        Value::Object(map).to_string()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct AdobeStatus {
    pub running: bool,
    pub connected: bool,
    pub document: String,
    pub target_label: String,
    pub message: String,
    /// 应用版本号（脚本能读取时）。
    pub version: String,
    /// ExtendScript 返回的状态码，例如 `no-document`、`not-text`。
    pub code: String,
    /// 当前目标是否可以直接换字。
    pub can_apply: bool,
    /// 供 [`AdobeStatus::target`] 组装 `apply` 目标。
    pub document_id: String,
    /// Photoshop 为图层 id，Illustrator 为文字对象 id。
    pub target_id: String,
}

impl AdobeStatus {
    /// 从状态中取出可用于 `apply` 的目标。
    pub fn target(&self, app: AdobeApp) -> Option<AdobeTarget> {
        if self.document_id.is_empty() || self.target_id.is_empty() {
            return None;
        }
        match app {
            AdobeApp::Photoshop => Some(AdobeTarget::photoshop(
                self.document_id.parse().ok()?,
                self.target_id.parse().ok()?,
            )),
            AdobeApp::Illustrator => Some(AdobeTarget::illustrator(
                self.document_id.clone(),
                self.target_id.clone(),
            )),
        }
    }
}

/// 检测当前应用与活动目标。应用未启动时返回 `Ok`，其中
/// `running` / `connected` 为 `false`，`message` 为中文提示。
pub fn status(app: AdobeApp) -> Result<AdobeStatus, String> {
    let result = request(
        app,
        json!({ "operation": "status" }),
        false,
        DEFAULT_TIMEOUT,
    )?;
    Ok(status_from_result(app, &result))
}

/// 对整个活动文字图层 / 文字对象换字。
///
/// `target_js` 是 JSON 对象文本：
/// - Photoshop：`{"documentId":123,"layerId":456}`（数字或数字字符串）
/// - Illustrator：`{"documentId":"...","itemId":"..."}`（非空字符串）
///
/// 可由 [`AdobeStatus::target`] + [`AdobeTarget::to_target_js`] 生成。
pub fn apply(
    app: AdobeApp,
    postscript: &str,
    target_js: &str,
    return_focus: bool,
) -> Result<(), String> {
    let payload = apply_payload(app, postscript, target_js, return_focus)?;
    let result = request(app, payload, false, DEFAULT_TIMEOUT)?;
    if is_ok(&result) {
        Ok(())
    } else {
        Err(bridge_message(app, &result))
    }
}

/// 启动应用（已启动时将其带到前台），不修改任何文档。
pub fn launch(app: AdobeApp) -> Result<(), String> {
    let result = request(
        app,
        json!({ "operation": "status" }),
        true,
        LAUNCH_TIMEOUT,
    )?;
    if is_ok(&result) {
        Ok(())
    } else {
        Err(bridge_message(app, &result))
    }
}

fn apply_payload(
    app: AdobeApp,
    postscript: &str,
    target_js: &str,
    return_focus: bool,
) -> Result<Value, String> {
    let postscript = checked_postscript(postscript)?;
    let target = parse_target(target_js)?;

    let mut payload = Map::new();
    payload.insert("operation".into(), Value::String("apply".into()));
    payload.insert("postscript".into(), Value::String(postscript));

    match app {
        AdobeApp::Photoshop => {
            let document_id = target_integer(&target, "documentId", app)?;
            let layer_id = target_integer(&target, "layerId", app)?;
            payload.insert("documentId".into(), json!(document_id));
            payload.insert("layerId".into(), json!(layer_id));
        }
        AdobeApp::Illustrator => {
            let document_id = target_text(&target, "documentId", 100, app)?;
            let item_id = target_text(&target, "itemId", 100, app)?;
            payload.insert("documentId".into(), Value::String(document_id));
            payload.insert("itemId".into(), Value::String(item_id));
        }
    }

    payload.insert("returnFocus".into(), Value::Bool(return_focus));
    Ok(Value::Object(payload))
}

fn checked_postscript(value: &str) -> Result<String, String> {
    if value.trim().is_empty() {
        return Err("字体名称不能为空。".into());
    }
    if value.encode_utf16().count() > 256 {
        return Err("字体名称过长，最多支持 256 个字符。".into());
    }
    if has_control(value) {
        return Err("字体名称包含无效的控制字符。".into());
    }
    Ok(value.to_owned())
}

fn parse_target(text: &str) -> Result<Map<String, Value>, String> {
    let text = text.trim();
    if text.is_empty() {
        return Err("目标信息为空，请重新选择文字图层或文字对象。".into());
    }

    // 兼容 `{"documentId":...}` 与 `"documentId":...` 两种写法。
    let wrapped;
    let json_text = if text.starts_with('{') && text.ends_with('}') {
        text
    } else {
        wrapped = format!("{{{text}}}");
        wrapped.as_str()
    };

    match serde_json::from_str::<Value>(json_text) {
        Ok(Value::Object(map)) => Ok(map),
        _ => Err("目标信息格式无效，请重新选择文字图层或文字对象。".into()),
    }
}

fn target_integer(
    target: &Map<String, Value>,
    key: &str,
    app: AdobeApp,
) -> Result<i64, String> {
    let value = target
        .get(key)
        .ok_or_else(|| format!("{} 目标信息缺少 {key}，请重新连接。", app.label()))?;

    let number = match value {
        Value::Number(number) => number
            .as_i64()
            .or_else(|| number.as_u64().and_then(|value| i64::try_from(value).ok())),
        // AdobeTarget 用字符串保存 id，这里接受纯数字字符串。
        Value::String(value) => value.trim().parse::<i64>().ok(),
        _ => None,
    }
    .ok_or_else(|| format!("{} 目标 {key} 必须是整数。", app.label()))?;

    if number < 0 {
        return Err(format!("{} 目标 {key} 不能为负数。", app.label()));
    }
    Ok(number)
}

fn target_text(
    target: &Map<String, Value>,
    key: &str,
    max_chars: usize,
    app: AdobeApp,
) -> Result<String, String> {
    let value = target
        .get(key)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("{} 目标 {key} 必须是非空字符串。", app.label()))?;

    if value.trim().is_empty() {
        return Err(format!("{} 目标 {key} 不能为空。", app.label()));
    }
    if value.encode_utf16().count() > max_chars {
        return Err(format!(
            "{} 目标 {key} 过长，最多支持 {max_chars} 个字符。",
            app.label()
        ));
    }
    if has_control(value) {
        return Err(format!("{} 目标 {key} 包含无效的控制字符。", app.label()));
    }
    Ok(value.to_owned())
}

fn has_control(value: &str) -> bool {
    value.chars().any(|ch| (ch as u32) <= 0x1f)
}

fn build_source(app: AdobeApp, payload: &Value) -> Result<String, String> {
    let encoded = serde_json::to_string(payload)
        .map_err(|error| format!("无法生成{}请求：{error}", app.label()))?;
    // ExtendScript 对 U+2028 / U+2029 敏感，按 Electron 版的做法转义。
    let encoded = encoded
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");

    let template = app.template();
    if !template.contains(REQUEST_MARKER) {
        return Err(format!("{}脚本缺少请求占位符。", app.label()));
    }
    Ok(template.replace(REQUEST_MARKER, &encoded))
}

fn request(
    app: AdobeApp,
    payload: Value,
    launch: bool,
    timeout: Duration,
) -> Result<Value, String> {
    let source = build_source(app, &payload)?;
    run_script(app, &source, launch, timeout)
}

fn is_ok(result: &Value) -> bool {
    result.get("ok").and_then(Value::as_bool).unwrap_or(false)
}

fn status_from_result(app: AdobeApp, result: &Value) -> AdobeStatus {
    let ok = is_ok(result);
    let code = string_value(result, "code");
    let connected = ok
        && result
            .get("connected")
            .and_then(Value::as_bool)
            .unwrap_or(true);
    let running = ok || code != "not-running";

    let (document, target_label, document_id, target_id) = match app {
        AdobeApp::Photoshop => (
            string_value(result, "documentName"),
            string_value(result, "layerName"),
            id_text(result.get("documentId")),
            id_text(result.get("layerId")),
        ),
        AdobeApp::Illustrator => (
            string_value(result, "documentName"),
            string_value(result, "itemName"),
            id_text(result.get("documentId")),
            id_text(result.get("itemId")),
        ),
    };

    let message = if ok {
        let message = string_value(result, "message");
        if message.trim().is_empty() {
            format!("已连接{}。", app.label())
        } else {
            message
        }
    } else {
        bridge_message(app, result)
    };

    AdobeStatus {
        running,
        connected,
        document,
        target_label,
        message,
        version: string_value(result, "version"),
        code,
        can_apply: result
            .get("canApply")
            .and_then(Value::as_bool)
            .unwrap_or(false),
        document_id,
        target_id,
    }
}

fn bridge_message(app: AdobeApp, result: &Value) -> String {
    let code = result.get("code").and_then(Value::as_str).unwrap_or("");
    match code {
        "not-running" => format!(
            "{}未启动。请打开{}后重新连接。",
            app.short(),
            app.label()
        ),
        "automation-error" => format!(
            "{}没有接受脚本请求。请完成{}中的对话框或操作，再重试。",
            app.short(),
            app.label()
        ),
        _ => {
            let message = result
                .get("message")
                .and_then(Value::as_str)
                .unwrap_or("")
                .trim();
            if message.is_empty() {
                format!("{}换字未完成。", app.short())
            } else {
                message.to_owned()
            }
        }
    }
}

fn string_value(value: &Value, key: &str) -> String {
    match value.get(key) {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number.to_string(),
        _ => String::new(),
    }
}

fn id_text(value: Option<&Value>) -> String {
    match value {
        Some(Value::String(text)) => text.clone(),
        Some(Value::Number(number)) => number.to_string(),
        _ => String::new(),
    }
}

/// 解析 stdout 中最后一个 JSON 对象。
fn last_json_object(text: &str) -> Option<Value> {
    for line in text.lines().rev() {
        let line = line.trim().trim_start_matches('\u{feff}').trim();
        if line.is_empty() {
            continue;
        }
        if let Ok(value) = serde_json::from_str::<Value>(line) {
            if value.is_object() {
                return Some(value);
            }
        }
    }

    // 兜底：输出前可能混有警告文本，或 JSON 跨行。从后往前尝试 `{`。
    for (index, _) in text.match_indices('{').rev().take(64) {
        let candidate = text[index..].trim();
        if let Ok(value) = serde_json::from_str::<Value>(candidate) {
            if value.is_object() {
                return Some(value);
            }
        }
    }
    None
}

struct Scripts {
    dir: PathBuf,
}

impl Scripts {
    fn runner(&self, app: AdobeApp) -> PathBuf {
        self.dir.join(app.runner_file())
    }
}

static SCRIPTS: OnceLock<Scripts> = OnceLock::new();

fn scripts() -> Result<&'static Scripts, String> {
    if let Some(scripts) = SCRIPTS.get() {
        return Ok(scripts);
    }
    // 多个线程同时首次调用时允许重复写入同样的内容，最终只保留一份。
    let created = init_scripts()?;
    let _ = SCRIPTS.set(created);
    SCRIPTS
        .get()
        .ok_or_else(|| "无法初始化 Photoshop / Illustrator 脚本目录。".to_owned())
}

fn init_scripts() -> Result<Scripts, String> {
    let base = std::env::var_os("TEMP")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dir = base.join("qyfont-native");
    fs::create_dir_all(&dir)
        .map_err(|error| format!("无法创建脚本目录 {}：{error}", dir.display()))?;

    for (name, content) in [
        ("photoshop-runner.ps1", PHOTOSHOP_RUNNER),
        ("illustrator-runner.ps1", ILLUSTRATOR_RUNNER),
        ("photoshop-script.jsx", PHOTOSHOP_SCRIPT),
        ("illustrator-script.jsx", ILLUSTRATOR_SCRIPT),
    ] {
        write_if_changed(&dir.join(name), content)?;
    }
    Ok(Scripts { dir })
}

fn write_if_changed(path: &Path, content: &str) -> Result<(), String> {
    if fs::read(path)
        .map(|existing| existing == content.as_bytes())
        .unwrap_or(false)
    {
        return Ok(());
    }
    fs::write(path, content.as_bytes())
        .map_err(|error| format!("无法写入脚本 {}：{error}", path.display()))
}

#[cfg(windows)]
fn run_script(
    app: AdobeApp,
    source: &str,
    launch: bool,
    timeout: Duration,
) -> Result<Value, String> {
    let scripts = scripts()?;
    let runner = scripts.runner(app);
    if !runner.is_file() {
        return Err(format!(
            "{}脚本文件不可用：{}",
            app.label(),
            runner.display()
        ));
    }

    let line = serde_json::to_string(&json!({
        "id": 1,
        "source": source,
        "launch": launch,
    }))
    .map_err(|error| format!("无法生成{}请求：{error}", app.label()))?;

    let mut command = Command::new(powershell_exe());
    command
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&runner)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW);

    let mut child = command.spawn().map_err(|error| {
        format!(
            "无法启动 PowerShell，未能连接{}：{error}",
            app.label()
        )
    })?;

    let mut stdin = match child.stdin.take() {
        Some(stdin) => stdin,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("无法向 PowerShell 发送{}请求。", app.label()));
        }
    };
    // 独立线程写入，避免 PowerShell 启动较慢时写满管道、阻塞超时检测。
    let write_thread = std::thread::spawn(move || -> std::io::Result<()> {
        stdin.write_all(line.as_bytes())?;
        stdin.write_all(b"\n")?;
        stdin.flush()
    });

    let stdout_pipe = match child.stdout.take() {
        Some(pipe) => pipe,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("无法读取{}返回结果。", app.label()));
        }
    };
    let stderr_pipe = match child.stderr.take() {
        Some(pipe) => pipe,
        None => {
            let _ = child.kill();
            let _ = child.wait();
            return Err(format!("无法读取{}返回结果。", app.label()));
        }
    };

    let stdout_thread = std::thread::spawn(move || read_capped(stdout_pipe));
    let stderr_thread = std::thread::spawn(move || read_capped(stderr_pipe));

    let deadline = Instant::now() + timeout;
    let timed_out = loop {
        match child.try_wait() {
            Ok(Some(_)) => break false,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    break true;
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("等待{}响应时出错：{error}", app.label()));
            }
        }
    };

    if timed_out {
        return Err(format!(
            "{}未在 {} 秒内回应。请先检查应用中的实际结果，再重试；本次不会自动重复换字。",
            app.short(),
            timeout.as_secs()
        ));
    }

    let write_result = write_thread
        .join()
        .map_err(|_| format!("向 PowerShell 写入{}请求时线程异常。", app.label()))?;
    if let Err(error) = write_result {
        return Err(format!(
            "无法向 PowerShell 发送{}请求：{error}",
            app.label()
        ));
    }

    let stdout = stdout_thread.join().unwrap_or_default();
    let stderr = stderr_thread.join().unwrap_or_default();

    if stdout.len() > MAX_OUTPUT || stderr.len() > MAX_OUTPUT {
        return Err(format!("{}返回的数据过大。", app.label()));
    }

    let stdout = String::from_utf8_lossy(&stdout);
    let response = last_json_object(&stdout).ok_or_else(|| {
        let detail = stderr_snippet(&stderr);
        if detail.is_empty() {
            format!("无法读取{}返回结果。", app.label())
        } else {
            format!("无法读取{}返回结果。PowerShell：{detail}", app.label())
        }
    })?;

    match response.get("result") {
        Some(result @ Value::Object(_)) => Ok(result.clone()),
        _ => Err(format!("无法读取{}返回结果。", app.label())),
    }
}

#[cfg(not(windows))]
fn run_script(
    app: AdobeApp,
    _source: &str,
    _launch: bool,
    _timeout: Duration,
) -> Result<Value, String> {
    Err(format!("{}联动仅支持 Windows。", app.label()))
}

#[cfg(windows)]
fn powershell_exe() -> PathBuf {
    let root = std::env::var_os("SystemRoot")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));
    let candidate = root.join(r"System32\WindowsPowerShell\v1.0\powershell.exe");
    if candidate.is_file() {
        candidate
    } else {
        PathBuf::from("powershell.exe")
    }
}

fn read_capped<R: Read>(reader: R) -> Vec<u8> {
    let mut buffer = Vec::new();
    // 多读 1 字节以便在调用方判断是否超限。
    let mut limited = reader.take(MAX_OUTPUT as u64 + 1);
    let _ = limited.read_to_end(&mut buffer);
    buffer
}

fn stderr_snippet(bytes: &[u8]) -> String {
    let text = String::from_utf8_lossy(bytes);
    let text = text.trim();
    let mut snippet: String = text.chars().take(240).collect();
    if text.chars().count() > 240 {
        snippet.push('…');
    }
    snippet
}

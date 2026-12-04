//! 用 fontdue 把字体文件中的文字渲染成 RGBA 图片，供字体卡片和详情预览。
use crate::core::model::FontFile;
use fontdue::Font;
use std::fs;

pub struct PreviewImage {
    pub width: usize,
    pub height: usize,
    pub pixels: Vec<u8>,
}

/// 渲染一段文字。max_width 为像素宽度（按 1x 计算）。
pub fn render(
    file: &FontFile,
    text: &str,
    px: f32,
    max_width: f32,
    color: [u8; 4],
) -> Result<PreviewImage, String> {
    let font = load_font(&file.path, file.face, px)?;
    let fallback = load_fallback_font();
    render_loaded(&font, fallback.as_ref(), text, px, max_width, color)
}

pub fn load_font(path: &str, face: u32, px: f32) -> Result<Font, String> {
    let bytes = fs::read(path).map_err(|e| format!("读取字体失败：{e}"))?;
    let settings = fontdue::FontSettings {
        collection_index: face,
        scale: px,
        ..Default::default()
    };
    Font::from_bytes(bytes, settings).map_err(|e| format!("无法解析字体：{e}"))
}

pub fn load_fallback_font() -> Option<Font> {
    fallback_font(16.0)
}

pub fn render_loaded(
    font: &Font,
    fallback: Option<&Font>,
    text: &str,
    px: f32,
    max_width: f32,
    color: [u8; 4],
) -> Result<PreviewImage, String> {
    render_with(font, fallback, text, px, max_width, color)
}

fn fallback_font(px: f32) -> Option<Font> {
    let path = PathCandidates::find()?;
    let bytes = fs::read(path).ok()?;
    Font::from_bytes(
        bytes,
        fontdue::FontSettings {
            scale: px,
            ..Default::default()
        },
    )
    .ok()
}

struct PathCandidates;
impl PathCandidates {
    fn find() -> Option<std::path::PathBuf> {
        let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".into());
        for name in ["simhei.ttf", "Deng.ttf", "msyh.ttc", "simkai.ttf"] {
            let p = std::path::Path::new(&windir).join("Fonts").join(name);
            if p.is_file() {
                return Some(p);
            }
        }
        None
    }
}

fn render_with(
    font: &Font,
    fallback: Option<&Font>,
    text: &str,
    px: f32,
    max_width: f32,
    color: [u8; 4],
) -> Result<PreviewImage, String> {
    let line = font
        .horizontal_line_metrics(px)
        .ok_or("字体没有行高信息")?;
    let line_height = (line.ascent - line.descent + line.line_gap).max(px * 0.9);
    let ascent = line.ascent;

    // 排成最多两行，按字符换行。
    let mut lines: Vec<String> = Vec::new();
    let mut current = String::new();
    let mut current_w = 0.0f32;
    let mut any = false;
    for ch in text.chars() {
        if ch == '\n' {
            lines.push(std::mem::take(&mut current));
            current_w = 0.0;
            any = true;
            continue;
        }
        let adv = advance(font, fallback, ch, px);
        if current_w + adv > max_width && !current.is_empty() {
            lines.push(std::mem::take(&mut current));
            current_w = 0.0;
            if lines.len() >= 2 {
                break;
            }
        }
        current.push(ch);
        current_w += adv;
        any = true;
    }
    if !current.is_empty() && lines.len() < 2 {
        lines.push(current);
    }
    if !any {
        lines.push(" ".into());
    }

    let width = max_width.max(1.0) as usize;
    let height = (line_height * lines.len() as f32 + px * 0.35) as usize;
    let mut pixels = vec![0u8; width * height * 4];

    for (li, line_text) in lines.iter().enumerate() {
        let baseline = (ascent + li as f32 * line_height + px * 0.18) as i32;
        let mut pen_x = 0.0f32;
        for ch in line_text.chars() {
            let use_font = if has_glyph(font, ch) {
                font
            } else if fallback.map(|f| has_glyph(f, ch)).unwrap_or(false) {
                fallback.unwrap()
            } else {
                font
            };
            let (metrics, bitmap) = use_font.rasterize(ch, px);
            let gx = pen_x as i32 + metrics.xmin;
            let gy = baseline - metrics.ymin - metrics.height as i32;
            blit(&mut pixels, width, height, gx, gy, metrics.width, metrics.height, &bitmap, color);
            pen_x += metrics.advance_width;
        }
    }
    Ok(PreviewImage {
        width,
        height,
        pixels,
    })
}

fn has_glyph(font: &Font, ch: char) -> bool {
    font.lookup_glyph_index(ch) != 0
}

fn advance(font: &Font, fallback: Option<&Font>, ch: char, px: f32) -> f32 {
    let f = if has_glyph(font, ch) {
        font
    } else if fallback.map(|f| has_glyph(f, ch)).unwrap_or(false) {
        fallback.unwrap()
    } else {
        font
    };
    f.metrics(ch, px).advance_width
}

#[allow(clippy::too_many_arguments)]
fn blit(
    dst: &mut [u8],
    dw: usize,
    dh: usize,
    x: i32,
    y: i32,
    w: usize,
    h: usize,
    src: &[u8],
    color: [u8; 4],
) {
    for row in 0..h {
        let dy = y + row as i32;
        if dy < 0 || dy >= dh as i32 {
            continue;
        }
        for col in 0..w.min(usize::MAX) {
            let dx = x + col as i32;
            if dx < 0 || dx >= dw as i32 {
                continue;
            }
            let alpha = src[row * w + col] as u32;
            if alpha == 0 {
                continue;
            }
            let idx = (dy as usize * dw + dx as usize) * 4;
            let a = alpha * color[3] as u32 / 255;
            let inv = 255 - a;
            for c in 0..3 {
                dst[idx + c] =
                    ((color[c] as u32 * a + dst[idx + c] as u32 * inv) / 255) as u8;
            }
            dst[idx + 3] = (a + dst[idx + 3] as u32 * inv / 255).min(255) as u8;
        }
    }
}

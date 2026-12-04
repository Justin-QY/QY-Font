# QY Font Tauri 后端接线说明

前端使用完整前端副本，通过 `ui/fontdesk-shim.js` 把 `window.fontDesk` 映射为 Tauri 命令：

```js
invoke('fonts_<snake_case>', { args: [...原参数顺序] })
```

后端返回 `Result<T, String>`，`Err` 会直接显示为前端 toast。

## 命令清单

| 命令 | args | 返回 |
|---|---|---|
| `fonts_boot` | `[]` | snapshot |
| `fonts_outline` | `[id,index,sample]` | `{glyphs:[{d,x,y}],width,ascent,descent}` |
| `fonts_update` | `[id,patch]` | 字体对象 |
| `fonts_batch` | `[ids,patch]` | snapshot |
| `fonts_create_collection` | `[name]` | snapshot |
| `fonts_assign_collection` | `[ids,cid,member]` | `{changed,snapshot}` |
| `fonts_create_collection_for_fonts` | `[name,ids]` | `{collection,created,changed,snapshot}` |
| `fonts_rename_collection` | `[id,name]` | snapshot |
| `fonts_delete_collection` | `[id]` | snapshot |
| `fonts_import_fonts` / `fonts_import_folder` | `[]` | `{imported,duplicates,failed,snapshot}` |
| `fonts_import_paths` | `[paths]` | 同上 |
| `fonts_export_fonts` | `[ids]` | `{exported,skipped,failed,directory}` |
| `fonts_backup` | `[]` | 路径或 null |
| `fonts_restore_backup` | `[]` | `{added,total,snapshot}` 或 null |
| `fonts_remove` / `fonts_restore` | `[ids]` | snapshot |
| `fonts_recycle_files` | `[ids]` | `{deleted,failed,snapshot}` 或 null |
| `fonts_reveal` | `[id,index]` | true |
| `fonts_open_font` | `[id,index]` | true |
| `fonts_data_folder` | `[]` | true |
| `fonts_system_fonts` | `[id?]` | true |
| `fonts_attachment` | `[id]` | 更新后的字体对象 |
| `fonts_settings` | `[patch]` | settings 对象 |
| `fonts_scan` | `[]` | `{checked,added,failed,snapshot}` |
| `fonts_market_list` | `[]` | `{items,sources,error?}` |
| `fonts_market_install` | `[id]` | `{installed,snapshot}` |
| `fonts_market_refresh` | `[]` | `{market,total,count}` |
| `fonts_market_homepage` | `[id]` | true |
| `fonts_dock` | `[mode]` | `{enabled,side,collapsed}` |
| `fonts_check_glyphs` | `[jobs,sample]` | `[{status,missing,error}]` |
| `fonts_watch_folders` | `[action,id?,enabled?]` | `{snapshot,result?}` |
| `fonts_photoshop_status` | `[options?]` | Adobe 状态 |
| `fonts_photoshop_apply` | `[fontId,index,target]` | Adobe 状态 + `{changed,layerName}` |
| `fonts_illustrator_status` | `[options?]` | Adobe 状态 |
| `fonts_illustrator_apply` | `[fontId,index,target]` | Adobe 状态 + `{changed,itemName}` |
| `fonts_close_window` | `[action]` | true |
| `fonts_close_window_state` | `[]` | bool |

特殊命令：

- `fonts_path_for_file { name,size,lastModified } -> String`（可返回空串）
- `fonts_dock_interaction { active } -> null`

## snapshot 结构

```json
{
  "fonts": [], "trash": [], "collections": [],
  "settings": {}, "scanning": false, "busy": false,
  "watchedFolders": [], "autoScanOnLaunch": true,
  "dock": {"enabled": true, "side": null, "collapsed": false},
  "root": "...", "warning": "", "version": "2.0.0"
}
```

字体对象直接序列化 `crate::core::model::FontEntry`（camelCase）。设置需包含 `previewText/fontSize/previewMode/view/edgeDock/compareFonts/autoScanOnLaunch/lastSystemScan/lastWatchScan/previewPreset`。

## 事件

`fonts:progress` `{stage,current,total,detail}`
`fonts:libraryChanged` `{snapshot,kind,result?,error?}`
`fonts:dockState` `{enabled,side,collapsed}`
`fonts:closeRequested` 无 payload
`fonts:marketProgress` 与 `fonts:marketCatalogProgress`

## 字体协议

`FontFace` 使用 `qyfont://<id>/<index>`，市场使用 `qyfont-market://<id>`。
Tauri 端注册 `qyfont` 与 `qyfont-market` URI scheme，返回字体文件字节。
如果 Windows 下必须使用 `http://qyfont.localhost/...`，在 shim 中包装 `FontFace` 做 URL 重写，并同步修改 `injectMarketFaces` 生成的 CSS。

## 数据兼容

直接复用 `%LOCALAPPDATA%\QYFont\catalog.json`，通过 `crate::core::library::Library` 读写。

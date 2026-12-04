/*
 * fontdesk-shim.js —— 把 Electron preload 暴露的 window.fontDesk 适配到 Tauri 2。
 *
 * 设计约束（与旧版 Electron preload 对齐）：
 *   - 普通方法：invoke('fonts_<snake_case(方法名)>', { args: [...按原参数顺序] })
 *     后端命令返回 Result<T, String> 的 Ok(T)，Tauri 的 invoke 直接 resolve 成 T。
 *     失败时 invoke reject，这里统一转成 Error(message)，与 preload 的
 *     `if(!result.ok) throw Error(result.error)` 行为一致。
 *   - 事件：监听 'fonts:<事件名>'，回调只收到 payload，返回取消订阅函数。
 *   - pathForFile(file)：保持 Electron 的 **同步返回字符串** 语义（renderer.js
 *     在 map 中没有 await），优先用拖拽事件缓存同步命中；和缓存对不上时，
 *     后台异步调用 fonts_path_for_file 兜底并把结果写入缓存，本次返回 ''。
 *     （返回 Promise 会让 renderer 的 importPaths(paths) 收到 Promise 数组。）
 *   - dockInteraction(active)：fire-and-forget，失败静默。
 *
 * 本文件必须在 renderer.js / close-window.js 之前加载。
 */
(function () {
  'use strict';

  var root = typeof window !== 'undefined' ? window : globalThis;

  /* ------------------------------------------------------------------ *
   * Tauri 环境探测
   * ------------------------------------------------------------------ */

  var tauri = root.__TAURI__ || null;
  var internals = root.__TAURI_INTERNALS__ || null;

  var rawInvoke = null;
  if (tauri && tauri.core && typeof tauri.core.invoke === 'function') {
    rawInvoke = tauri.core.invoke.bind(tauri.core);
  } else if (internals && typeof internals.invoke === 'function') {
    // 没有开启 withGlobalTauri 时 __TAURI__ 不存在，但 internals 一定在。
    rawInvoke = internals.invoke.bind(internals);
  }

  var rawListen = tauri && tauri.event && typeof tauri.event.listen === 'function'
    ? tauri.event.listen.bind(tauri.event)
    : null;

  function isTauri() {
    return typeof rawInvoke === 'function';
  }

  /* ------------------------------------------------------------------ *
   * 命令 / 事件命名
   * ------------------------------------------------------------------ */

  var COMMAND_PREFIX = 'fonts_';
  var EVENT_PREFIX = 'fonts:';

  // createCollectionForFonts -> create_collection_for_fonts
  function snakeCase(name) {
    return String(name).replace(/[A-Z]/g, function (ch) { return '_' + ch.toLowerCase(); });
  }

  function commandFor(method) {
    return COMMAND_PREFIX + snakeCase(method);
  }

  function eventFor(name) {
    return EVENT_PREFIX + name;
  }

  function missingTauriError(method) {
    return new Error(
      'fontDesk: 当前不在 Tauri 窗口中（window.__TAURI__ / __TAURI_INTERNALS__ 不可用），' +
      '无法调用后端命令 ' + commandFor(method) + '。请用 Tauri 启动界面，' +
      '并在 tauri.conf.json 中开启 app.withGlobalTauri = true。'
    );
  }

  function normalizeError(error, method) {
    if (error instanceof Error) return error;
    if (typeof error === 'string' && error) return new Error(error);
    if (error && typeof error.message === 'string' && error.message) return new Error(error.message);
    return new Error('fontDesk: 调用 ' + commandFor(method) + ' 失败');
  }

  /* ------------------------------------------------------------------ *
   * 普通方法
   * ------------------------------------------------------------------ */

  function call(method, args) {
    if (!isTauri()) return Promise.reject(missingTauriError(method));
    return Promise.resolve()
      .then(function () { return rawInvoke(commandFor(method), { args: args }); })
      .catch(function (error) { throw normalizeError(error, method); });
  }

  // 与旧版 Electron preload 的 methods 数组保持一致。
  var METHODS = [
    'boot',
    'outline',
    'update',
    'batch',
    'createCollection',
    'assignCollection',
    'createCollectionForFonts',
    'renameCollection',
    'deleteCollection',
    'importFonts',
    'importFolder',
    'importPaths',
    'exportFonts',
    'backup',
    'restoreBackup',
    'remove',
    'restore',
    'recycleFiles',
    'reveal',
    'openFont',
    'dataFolder',
    'systemFonts',
    'attachment',
    'settings',
    'scan',
    'marketList',
    'marketInstall',
    'marketRefresh',
    'marketHomepage',
    'dock',
    'checkGlyphs',
    'watchFolders',
    'photoshopStatus',
    'photoshopApply',
    'illustratorStatus',
    'illustratorApply',
    'closeWindow',
    'closeWindowState'
  ];

  var api = {};

  METHODS.forEach(function (method) {
    // 保留 Electron 的 "...args" 透传：watchFolders('add') 只传一个参数，
    // 后端对应 Option 参数就应该是 None，而不是收到 undefined / null。
    api[method] = function () {
      var args = Array.prototype.slice.call(arguments);
      return call(method, args);
    };
  });

  /* ------------------------------------------------------------------ *
   * 事件
   * ------------------------------------------------------------------ */

  function subscribe(eventName, callback, methodName) {
    if (typeof callback !== 'function') {
      throw new TypeError('fontDesk.' + methodName + ': 回调必须是函数');
    }
    if (!rawListen) {
      console.warn(
        '[fontDesk] 无法监听 ' + eventFor(eventName) +
        '：window.__TAURI__.event.listen 不可用（请开启 withGlobalTauri）。'
      );
      return function () {};
    }

    var unlisten = null;
    var cancelled = false;

    rawListen(eventFor(eventName), function (event) {
      // Tauri 的 listen 回调是 Event<T>，业务只需要 payload。
      var payload = event && Object.prototype.hasOwnProperty.call(event, 'payload')
        ? event.payload
        : event;
      try {
        callback(payload);
      } catch (error) {
        console.error('[fontDesk] ' + eventFor(eventName) + ' 回调异常：', error);
      }
    }).then(function (stop) {
      if (cancelled) {
        // 订阅还没建立就取消了，补一次取消，避免泄漏监听。
        try { stop(); } catch (error) { /* noop */ }
      } else {
        unlisten = stop;
      }
    }).catch(function (error) {
      console.error('[fontDesk] 监听 ' + eventFor(eventName) + ' 失败：', error);
    });

    return function unsubscribe() {
      cancelled = true;
      if (unlisten) {
        try { unlisten(); } catch (error) { /* noop */ }
        unlisten = null;
      }
    };
  }

  api.onProgress = function (callback) {
    return subscribe('progress', callback, 'onProgress');
  };
  api.onDockState = function (callback) {
    return subscribe('dockState', callback, 'onDockState');
  };
  api.onLibraryChanged = function (callback) {
    return subscribe('libraryChanged', callback, 'onLibraryChanged');
  };
  api.onMarketProgress = function (callback) {
    return subscribe('marketProgress', callback, 'onMarketProgress');
  };
  api.onMarketCatalogProgress = function (callback) {
    return subscribe('marketCatalogProgress', callback, 'onMarketCatalogProgress');
  };
  api.onCloseRequested = function (callback) {
    return subscribe('closeRequested', callback, 'onCloseRequested');
  };

  /* ------------------------------------------------------------------ *
   * pathForFile —— 拖拽路径缓存 + 同步返回
   * ------------------------------------------------------------------ */

  var MAX_CACHE = 256;
  var dragPaths = [];            // [{ path, name, at }]，按最近使用排序
  var resolved = Object.create(null); // 签名 -> 路径（来自 invoke 兜底或拖拽配对）

  function baseName(path) {
    var parts = String(path).split(/[\\/]/);
    return parts[parts.length - 1] || '';
  }

  function signatureOf(file) {
    return String(file && file.name || '') + '\u0000' +
      String(Number(file && file.size) || 0) + '\u0000' +
      String(Number(file && file.lastModified) || 0);
  }

  function rememberSignature(signature, path) {
    if (!signature || !path) return;
    if (!(signature in resolved)) {
      var keys = Object.keys(resolved);
      if (keys.length >= MAX_CACHE) delete resolved[keys[0]];
    }
    resolved[signature] = path;
  }

  function rememberPath(path) {
    if (typeof path !== 'string') return;
    var value = path.trim();
    if (!value) return;
    var name = baseName(value);
    for (var i = dragPaths.length - 1; i >= 0; i -= 1) {
      if (dragPaths[i].path === value) dragPaths.splice(i, 1);
    }
    dragPaths.push({ path: value, name: name, at: Date.now() });
    if (dragPaths.length > MAX_CACHE) dragPaths.shift();
  }

  function rememberPaths(paths) {
    if (!Array.isArray(paths)) return;
    paths.forEach(rememberPath);
  }

  // 最近拖入的同名路径优先（同一次拖拽里后出现的覆盖先出现的）。
  function cacheMatch(file) {
    var name = String(file && file.name || '').toLowerCase();
    if (!name) return '';
    var found = '';
    for (var i = 0; i < dragPaths.length; i += 1) {
      if (dragPaths[i].name.toLowerCase() === name) found = dragPaths[i].path;
    }
    return found;
  }

  // 后台兜底：结果写进缓存，下次同一个文件（同名/同大小/同修改时间）就能同步命中。
  // 注意：这里刻意不返回 Promise —— renderer.js 的
  // `[...files].map(f => api.pathForFile(f))` 依赖同步字符串。
  function resolveInBackground(file, signature) {
    if (!isTauri() || !file) return;
    rawInvoke('fonts_path_for_file', {
      name: String(file.name || ''),
      size: Number(file.size) || 0,
      lastModified: Number(file.lastModified) || 0
    }).then(function (path) {
      if (typeof path === 'string' && path) {
        rememberPath(path);
        rememberSignature(signature, path);
      }
    }).catch(function (error) {
      console.warn('[fontDesk] fonts_path_for_file 兜底失败：', normalizeError(error, 'pathForFile'));
    });
  }

  api.pathForFile = function (file) {
    if (!file) return '';
    var signature = signatureOf(file);

    // 1) 之前已经解析过的精确签名（最可靠）。
    if (signature in resolved) return resolved[signature];

    // 2) 拖拽事件缓存，按文件名匹配。
    var cached = cacheMatch(file);
    if (cached) {
      rememberSignature(signature, cached);
      return cached;
    }

    // 3) 缓存未命中：后台兜底解析，本次保持 Electron 的同步语义返回 ''。
    resolveInBackground(file, signature);
    return '';
  };

  // Tauri 原生拖拽事件：把绝对路径提前缓存起来，供 pathForFile 同步命中。
  var lastDropPaths = null;
  var lastDropFiles = null;

  function handleDragPayload(payload) {
    if (!payload || typeof payload !== 'object') return;
    if (Array.isArray(payload.paths)) {
      rememberPaths(payload.paths);
      if (payload.type === 'drop' || payload.type === 'enter' || !payload.type) {
        lastDropPaths = payload.paths.slice();
      }
      // Tauri 会拦截原生文件拖放，DOM drop 不会触发；直接把路径交给 renderer。
      if (payload.type === 'drop' && root.dispatchEvent && typeof root.CustomEvent === 'function') {
        root.dispatchEvent(new root.CustomEvent('qyfont-drop-paths', { detail: payload.paths.slice() }));
      }
    }
  }

  function setupDragDrop() {
    var webview = tauri && tauri.webview && typeof tauri.webview.getCurrentWebview === 'function'
      ? tauri.webview.getCurrentWebview()
      : null;

    if (webview && typeof webview.onDragDropEvent === 'function') {
      webview.onDragDropEvent(function (event) {
        handleDragPayload(event && event.payload ? event.payload : event);
      }).catch(function (error) {
        console.warn('[fontDesk] onDragDropEvent 监听失败：', error);
      });
      return;
    }

    // 兜底：直接监听 Tauri 的全局拖拽事件。
    if (rawListen) {
      ['tauri://drag-enter', 'tauri://drag-drop'].forEach(function (name) {
        rawListen(name, function (event) { handleDragPayload(event && event.payload); })
          .catch(function (error) {
            console.warn('[fontDesk] 监听 ' + name + ' 失败：', error);
          });
      });
    }
  }

  // DOM drop 在 Tauri 原生 drop 之后触发时，按顺序把 dataTransfer.files 与路径配对，
  // 这样同名/同大小的多个文件也能各自拿到正确路径。
  function bindDomDropCorrelation() {
    if (typeof document === 'undefined' || !document.addEventListener) return;
    document.addEventListener('drop', function (event) {
      try {
        var list = event.dataTransfer && event.dataTransfer.files;
        lastDropFiles = list ? Array.prototype.slice.call(list) : [];
        if (lastDropPaths && lastDropPaths.length === lastDropFiles.length) {
          lastDropFiles.forEach(function (file, index) {
            rememberSignature(signatureOf(file), lastDropPaths[index]);
          });
        }
      } catch (error) { /* noop */ }
    }, true);
  }

  if (isTauri()) {
    setupDragDrop();
  } else {
    console.warn(
      '[fontDesk] 未检测到 Tauri 运行时：window.fontDesk 已挂载，但所有命令都会 reject。' +
      '这通常表示正在浏览器里直接打开 index.html。'
    );
  }
  bindDomDropCorrelation();

  /* ------------------------------------------------------------------ *
   * 窗口停靠交互（fire-and-forget）
   * ------------------------------------------------------------------ */

  api.dockInteraction = function (active) {
    if (!isTauri()) return Promise.resolve();
    return rawInvoke('fonts_dock_interaction', { active: active === true })
      .then(function () { return undefined; })
      .catch(function (error) {
        // preload 里是 ipcRenderer.send（单向），这里也绝不让调用方看到异常。
        console.warn('[fontDesk] fonts_dock_interaction 失败（已忽略）：', normalizeError(error, 'dockInteraction'));
        return undefined;
      });
  };

  /* ------------------------------------------------------------------ *
   * 挂载
   * ------------------------------------------------------------------ */

  root.fontDesk = api;
  root.fontDeskReady = true;

  // 调试辅助：Console 里可以直接查命令名、事件名和拖拽缓存。
  root.__fontDeskShim = {
    isTauri: isTauri,
    commandFor: commandFor,
    eventFor: eventFor,
    draggedPaths: function () { return dragPaths.map(function (item) { return item.path; }); }
  };
})();

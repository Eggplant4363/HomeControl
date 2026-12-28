/* hc-sheet：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 弹层 ---------------- */
  function openSheet(item) {
    S.sheetOpenedAt = Date.now();
    if (item && item.entity) actLog('sheet ' + item.entity);
    S.sheetItem = item;
    S.sheetEntity = item.tile.entity;
    renderSheet();
    freezeGrid(true);
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    var slot = el.sheetInner.querySelector ? el.sheetInner.querySelector('.spark-slot') : null;
    if (slot) loadSpark(slot, slot.getAttribute('data-spark'));
    camBigLoop(!!(el.sheetInner.querySelector && el.sheetInner.querySelector('.cam-big')));
  }

  function renameHtml(tile) {
    return '<div class="sheet-title">重命名</div>' +
      '<div class="rn-row"><input class="rn-in" id="rnIn" type="text" value="' + esc(displayName(tile)) + '"></div>' +
      '<div class="cfg-actions"><button class="btn primary" data-act="rename-save">保存</button>' +
      '<button class="btn" data-act="rename-cancel">取消</button></div>';
  }

  function openRename() {
    var it = S.sheetItem;
    if (!it || !it.tile) return;
    el.sheetInner.innerHTML = renameHtml(it.tile);
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    actLog('rename open ' + it.tile.entity);
  }

  /* 可选的卡片图标集：全部是 ICONS 里给实体卡用的字形（不含音乐/控件图标） */
  var ICON_CHOICES = ['bulb', 'ceiling', 'pendant', 'floorlamp', 'desklamp', 'sconce', 'strip', 'string', 'spot',
    'plug', 'cam', 'snow', 'curtain', 'thermo', 'drop', 'motion', 'smoke',
    'fan', 'sun', 'cloud', 'rain', 'battery', 'bolt', 'gauge', 'door', 'window',
    'pot', 'sofa', 'bed', 'desk', 'shower', 'hanger', 'power', 'moon', 'home'];

  function iconSheetHtml(tile) {
    var cur = (S.icons && S.icons[tile.entity]) || iconFor(tile);
    var cells = '';
    for (var i = 0; i < ICON_CHOICES.length; i++) {
      var k = ICON_CHOICES[i];
      cells += '<button class="ic-cell' + (k === cur ? ' sel' : '') + '" data-act="icon-set:' + k + '" title="' + k + '">' + svg(k) + '</button>';
    }
    return '<div class="sheet-title">卡片图标</div>' +
      '<div class="icon-grid">' + cells + '</div>' +
      '<div class="cfg-actions"><button class="btn" data-act="icon-default">恢复默认</button>' +
      '<button class="btn primary" data-act="icon-done">完成</button></div>';
  }

  function openIconSheet() {
    var it = S.sheetItem;
    if (!it || !it.tile) return;
    S.sheetShow = 'icon';
    el.sheetInner.innerHTML = iconSheetHtml(it.tile);
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    actLog('icon open ' + it.tile.entity);
  }

  function saveRename() {
    var it = S.sheetItem;
    if (!it || !it.tile) return;
    var box = el.sheetInner.querySelector ? el.sheetInner.querySelector('#rnIn') : null;
    var v = box ? String(box.value || '').trim() : '';
    setName(it.tile.entity, v);
    renderGrid(true);
    closeSheet();
    toast(v ? ('已重命名：' + v) : '已恢复默认名称');
  }

  function closeSheet() {
    camBigLoop(false);
    /* 设置页以弹层形式关闭时（无整页视图）也要记下回到主页面 */
    if (S.sheetShow === 'panel') lastPageWrite('main');
    S.sheetItem = null;
    S.sheetEntity = null;
    /* 关闭即作废 markup 缓存：内层稍后会被清空，若不清 S.sheetHtml，
       下次打开同一张卡 renderSheet 会以为「markup 没变」直接跳过，弹层就空了 */
    S.sheetHtml = '';
    el.mask.className = 'mask';
    el.sheet.className = 'sheet';
    /* 弹层关了状态也要清：残留的 sheetShow 会让「点空白收起」的捕获监听
       把下一次打开按钮的点击当空白吞掉 */
    S.sheetShow = null;
    S.pcfgPid = null;
    S.pcfgCard = null;
    /* 关掉时就把内层清空：下次打开只做一次「写入 + 布局」，
       而不是「旧内容先排一遍、新内容再排一遍」 */
    if (el.sheetInner) {
      el.sheetInner.scrollTop = 0;
      setTimeout(function () {
        if (el.sheet && el.sheet.className.indexOf('show') < 0) {
          el.sheetInner.innerHTML = '';
        }
      }, 260);
    }
    document.body.className = '';
    freezeGrid(false);
  }

  function row(k, v) {
    return '<div class="info-row"><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div></div>';
  }

  function plainVal(tile, st, attrs) {
    if (tile.type === 'light') return st === 'on' ? lightPct(attrs) + '%' : '关';
    if (tile.type === 'switch') return st === 'on' ? '开' : '关';
    if (tile.type === 'climate') return st === 'off' ? '关' : fmtTemp(attrs.temperature) + ' °C';
    if (tile.type === 'cover') return Math.round(num(attrs.current_position, 0)) + '%';
    if (binarySensor(tile)) {
      var dc = attrs.device_class;
      if (dc === 'motion' || dc === 'occupancy') return st === 'on' ? '有人' : '无人';
      if (dc === 'smoke') return st === 'on' ? '报警' : '正常';
      return st === 'on' ? '开' : '关';
    }
    return String(st) + (attrs.unit_of_measurement ? ' ' + attrs.unit_of_measurement : '');
  }

  /** 米家式电源钮：灯/开关/温控用一颗圆钮表达开/关（自动化和窗帘不放，语义不同） */
  function powerable(tile) {
    if (tile.type === 'light' || tile.type === 'climate') return true;
    if (tile.type === 'switch') return !isAuto(tile);
    return false;
  }

  /** 自动化：这里只做「执行 / 启用 / 禁用」，不做开关，避免把「禁用自动化」当成关灯 */
  /* 自动化弹层：异步拉 HA logbook，显示最近 5 条触发记录 */
  function loadAutoLog(id) {
    if (!S.backend || !S.backend.rest) return;
    var box = el.sheetInner.querySelector('[data-role="auto-log"]');
    if (!box) return;
    /* HA logbookendpoint 需要起始时间点：/api/logbook/<ISO>?entity=<id> */
    var start = new Date(Date.now() - 7 * 86400000).toISOString().replace(/\.\d{3}Z$/, 'Z');
    S.backend.rest('GET', '/api/logbook/' + start + '?entity=' + encodeURIComponent(id), null, function (ok, code, data) {
      if (!ok || !data || !data.length) { box.innerHTML = row('触发', '暂无记录'); return; }
      var rows = [];
      for (var i = data.length - 1; i >= 0 && rows.length < 5; i--) {
        var e = data[i];
        if (!e) continue;
        var msg = String(e.message || '');
        if (msg.indexOf('rigger') < 0 && msg.indexOf('触发') < 0) continue;
        var when = e.when ? String(e.when).replace('T', ' ').slice(5, 16) : '';
        rows.push(row('触发', when + (msg ? ' · ' + esc(msg) : '')));
      }
      box.innerHTML = rows.length ? rows.join('') : row('触发', '暂无记录');
    });
  }

  function automationSheet(tile, id, st, attrs) {
    var on = st === 'on';
    var last = attrs.last_triggered ? String(attrs.last_triggered).replace('T', ' ').slice(0, 16) : '从未';
    return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + (isNa(st) ? '离线' : (on ? '已启用' : '已禁用')) + '</div>' +
      '<div class="hero-sub">点卡片 = 立即执行一次，不会关闭自动化</div></div>' +
      '<div class="info-list">' + row('上次触发', last) + row('实体 ID', id) + '</div>' +
      '<div class="ctl-label">最近触发</div><div class="info-list" data-role="auto-log"></div>' +
      '<div class="opts">' +
      '<button class="btn primary" data-act="auto-run">立即执行</button>' +
      '<button class="btn" data-act="' + (on ? 'auto-off' : 'auto-on') + '">' + (on ? '禁用' : '启用') + '</button>' +
      '</div>';
  }

  /** 摄像头详情：大图 + 1.2 秒轮询；离线就明说「无画面」，不画假图 */
  function cameraSheet(tile, id, st, attrs) {
    var live = camLiveUrl(id);
    var raw = camSrc(id);
    var ok = !isNa(st) && !!(live || raw);
    var src = ok ? (live || raw) : '';
    var stage = ok
      ? '<img class="cam-big' + (live ? ' cam-live' : '') + '" data-role="cam-big" src="' + esc(live ? live : camStamp(src)) + '" alt="">' +
        (live ? '<div class="cam-badge">实时 · MJPEG</div>' : '')
      : '<div class="cam-off"><div class="cam-off-t">' + (S.real ? '摄像头没有画面' : '模拟模式没有摄像头') + '</div>' +
        '<div class="cam-off-d">' + (S.real ? 'HA 里这个实体现在是 ' + st + '：确认摄像头通电、录像机在线，或看 HA 里其它集成是否正常。' : '接上真实 HA 后，这里会显示实时快照。') + '</div></div>';
    return '<div class="cam-stage">' + stage + '</div>' +
      '<div class="info-list">' +
      row('状态', isNa(st) ? '离线' : (CAM_STATE[st] || st)) +
      row('实体 ID', id) +
      (attrs.entity_picture ? row('快照来源', 'entity_picture（HA 签名链接）') : row('快照来源', 'camera_proxy + 长期令牌')) +
      '</div>' +
      '<div class="opts">' + (ok ? '<button class="btn" data-act="cam-refresh">' + (live ? '重连画面' : '立即刷新') + '</button>' +
        '<button class="btn" data-act="cam-full">全屏</button>' +
        '<button class="btn" data-act="cam-snapshot">保存快照</button>' : '') + '</div>';
  }

  /* 把 [{t,v}] 采样映射成 SVG 坐标；纯函数，便于离线单测 */
  function historyPoints(list, w, h, pad) {
    pad = num(pad, 8);
    var pts = [];
    var i, it;
    for (i = 0; i < (list || []).length; i++) {
      it = list[i];
      if (!it) continue;
      var v = parseFloat(it.v), t = parseFloat(it.t);
      if (isNaN(v) || isNaN(t)) continue;
      pts.push({ t: t, v: v });
    }
    if (pts.length < 2) return { points: '', min: 0, max: 0, first: 0, last: 0, n: pts.length };
    var min = pts[0].v, max = pts[0].v;
    for (i = 1; i < pts.length; i++) {
      if (pts[i].v < min) min = pts[i].v;
      if (pts[i].v > max) max = pts[i].v;
    }
    var spanT = (pts[pts.length - 1].t - pts[0].t) || 1;
    var flat = (max - min) < 0.0001;
    var spanV = flat ? 1 : (max - min);
    var out = [];
    for (i = 0; i < pts.length; i++) {
      var x = pad + (pts[i].t - pts[0].t) / spanT * (w - pad * 2);
      var y = flat ? h / 2 : h - pad - (pts[i].v - min) / spanV * (h - pad * 2);
      out.push(Math.round(x * 10) / 10 + ',' + Math.round(y * 10) / 10);
    }
    return {
      points: out.join(' '), min: min, max: max,
      first: pts[0].v, last: pts[pts.length - 1].v, n: pts.length
    };
  }

  function sparkHtml(list, unit) {
    var r = historyPoints(list, 320, 70, 8);
    if (!r.points) return '<div class="spark-empty">暂无历史数据</div>';
    var u = unit ? esc(unit) : '';
    return '<div class="spark-wrap">' +
      '<svg class="spark" viewBox="0 0 320 70" preserveAspectRatio="none">' +
      '<polyline points="' + r.points + '"/></svg>' +
      '<div class="spark-meta"><span>最低 ' + r.min + u + '</span><span>最高 ' + r.max + u +
      '</span><span>' + r.n + ' 个点</span></div></div>';
  }

  function isNumberSensor(tile, attrs) {
    if (tile.type !== 'sensor') return false;
    var dc = attrs.device_class || '';
    if (dc === 'temperature' || dc === 'humidity' || dc === 'illuminance' ||
      dc === 'carbon_dioxide' || dc === 'pm25' || dc === 'power' || dc === 'pressure' || dc === 'battery') return true;
    /* 没有 device_class 但状态是数字的传感器也算数值型（曲线/时间范围才能用） */
    var st = stateOf(tile.entity);
    return !isNa(st) && String(st) !== '' && !isNaN(parseFloat(st));
  }

  function loadSpark(box, id) {
    if (!box || !S.backend || !S.backend.restHistory) return;
    var unit = (attrsOf(id) || {}).unit_of_measurement || '';
    S.backend.restHistory(id, 12, function (list) {
      box.innerHTML = sparkHtml(list, unit);
    }, function () {
      box.innerHTML = '<div class="spark-empty">暂无历史数据</div>';
    });
  }

  /* 选择/挡位卡：弹层列出全部选项，点一下立刻切换；卡面上显示当前选项。 */
  function selectSheet(tile, id, st, attrs) {
    var opts = attrs.options || [];
    if (!opts.length) return sensorSheet(tile, id, st, attrs);
    /* 离线/未知时读数位置给「—」，不显示 unknown 这种机器词；选项自己会说话，不加提示小字 */
    return '<div class="sheet-hero"><div class="hero-val">' + (isNa(st) ? '—' : esc(String(st))) + '</div></div>' +
      (opts.length <= 6
        ? ringHtml(opts.map(function (o) { return { k: o, t: String(o) }; }), String(st), 'sel:')
        : '<input class="rn-in" type="text" data-role="sel-search" placeholder="搜索选项" style="margin-bottom:10px">' +
          '<div class="ctl-label">选项</div><div class="opts multi">' + opts.map(function (o) {
            return '<button class="opt' + (String(o) === String(st) ? ' on' : '') + '" data-act="sel:' + esc(o) + '">' + esc(o) + '</button>';
          }).join('') + '</div>');
  }

  /* 音箱卡：歌名 + 播放/暂停/上一首/下一首 + 音量滑条。 */
  function mediaSheet(tile, id, st, attrs) {
    var playing = st === 'playing' || st === 'on';
    var title = attrs.media_title ? String(attrs.media_title) : '';
    /* 歌名可能很长，截断免得把副标题和播放钮挤出这一行 */
    if (title.length > 12) title = title.slice(0, 12) + '…';
    var sub = attrs.media_artist ? String(attrs.media_artist) : (MEDIA_STATE[st] || String(st));
    if (attrs.media_album) sub += ' · ' + String(attrs.media_album);
    var vol = Math.round(num(attrs.volume_level, 0.5) * 100);
    return '<div class="sheet-hero"><div class="hero-val">' + esc(title || MEDIA_STATE[st] || String(st)) + '</div>' +
      '<div class="hero-sub">' + esc(sub) + '</div>' +
      '<button class="hero-btn' + (playing ? ' on' : '') + '" data-act="media-play">' + svg(playing ? 'pause' : 'play') + '</button></div>' +
      '<div class="opts" style="margin-top:14px">' +
        '<button class="opt" data-act="media-prev">' + svg('prev') + '上一首</button>' +
        '<button class="opt" data-act="media-next">' + svg('next') + '下一首</button>' +
      '</div>' +
      '<div class="ctl-label">音量 <b data-role="s-vol">' + vol + '%</b></div>' +
      '<input class="slider" type="range" min="0" max="100" value="' + vol + '" data-role="vol" style="--pct:' + vol + '%">';
  }

  /* 数字卡：有 min/max 就给滑块（尊重实体步长），否则给 ± 步进按钮。
     调完走 number.set_value；拖动中乐观更新读数，松手才提交。 */
  function numberSheet(tile, id, st, attrs) {
    var na = isNa(st);
    var cur = na ? NaN : parseFloat(st);
    var min = num(attrs.min, NaN), max = num(attrs.max, NaN);
    var step = num(attrs.step, 1);
    var unit = attrs.unit_of_measurement || '';
    var unitHtml = unit ? '<span class="u">' + esc(unit) + '</span>' : '';
    var head = '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' +
      (na ? '—' : esc(String(st)) + unitHtml) + '</div></div>';
    if (isNaN(cur)) return head;
    if (!isNaN(min) && !isNaN(max) && max > min) {
      var pct = Math.max(0, Math.min(100, Math.round((cur - min) / (max - min) * 100)));
      return head + '<div class="ctl-label">数值 <b data-role="s-num">' + esc(String(st)) +
        (unit ? ' ' + esc(unit) : '') + '</b></div>' +
        '<input class="slider" type="range" min="' + min + '" max="' + max + '" step="' + step +
        '" value="' + cur + '" data-role="num" data-min="' + min + '" data-max="' + max +
        '" style="--pct:' + pct + '%">';
    }
    return head + '<div class="temp-row">' +
      '<button class="round" data-act="num-step:-' + step + '">' + svg('minus') + '</button>' +
      '<span style="display:inline-block;width:22px"></span>' +
      '<button class="round" data-act="num-step:' + step + '">' + svg('plus') + '</button>' +
      '<div class="hero-sub" style="margin-left:auto">步长 ' + step + (unit ? ' ' + esc(unit) : '') + '</div></div>';
  }

  /* 文本卡：输入框 + 保存，调 text.set_value */
  function textSheet(tile, id, st, attrs) {
    var na = isNa(st);
    var cur = na ? '' : String(st);
    return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + (na ? '—' : esc(cur)) + '</div></div>' +
      '<div class="ctl-label">文本</div>' +
      '<textarea class="rn-in txt-area" data-role="txt" rows="2" placeholder="输入文本">' + esc(cur) + '</textarea>' +
      '<div class="opts" style="margin-top:12px"><button class="opt" data-act="txt-save">保存</button></div>';
  }

  function setSelect(id, option) {
    /* 失败时 callService 已经带原因 toast 过，这里不再叠一条笼统的 */
    callService('select', 'select_option', { entity_id: id, option: option }).then(function () {
      actLog('select ' + id + ' -> ' + option);
    }, function () { });
  }

  function mediaAct(id, what) {
    var st = stateOf(id);
    var svc = what === 'play' ? ((st === 'playing' || st === 'on') ? 'media_pause' : 'media_play')
      : (what === 'prev' ? 'media_previous_track' : 'media_next_track');
    callService('media_player', svc, { entity_id: id }).then(null, function () { });
  }

  function trackerSheet(tile, id, st, attrs) {
    var na = isNa(st);
    var word = na ? '离线' : (st === 'home' ? '在家' : '离家');
    var since = relSince(id);
    var head = '<div class="sheet-hero"><div class="hero-val">' + word + '</div>' +
      (!na && since ? '<div class="hero-sub">' + since + '更新</div>' : '') + '</div>';
    return head + row('实体 ID', id) + row('定位来源', attrs.source_type || '—');
  }

  function sensorSheet(tile, id, st, attrs) {
    var rows = row('当前值', plainVal(tile, st, attrs)) + row('实体 ID', id) + row('设备类型', attrs.device_class || '—');
    var curH = (S.sparkHours && S.sparkHours[id]) || SPARK_HOURS;
    var rangeBtns = isNumberSensor(tile, attrs) ? '<div class="opts" style="margin-bottom:8px">' +
      [6, 24, 168].map(function (h) {
        return '<button class="opt' + (curH === h ? ' on' : '') + '" data-act="spark-range:' + h + '">' +
          (h === 168 ? '7天' : h + '小时') + '</button>';
      }).join('') + '</div>' : '';
    var spark = isNumberSensor(tile, attrs) ? '<div class="spark-slot" data-spark="' + esc(id) + '">加载曲线…</div>' : '';
    var head = '<div class="sheet-hero"><div class="hero-val">' + esc(plainVal(tile, st, attrs)) + '</div></div>';
    return head + rangeBtns + spark + rows;
  }

  function lightSheet(tile, id, st, attrs) {
    var on = st === 'on';
    var pct = on ? lightPct(attrs) : 0;
    var hasBri = hasBrightness(attrs);
    var hasCt = hasColorTemp(attrs);
    if (!hasBri) pct = 0;
    var cool = 0;
    if (hasCt) {
      var min = num(attrs.min_mireds, 153), max = num(attrs.max_mireds, 500);
      var mireds = num(attrs.color_temp, min);
      cool = Math.round((max - mireds) / Math.max(1, max - min) * 100);
      cool = Math.max(0, Math.min(100, cool));
    }
    /* HA 参考：大百分比在上、竖滑条居中、电源钮在下 */
    return '<div class="sheet-hero">' +
      '<div class="hero-val" data-role="s-val">' + (on ? (hasBri ? pct + '<span class="u">%</span>' : '开') : '关') + '</div>' +
      '<div class="hero-sub">' + (on ? '已开启' : '已关闭') + '</div></div>' +
      (hasBri ? '<div class="vpad" data-role="vpad"><div class="vpad-fill" data-role="vfill" style="height:' + pct + '%"></div></div>' +
        '<input class="slider vhide" type="range" min="1" max="100" value="' + pct + '" data-role="brightness">' : '') +
      '<div class="sheet-power"><button class="hero-btn' + (on ? ' on' : '') + '" data-act="toggle">' + svg('power') + '</button></div>' +
      (hasBri ? '<div class="opts" style="margin-top:10px">' +
        [25, 50, 75, 100].map(function (b) {
          return '<button class="opt' + (pct === b ? ' on' : '') + '" data-act="bri:' + b + '">' + b + '%</button>';
        }).join('') + '</div>' : '') +
      (hasCt ? '<div class="ctl-label">色温 <b data-role="s-ct">' + (100 - cool) + '%</b></div>' +
        '<input class="slider" type="range" min="0" max="100" value="' + (100 - cool) + '" data-role="ct" style="--pct:' + (100 - cool) + '%">' : '') +
      (hasColor(attrs) ? swRow(attrs) : '') +
      effectRow(attrs);
  }

  /* 圆环多挡控件：N 个扇区沿圆周排布，点扇区切到该挡（替代一行文字按钮，少字多看形） */
  function ringPol(cx, cy, r, deg) {
    var a = deg * Math.PI / 180;
    return [(cx + r * Math.cos(a)).toFixed(1), (cy + r * Math.sin(a)).toFixed(1)];
  }
  function ringHtml(items, cur, prefix, center) {
    var n = items.length;
    if (!n) return '';
    var cx = 80, cy = 80, R = 76, r0 = 48;
    var step = 360 / n, gap = Math.min(4, step * 0.12);
    var h = '';
    for (var i = 0; i < n; i++) {
      var a0 = -90 + i * step + gap / 2, a1 = -90 + (i + 1) * step - gap / 2;
      var p0 = ringPol(cx, cy, R, a0), p1 = ringPol(cx, cy, R, a1);
      var p2 = ringPol(cx, cy, r0, a1), p3 = ringPol(cx, cy, r0, a0);
      var on = items[i].k === cur;
      h += '<path class="ring-seg' + (on ? ' on' : '') + '" data-act="' + prefix + items[i].k + '" d="M' + p0[0] + ' ' + p0[1] +
        ' A' + R + ' ' + R + ' 0 0 1 ' + p1[0] + ' ' + p1[1] +
        ' L' + p2[0] + ' ' + p2[1] +
        ' A' + r0 + ' ' + r0 + ' 0 0 0 ' + p3[0] + ' ' + p3[1] + ' Z"></path>';
      var lm = ringPol(cx, cy, (R + r0) / 2, (a0 + a1) / 2);
      h += '<text class="ring-lbl' + (on ? ' on' : '') + '" x="' + lm[0] + '" y="' + (parseFloat(lm[1]) + 4) + '" text-anchor="middle">' + esc(items[i].t) + '</text>';
    }
    if (center && center.txt) {
      h += '<text class="ring-c"' + (center.act ? ' data-act="' + center.act + '"' : '') +
        ' x="80" y="84" text-anchor="middle">' + esc(center.txt) + '</text>';
    }
    return '<div class="ring-wrap"><svg class="ring" viewBox="0 0 160 160">' + h + '</svg></div>';
  }

  /* 5 空调定时：睡眠关——选个时长到点自动关空调（本地计时器，不依赖 HA 集成） */
  function sleepRow(id) {
    var t = (editState().sleep || {})[id];
    var live = t && t > Date.now();
    var items = [{ k: '30', t: '30分' }, { k: '60', t: '1小时' }, { k: '120', t: '2小时' }];
    var center = live
      ? { txt: '剩' + Math.max(1, Math.round((t - Date.now()) / 60000)) + '分·取消', act: 'sleep-cancel:' + id }
      : { txt: '定时', act: '' };
    return '<div class="ctl-cell"><div class="ctl-label">定时</div>' + ringHtml(items, null, 'sleep-set:' + id + ':', center) + '</div>';
  }

  function climateSleepPump() {
    var sleep = (editState().sleep || {});
    var now = Date.now();
    var changed = false;
    for (var id in sleep) {
      if (sleep[id] && sleep[id] <= now) {
        delete sleep[id];
        changed = true;
        callService('climate', 'set_hvac_mode', { entity_id: id, hvac_mode: 'off' });
        toast('睡眠定时到，已关空调');
        actLog('sleep off ' + id);
      }
    }
    if (changed) {
      var e = editState(); e.sleep = sleep;
      storeWrite('hc.edit', JSON.stringify(e));
      refreshSheet();
    }
  }

  /* HA 参考：开口弧环示温度位置 + 圆心模式大字/温度小字 */
  function arcRing(frac, big, sub) {
    var a0 = 135, a1 = 405;
    var av = a0 + (a1 - a0) * frac;
    function pol(deg, r) {
      return [(100 + r * Math.cos(deg * Math.PI / 180)).toFixed(1),
        (100 + r * Math.sin(deg * Math.PI / 180)).toFixed(1)];
    }
    var p0 = pol(a0, 78), p1 = pol(a1, 78), pv = pol(av, 78);
    var h = '<path class="arc-track" d="M' + p0[0] + ' ' + p0[1] + ' A78 78 0 1 1 ' + p1[0] + ' ' + p1[1] + '"></path>';
    if (frac > 0.005) h += '<path class="arc-val" d="M' + p0[0] + ' ' + p0[1] + ' A78 78 0 ' + ((av - a0) > 180 ? 1 : 0) + ' 1 ' + pv[0] + ' ' + pv[1] + '"></path>';
    h += '<circle class="arc-knob" cx="' + pv[0] + '" cy="' + pv[1] + '" r="9"></circle>';
    h += '<text class="arc-big" x="100" y="100" text-anchor="middle">' + esc(big) + '</text>';
    h += '<text class="arc-sub" x="100" y="128" text-anchor="middle">' + esc(sub) + '</text>';
    return '<div class="arc-wrap"><svg viewBox="0 0 200 200" class="arc">' + h + '</svg></div>';
  }

  function climateSheet(tile, id, st, attrs) {
    var cur = num(attrs.current_temperature, NaN);
    var tgt = num(attrs.temperature, 24);
    var modes = attrs.hvac_modes || ['off', 'cool', 'heat', 'dry', 'fan_only', 'auto'];
    var fans = attrs.fan_modes || [];
    var modeItems = modes.map(function (m) { return { k: m, t: m === 'off' ? '关' : (HVAC[m] || m) }; });
    var fanItems = fans.map(function (f) { return { k: f, t: FAN_NAME[f] || f }; });
        /* 摆风：实体支持 swing_modes 时给开关行 */
    var swings = attrs.swing_modes || [];
    var swingItems = swings.map(function (m) {
      return { k: m, t: m === 'off' ? '关' : (m === 'vertical' ? '上下' : (m === 'horizontal' ? '左右' : m)) };
    });
    /* 特殊模式：实体支持 preset_modes 时给圆环（睡眠/经济/静音…） */
    var presets = attrs.preset_modes || [];
    var presetItems = presets.map(function (m) { return { k: m, t: String(m) }; });
    /* 详情弹层各环组横排一行（用户嫌竖排太大） */
    var cells = '<div class="ctl-cell"><div class="ctl-label">模式</div>' + ringHtml(modeItems, st, 'mode:') + '</div>';
    if (fans.length) cells += '<div class="ctl-cell"><div class="ctl-label">风速</div>' + ringHtml(fanItems, attrs.fan_mode, 'fan:') + '</div>';
    if (swings.length) cells += '<div class="ctl-cell"><div class="ctl-label">摆风</div>' + ringHtml(swingItems, attrs.swing_mode, 'swing:') + '</div>';
    if (presets.length) cells += '<div class="ctl-cell"><div class="ctl-label">特殊</div>' + ringHtml(presetItems, attrs.preset_mode, 'preset:') + '</div>';
    var ringsRow = '<div class="ctl-grid">' + cells;
    var caps = climateTempCaps(attrs);
    var noTemp = !caps.single && !caps.range;
    if (noTemp) {
      var heroMode = (st === 'off' || st === 'unavailable') ? '关' : (HVAC[st] || st);
      return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + heroMode + '</div>' +
        '<div class="hero-sub">' + (isNaN(cur) ? '' : '室温 ' + cur.toFixed(1) + '°C · ') + (HVAC[st] || st) + '</div></div>' +
        ringsRow + sleepRow(id) + '</div>';
    }
    var dual = dualTarget(attrs);
    if (dual) {
      var hero = st === 'off' || st === 'unavailable' ? '关' : fmtTemp(dual.low) + '–' + fmtTemp(dual.high) + '<span class="u">°C</span>';
      return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + hero + '</div>' +
        '<div class="hero-sub">' + (isNaN(cur) ? '' : '室温 ' + cur.toFixed(1) + '°C · ') + (HVAC[st] || st) + '</div></div>' +
        '<div class="temp-row"><button class="round" data-act="templow-">' + svg('minus') + '</button>' +
        '<span style="display:inline-block;width:16px"></span>' +
        '<button class="round" data-act="templow+">' + svg('plus') + '</button>' +
        '<div class="hero-sub" style="margin-left:auto">制热下限 ' + fmtTemp(dual.low) + '°C</div></div>' +
        '<div class="temp-row"><button class="round" data-act="temphigh-">' + svg('minus') + '</button>' +
        '<span style="display:inline-block;width:16px"></span>' +
        '<button class="round" data-act="temphigh+">' + svg('plus') + '</button>' +
        '<div class="hero-sub" style="margin-left:auto">制冷上限 ' + fmtTemp(dual.high) + '°C</div></div>' +
      ringsRow + sleepRow(id) + '</div>';
    }
    /* HA 参考：弧环+圆心读数替 hero 大数字，−/+ 居中放环下 */
    var lo = num(attrs.min_temp, 16), hi = num(attrs.max_temp, 32);
    var frac = Math.max(0, Math.min(1, (tgt - lo) / Math.max(0.5, hi - lo)));
    var modeTxt = (st === 'off' || st === 'unavailable') ? '关' : (HVAC[st] || st);
    var subTxt = fmtTemp(tgt) + '°C' + (isNaN(cur) ? '' : ' · 室温 ' + cur.toFixed(1) + '°C') +
      (attrs.fan_mode ? ' · ' + (FAN_NAME[attrs.fan_mode] || attrs.fan_mode) : '');
    return arcRing(frac, modeTxt, subTxt) +
      '<div class="temp-row-c"><button class="round" data-act="temp-">' + svg('minus') + '</button>' +
      '<button class="round" data-act="temp+">' + svg('plus') + '</button></div>' +
      ringsRow + sleepRow(id) + '</div>';
  }

  function coverSheet(tile, id, st, attrs) {
    var pos = Math.round(num(attrs.current_position, st === 'closed' ? 0 : 100));
    var posOk = hasPosition(attrs);
    var heroTxt = posOk ? pos + '<span class="u">%</span>' : (st === 'closed' ? '关' : '开');
    return '<div class="sheet-hero"><div class="hero-val" data-role="s-val">' + heroTxt + '</div>' +
      '<div class="hero-sub">' + (COVER_STATE[st] || st) + '</div></div>' +
      (posOk ? '<div class="ctl-label">开合度 <b data-role="s-pos">' + pos + '%</b></div>' +
        '<input class="slider" type="range" min="0" max="100" value="' + pos + '" data-role="position" style="--pct:' + pos + '%">' +
        '<div class="opts" style="margin-top:10px">' +
        [25, 50, 75].map(function (b) {
          return '<button class="opt' + (pos === b ? ' on' : '') + '" data-act="cover-pos:' + b + '">' + b + '%</button>';
        }).join('') + '</div>' : '') +
      '<div class="opts" style="margin-top:16px">' +
      '<button class="opt" data-act="cover-open">打开</button>' +
      '<button class="opt" data-act="cover-stop">暂停</button>' +
      '<button class="opt" data-act="cover-close">关闭</button></div>';
  }

  function renderSheet() {
    var item = S.sheetItem;
    if (!item) return;
    var tile = item.tile, id = tile.entity;
    var st = stateOf(id), attrs = attrsOf(id);
    var body;
    if (tile.type === 'light') body = lightSheet(tile, id, st, attrs);
    else if (tile.type === 'climate') body = climateSheet(tile, id, st, attrs);
    else if (isAuto(tile)) body = automationSheet(tile, id, st, attrs);
    else if (tile.type === 'cover') body = coverSheet(tile, id, st, attrs);
    else if (tile.type === 'camera') body = cameraSheet(tile, id, st, attrs);
    else if (tile.type === 'select') body = selectSheet(tile, id, st, attrs);
    else if (tile.type === 'media') body = mediaSheet(tile, id, st, attrs);
    else if (tile.type === 'tracker') body = trackerSheet(tile, id, st, attrs);
    else if (tile.type === 'number') body = numberSheet(tile, id, st, attrs);
    else if (tile.type === 'text') body = textSheet(tile, id, st, attrs);
    else body = sensorSheet(tile, id, st, attrs);

    /* 弹层开着时每个状态事件都重排一次整块 markup + 重绑 5 个监听。
       描边色先写（它可能只随色温变，markup 不变）；markup 没变就不动 DOM、不重绑监听。 */
    var rawA = accentFor(tile);
    el.sheet.style.setProperty('--accent', themeAcc(rawA));
    el.sheet.style.setProperty('--acc-c', accContainer(rawA));
    el.sheet.style.setProperty('--acc-line', accLine(rawA));
    var html = '<div class="sheet-head"><div><div class="sheet-name">' + esc(displayName(tile)) + '</div>' +
      '<div class="sheet-room">' + esc((item.room ? item.room + ' · ' : '') + id) + '</div></div>' +
      (tile && tile.entity ? '<button class="sheet-rename" data-act="rename-open" title="重命名">' + svg('edit') + '</button>' +
        '<button class="sheet-rename" data-act="icon-open" title="图标">' + svg(iconFor(tile)) + '</button>' : '') +
      '<button class="sheet-close" data-act="close">' + svg('close') + '</button></div>' +
      '<div class="sheet-body">' + body + '</div>';
    if (html === S.sheetHtml) return;
    S.sheetHtml = html;
    el.sheetInner.innerHTML = html;
    bindSheetInputs();
    /* 自动化弹层：拉最近触发日志 */
    if (S.sheetItem && S.sheetItem.tile && isAuto(S.sheetItem.tile)) loadAutoLog(S.sheetItem.tile.entity);
  }

  function refreshSheet() {
    if (!S.sheetEntity || S.dragging) return;
    /* 子弹层（图标/尺寸/重命名）开着时，状态推送别把它盖成卡片详情 */
    if (S.sheetShow === 'icon' || S.sheetShow === 'size' || S.sheetShow === 'rename') return;
    renderSheet();
  }

  function bindSheetInputs() {
    bindAddSearch();
    /* 选择卡搜索框：输入关键字过滤选项按钮 */
    var ss = el.sheetInner.querySelector('[data-role="sel-search"]');
    if (ss) ss.addEventListener('input', function () {
      var kw = ss.value;
      var opts = el.sheetInner.querySelectorAll('.opts.multi .opt');
      for (var j = 0; j < opts.length; j++) {
        opts[j].style.display = opts[j].textContent.indexOf(kw) >= 0 ? '' : 'none';
      }
    });
    /* 数字卡 ± 按钮长按连点加速（400ms 后每 140ms一步） */
    var stepBtns = el.sheetInner.querySelectorAll('[data-act^="num-step"]');
    for (var k = 0; k < stepBtns.length; k++) {
      (function (btn) {
        var t1 = null, t2 = null;
        function stop() { clearTimeout(t1); clearInterval(t2); t1 = null; t2 = null; }
        function start() {
          stop();
          t1 = setTimeout(function () {
            t2 = setInterval(function () {
              btn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            }, 140);
          }, 400);
        }
        btn.addEventListener('touchstart', start);
        btn.addEventListener('mousedown', start);
        btn.addEventListener('touchend', stop);
        btn.addEventListener('touchcancel', stop);
        btn.addEventListener('mouseup', stop);
        btn.addEventListener('mouseleave', stop);
      })(stepBtns[k]);
    }
    /* 竖滑条：拖/点哪就设哪，值写进隐藏 range 走原有 input/change 通道 */
    var vp = el.sheetInner.querySelector('[data-role="vpad"]');
    if (vp && !vp.__vbind) {
      vp.__vbind = 1;
      var vset = function (ev) {
        var r = vp.getBoundingClientRect();
        var y = (ev.touches && ev.touches[0] ? ev.touches[0].clientY : ev.clientY);
        var p = Math.max(1, Math.min(100, Math.round((1 - (y - r.top) / r.height) * 100)));
        var fill = vp.querySelector('[data-role="vfill"]');
        var inp = el.sheetInner.querySelector('[data-role="brightness"]');
        if (fill) fill.style.height = p + '%';
        if (inp && String(inp.value) !== String(p)) {
          inp.value = p;
          /* 拖拽中只发 input（本地画）；change = 向 HA 发命令，挪到松手时发一次，
             不然每个 touchmove 都打一发 HTTP，HA 被打满、手感更卡 */
          inp.dispatchEvent(new Event('input'));
        }
        if (ev.preventDefault) ev.preventDefault();
      };
      var vCommit = function () {
        var inp = el.sheetInner.querySelector('[data-role="brightness"]');
        if (inp) inp.dispatchEvent(new Event('change'));
      };
      vp.addEventListener('touchstart', vset);
      vp.addEventListener('touchmove', vset);
      vp.addEventListener('touchend', vCommit);
      vp.addEventListener('touchcancel', vCommit);
      vp.addEventListener('mousedown', vset);
      vp.addEventListener('mousemove', function (ev) { if (ev.buttons) vset(ev); });
      document.addEventListener('mouseup', function (ev) { if (vp.contains(ev.target) || S.dragging) vCommit(); });
    }
    var inputs = el.sheetInner.querySelectorAll('input[type=range]');
    for (var i = 0; i < inputs.length; i++) {
      inputs[i].addEventListener('input', onSliderInput);
      inputs[i].addEventListener('change', onSliderCommit);
      inputs[i].addEventListener('touchstart', function () { S.dragging = true; });
      inputs[i].addEventListener('touchend', function () { S.dragging = false; });
      inputs[i].addEventListener('mousedown', function () { S.dragging = true; });
      inputs[i].addEventListener('mouseup', function () { S.dragging = false; });
    }
  }

  function onSliderInput(ev) {
    var r = ev.target, role = r.getAttribute('data-role'), v = parseInt(r.value, 10);
    r.style.setProperty('--pct', v + '%');
    var item = S.sheetItem;
    if (!item) return;
    var id = item.tile.entity;
    if (role === 'brightness') {
      patch(id, 'on', { brightness: Math.round(v * 255 / 100) });
      var sv = el.sheetInner.querySelector('[data-role="s-val"]');
      if (sv) sv.innerHTML = v + '<span class="u">%</span>';
      var lb = el.sheetInner.querySelector('[data-role="s-bpct"]');
      if (lb) lb.textContent = v + '%';
    } else if (role === 'position') {
      patch(id, null, { current_position: v });
      var sv2 = el.sheetInner.querySelector('[data-role="s-val"]');
      if (sv2) sv2.innerHTML = v + '<span class="u">%</span>';
      var lb2 = el.sheetInner.querySelector('[data-role="s-pos"]');
      if (lb2) lb2.textContent = v + '%';
    } else if (role === 'ct') {
      var lb3 = el.sheetInner.querySelector('[data-role="s-ct"]');
      if (lb3) lb3.textContent = v + '%';
    } else if (role === 'vol') {
      var lb4 = el.sheetInner.querySelector('[data-role="s-vol"]');
      if (lb4) lb4.textContent = v + '%';
    } else if (role === 'num') {
      var nmin = parseFloat(r.getAttribute('data-min')), nmax = parseFloat(r.getAttribute('data-max'));
      var nv = parseFloat(r.value);
      var npct = (nmax > nmin) ? Math.round((nv - nmin) / (nmax - nmin) * 100) : 0;
      r.style.setProperty('--pct', npct + '%');
      var itemN = S.sheetItem;
      if (itemN) patch(itemN.tile.entity, String(nv), null);
      var svN = el.sheetInner.querySelector('[data-role="s-val"]');
      if (svN) svN.textContent = String(nv);
      var lbN = el.sheetInner.querySelector('[data-role="s-num"]');
      if (lbN) lbN.textContent = String(nv);
    }
  }

  function onSliderCommit(ev) {
    var r = ev.target, role = r.getAttribute('data-role'), v = parseInt(r.value, 10);
    var item = S.sheetItem;
    if (!item) return;
    var id = item.tile.entity;
    updateByEntity(id);   /* 拖拽期 patch 限流攒下的最后一笔，松手补齐 */
    if (role === 'brightness') {
      callService('light', 'turn_on', { entity_id: id, brightness_pct: v }).then(null, function () {});
    } else if (role === 'position') {
      callService('cover', 'set_cover_position', { entity_id: id, position: v }).then(null, function () {});
    } else if (role === 'ct') {
      var attrs = attrsOf(id);
      var min = num(attrs.min_mireds, 153), max = num(attrs.max_mireds, 500);
      var mireds = Math.round(max - (max - min) * (v / 100));
      callService('light', 'turn_on', { entity_id: id, color_temp: mireds }).then(null, function () {});
    } else if (role === 'vol') {
      callService('media_player', 'volume_set', { entity_id: id, volume_level: v / 100 }).then(null, function () {});
    } else if (role === 'num') {
      callService('number', 'set_value', { entity_id: id, value: parseFloat(r.value) }).then(null, function () {});
    }
  }


/* hc-grid：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 卡片 ---------------- */
  /* 百分比进度条骨架：t-fill 是裁剪层（把填充裁成轨道圆角，满格也不露直角），
     i = 已填充部分，b = 拖动钮。位置都读 CSS 变量 --pct，
     JS 只改一个值（setBarPct），比同时改 width/left 两处省一次样式计算。 */
  function barHtml() {
    return '<div class="t-bar" data-role="pbar" data-pct="0">' +
      '<span class="t-fill"><i data-role="bar"></i></span><b class="t-knob"></b></div>';
  }

  /** 进度条画到某个百分比。拖动中每帧都会调用，值没变就不写 DOM。
   *  圆钮中心在 [r, w-r] 之间移动（r = 钮半径），拉到 0% / 100% 时钮的外沿
   *  正好贴住轨道两端；填充右端就是钮中心，圆头由白色圆钮自己充。
   *  用像素算而不是纯 CSS 百分比：百分比会让 100% 时钮有一半探出轨道。 */
  function setBarPct(bar, pct) {
    if (!bar) return;
    var p = num(pct, 0);
    if (p < 0) p = 0;
    if (p > 100) p = 100;
    var w = bar.clientWidth || 0;
    var same = bar.getAttribute('data-pct') === String(p) && bar.getAttribute('data-bw') === String(w);
    if (same) return;
    bar.setAttribute('data-pct', String(p));
    bar.setAttribute('data-bw', String(w));
    bar.style.setProperty('--pct', p + '%');
    var knob = bar.querySelector('.t-knob');
    var fill = bar.querySelector('.t-fill i');
    if (knob && fill && w > 6) {
      var r = (knob.offsetWidth || 22) / 2;
      var x = r + (w - 2 * r) * p / 100;
      knob.style.left = x + 'px';
      fill.style.width = x + 'px';
    } else {
      if (knob) knob.style.left = '';
      if (fill) fill.style.width = '';
    }
  }

  /* 图标块：两态同一套画法（编辑态只是不再能直接点开灯，外观不变） */
  function icoWrap(tile, mode, editing) {
    return '<div class="t-ico-wrap"' + (!editing && mode === 'power' && powerable(tile) ? ' data-act="toggle"' : '') + '>' +
      '<div class="t-icon" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) +
      (mode === 'meter' ? '<i><b></b></i>' : '') + '</div></div>';
  }

  /* 卡面迷你弧环几何：270° 开口，frac 定 knob 角 */
  function arcGeom(frac) {
    var a0 = 135, a1 = 405;
    var av = a0 + (a1 - a0) * frac;
    function pol(deg, r) {
      return [(50 + r * Math.cos(deg * Math.PI / 180)).toFixed(1),
        (50 + r * Math.sin(deg * Math.PI / 180)).toFixed(1)];
    }
    var p0 = pol(a0, 38), pv = pol(av, 38);
    return {
      d: 'M' + p0[0] + ' ' + p0[1] + ' A38 38 0 ' + ((av - a0) > 180 ? 1 : 0) + ' 1 ' + pv[0] + ' ' + pv[1],
      cx: pv[0], cy: pv[1]
    };
  }

  function paintArcCard(node, tile, st, attrs) {
    var tgt = num(attrs.temperature, NaN);
    var lo = num(attrs.min_temp, 16), hi = num(attrs.max_temp, 32);
    var frac = isNaN(tgt) ? 0 : Math.max(0, Math.min(1, (tgt - lo) / Math.max(0.5, hi - lo)));
    var g = arcGeom(frac);
    var v = tileChild(node, '[data-role="carcv"]');
    if (v) { v.setAttribute('d', g.d); v.style.display = frac > 0.005 ? '' : 'none'; }
    var k = tileChild(node, '[data-role="cark"]');
    if (k) { k.setAttribute('cx', g.cx); k.setAttribute('cy', g.cy); }
    var m = tileChild(node, '[data-role="carcm"]');
    if (m) m.textContent = (st === 'off' || st === 'unavailable') ? '关' : (HVAC[st] || st);
  }

  function midHtml(tile, size) {
    /* 23 闹钟卡：一行说明 */
    if (tile.entity === '__alarm__') {
      return '<div class="t-val" data-role="val"></div><div class="cfg-desc" style="padding:10px 2px">到点在本面板弹提醒；设置页可开关/改时间</div>';
    }
    /* 24 天气预报卡：三天逐日行 */
    if (tile.entity === '__wx__') {
      var wxs = (window.HCWeather && window.HCWeather.status()) || {};
      var wdays = (window.HCWeather && window.HCWeather.days()) || [];
      var dh = '';
      var WN = ['今天', '明天', '后天'];
      wdays.slice(0, 3).forEach(function (d, i) {
        dh += '<div class="wx-day"><span>' + (WN[i] || '') + '</span>' + svg(d.icon || 'cloud') +
          '<b>' + (d.lo == null ? '-' : d.lo) + '°/' + (d.hi == null ? '-' : d.hi) + '°</b></div>';
      });
      return '<div class="wx-days">' + (dh || '<div class="cfg-desc">暂无预报数据</div>') + '</div>';
    }
    /* 卡面委托给卡片插件（随包 js/plugins/*.js 或市场安装的）；没注册退回裸数值 */
    var d = HC.find(tile, size);
    if (d && d.mid) return d.mid(tile, attrsOf(tile.entity));
    return '<div class="t-val" data-role="val"></div>';
  }

  /* 摄像头快照：HA 的 camera 实体带 entity_picture（已签名的 /api/camera_proxy/...），
     没有就自己拼 http base + /api/camera_proxy/<id>?token=<长期令牌>。
     注意：<img> 不能带 Authorization 头，所以必须用 URL 里的令牌。 */
  /* HA 的 http 基址与令牌：改配置会重载面板，所以算一次就够（原来每块摄像头卡片每 8 秒
     都重读一遍 localStorage + normalizeToken + encodeURIComponent） */
  var camAuth = null;
  function camAuthOf() {
    if (!camAuth) {
      var ha = S.ha || readHaFile() || {};
      camAuth = {
        base: haHttpBase(ha.url || (cfg.ha && cfg.ha.url) || ''),
        token: encodeURIComponent(normalizeToken(ha.token || (cfg.ha && cfg.ha.token) || ''))
      };
    }
    return camAuth;
  }

  function camSrc(id) {
    var attrs = attrsOf(id);
    var a = camAuthOf();
    var pic = attrs && attrs.entity_picture;
    if (pic) {
      pic = String(pic);
      if (pic.indexOf('http') === 0 || pic.indexOf('data:') === 0) return pic;
      return a.base + pic;
    }
    if (!a.base) return '';
    return a.base + '/api/camera_proxy/' + encodeURIComponent(id) + '?token=' + a.token;
  }

  /* 实时画面：go2rtc（或任意 MJPEG 源）。
     Chromium 57 不能跑 WebRTC/HLS，但能直接 <img> 播 multipart/x-mixed-replace 的 MJPEG。
     源地址在 panel/js/config.js 的 camStream 里按实体配；没配就走快照。 */
  function camLiveUrl(id) {
    var m = (cfg && cfg.camStream) || {};
    if (m[id]) return String(m[id]);
    var attrs = attrsOf(id) || {};
    if (attrs.mjpeg_url) return String(attrs.mjpeg_url);
    return '';
  }

  function camStamp(src) {
    if (!src) return '';
    if (src.indexOf('data:') === 0) return src;   /* 内联图片不能再加查询串 */
    return src + (src.indexOf('?') >= 0 ? '&' : '?') + 't=' + (new Date().getTime());
  }

  /* 卡片缩略图：8 秒刷新一次（只在真实模式下有后端可拉） */
  /* 缩略图节点缓存：每 8 秒一次的 camPaint 不再 querySelectorAll 扫网格；
     网格重建（renderGrid 换 sig）时置空重建 */
  var camNodes = null;
  function camPaint() {
    if (!el.grid || !el.grid.querySelectorAll) return;
    /* 暗屏遮罩态下缩略图看不见：整夜每 8 秒下载 + 解码全是白做（这台板子稳态最大的网络开销） */
    if (S.dimOn) return;
    /* 设置页/弹层打开时网格整块 visibility:hidden，刷新缩略图只会白下载、白解码 */
    if (document.body && document.body.className.indexOf('sheet-open') > -1) return;
    if (!camNodes) camNodes = el.grid.querySelectorAll('.cam-thumb');
    var nodes = camNodes;
    for (var i = 0; i < nodes.length; i++) {
      var box = nodes[i];
      var id = box.getAttribute('data-cam');
      var node = box.getElementsByTagName('img')[0];
      if (!node) {
        node = document.createElement('img');
        node.className = 'cam-img';
        node.alt = '';
        node.onerror = function () { this.parentNode.className = 'cam-thumb dead'; };
        node.onload = function () { this.parentNode.className = 'cam-thumb'; };
        box.appendChild(node);
      }
      var live = camLiveUrl(id);
      if (live) {
        box.className = 'cam-thumb live';
        if (node.getAttribute('data-live') !== live) {
          node.setAttribute('data-live', live);
          node.src = live;                 /* MJPEG 不需要破缓存时间戳 */
        }
      } else {
        box.className = 'cam-thumb';
        node.removeAttribute('data-live');
        var src = camStamp(camSrc(id));
        if (src) node.src = src;
      }
    }
  }

  /* 卡片右侧迷你历史曲线：每张卡只拉一次（5 分钟内复用缓存），
     走 backend.restHistory（真机是 /api/history/period，模拟器造正弦波）。
     用 innerHTML 拼 <svg> 而不是 SVG DOM API —— 这台 WebView 的 SVGElement
     没有 matches/classList，走属性判断最稳。 */
  var SPARK_HOURS = 6;          /* 卡片里只关心最近 6 小时 */
  var SPARK_TTL = 5 * 60 * 1000;
  var SPARK_W = 96;
  var SPARK_H = 34;
  var SPARK_PAD = 3;

  function sparkSvg(list) {
    var r = historyPoints(list, SPARK_W, SPARK_H, SPARK_PAD);
    if (!r.points) return '';
    var base = SPARK_H - SPARK_PAD;
    var x0 = SPARK_PAD;
    var x1 = SPARK_W - SPARK_PAD;
    return '<svg class="t-spark-svg" viewBox="0 0 ' + SPARK_W + ' ' + SPARK_H + '" preserveAspectRatio="none">' +
      '<polygon class="t-spark-area" points="' + r.points + ' ' + x1 + ',' + base + ' ' + x0 + ',' + base + '"/>' +
      '<polyline class="t-spark-line" points="' + r.points + '"/>' +
      '</svg>';
  }

  function sparkPaint() {
    if (!el.grid || !el.grid.querySelectorAll) return;
    /* 暗屏时曲线看不见，历史请求整夜白发 */
    if (S.dimOn) return;
    /* 同上：隐藏网格时不必每 20 秒给每张卡发一次历史请求 */
    if (document.body && document.body.className.indexOf('sheet-open') > -1) return;
    S.sparkCache = S.sparkCache || {};
    S.sparkBusy = S.sparkBusy || {};
    /* 一轮最多发两条历史请求：一次 20 张卡并发打满桥的线程池，老板子上会卡 UI */
    var inflight = 0;
    for (var bk in S.sparkBusy) if (S.sparkBusy[bk]) inflight++;
    var nodes = el.grid.querySelectorAll('.t-spark');
    for (var i = 0; i < nodes.length; i++) {
      var box = nodes[i];
      var id = box.getAttribute('data-spark');
      if (!id) continue;
      /* 隐藏的（非数值型/不可用）不拉历史，省得给每张卡都发一次请求 */
      if (box.className && box.className.indexOf('none') >= 0) continue;
      var now = new Date().getTime();
      var hh = (S.sparkHours && S.sparkHours[id]) || SPARK_HOURS;
      var c = S.sparkCache[id];
      if (c && c.hours === hh && now - c.at < SPARK_TTL) {
        if (box.getAttribute('data-h') !== c.html) {
          box.setAttribute('data-h', c.html);
          box.innerHTML = c.html;
          box.className = c.html ? 't-spark' : 't-spark none';
        }
        continue;
      }
      if (S.sparkBusy[id]) continue;
      if (!S.backend || !S.backend.restHistory) continue;
      if (inflight >= 2) continue;      /* 本轮并发上限，剩下的下一轮（20 秒后）再拉 */
      inflight++;
      S.sparkBusy[id] = 1;
      (function (sid, hours) {
        S.backend.restHistory(sid, hours, function (list) {
          var html = sparkSvg(list);
          S.sparkCache[sid] = { at: new Date().getTime(), html: html, hours: hours };
          S.sparkBusy[sid] = 0;
          sparkDraw(sid, html);
        }, function () {
          S.sparkBusy[sid] = 0;
          S.sparkCache[sid] = { at: new Date().getTime(), html: '', hours: hours };
          sparkDraw(sid, '');
        });
      })(id, hh);
    }
  }

  /* 回调到达时按 id 直接找节点：旧实现每次都 querySelectorAll 扫一遍网格再比属性。
     节点表由 sparkPaint/renderGrid 重建（网格重建后旧节点没了，下次再扫一次）。 */
  var sparkNodes = null;
  function sparkDraw(id, html) {
    if (!sparkNodes) {
      sparkNodes = {};
      if (el.grid && el.grid.querySelectorAll) {
        var nodes = el.grid.querySelectorAll('.t-spark');
        for (var i = 0; i < nodes.length; i++) {
          var sid = nodes[i].getAttribute('data-spark');
          if (sid) sparkNodes[sid] = nodes[i];
        }
      }
    }
    var box = sparkNodes[id];
    if (!box || !box.parentNode) { sparkNodes = null; return; }
    if (box.getAttribute('data-h') === html) return;
    box.setAttribute('data-h', html);
    box.innerHTML = html;
    box.className = html ? 't-spark' : 't-spark none';
  }

  function camPaintBig() {
    var img = el.sheetInner && el.sheetInner.querySelector ? el.sheetInner.querySelector('.cam-big') : null;
    if (!img) return;
    var id = S.sheetEntity;
    if (!id) return;
    img.src = camStamp(camSrc(id));
  }

  function camBigLoop(on) {
    clearInterval(S.camBigTimer);
    S.camBigTimer = null;
    if (on) S.camBigTimer = setInterval(camPaintBig, 1200);
  }

  /** 卡片类名：tileHtml 与 updateTile 共用同一套拼法（原来两处各写一遍，改一处就会漏另一处） */
  function tileClass(tile, o) {
    var span = o.span, rows = o.rows;
    var tiny = span === 1 && rows === 1;
    var half = rows < 1;
    var cls = 'tile type-' + tile.type + ' mode-' + iconMode(tile) + (o.na ? ' na' : '') +
      (tiny ? ' tiny' : '') + (half ? ' half' : '') +
      (o.notAdded ? ' not-added' : '') + (o.on ? ' on' : '') +
      (span > 1 ? ' span-' + span : '') + (rows > 1 ? ' rows-' + rows : '');
    if (o.selected) cls += ' selected';
    if (o.picked) cls += ' picked';
    /* 空调模式语义 class：制冷/制热/除湿/送风各一种色，状态推送重排时自动跟随 */
    if (tile.type === 'climate') {
      var mst = stateOf(tile.entity);
      if (mst && mst !== 'unavailable' && mst !== 'unknown') cls += ' climate-' + mst;
    }
    return cls;
  }

  /* HA tile 卡副行：数值类先走 valHtml 读数（subText 对温度只回「温度传感器」这种废话），
     其余走 subText（状态词 + 多久之前），灯/开关补「开/关」，窗帘走 COVER_STATE，兜底 on/off 词 */
  function stripState(tile, st, attrs) {
    if (isNa(st)) return '离线';
    if (isNumberSensor(tile, attrs) && !binarySensor(tile)) return valHtml(tile, st, attrs) || '';
    var s = subText(tile, st, attrs);
    if (s) return s;
    if (binarySensor(tile) || tile.type === 'select' || tile.type === 'number') {
      return valHtml(tile, st, attrs) || '';
    }
    if (tile.type === 'light' || tile.type === 'switch') return st === 'on' ? '开' : '关';
    if (tile.type === 'cover') return COVER_STATE[st] || st;
    return st === 'on' ? '开' : st === 'off' ? '关' : st;
  }

  function tileHtml(item) {
    var tile = item.tile;
    var span = cardSpan(tile.entity, num(prefs().cols, 4), tile);
    /* 行跨度不再是编辑态专属：默认尺寸也会让摄像头/温湿度计占两行 */
    var rows = cellRows(tile);
    var notAdded = S.editing && !cardVisible(tile.entity);
    /* 批量选择时不做拉伸：整张卡都要能点（否则 88px 的拉伸角区把小球卡吃掉大半） */
    var grabbable = S.editing && !notAdded && !S.bulk;
    var mode = iconMode(tile);
    /* 1×1 用哪套模板只跟尺寸有关，跟编辑态无关：进编辑只多一圈虚线框（不再显示「1× · 半高」
       角标——拉伸角本来就把卡片实时改大小，尺寸弹层也有当前尺寸，角标只是噪音），
       图标/圆钮必须和平时一模一样，否则看起来像两套 UI */
    var tiny = span === 1 && rows === 1;
    /* 半高卡（1×½）：一行只放得下「图标 + 名称」（读数卡再加一个值），像一条列表项 */
    var half = rows < 1;
    var cls = tileClass(tile, { span: span, rows: rows, na: isNa(stateOf(tile.entity)), notAdded: notAdded });
    var grip = grabbable ? '<div class="t-grip" data-grip="' + esc(tile.entity) + '"></div>' : '';
    /* 编辑态工具条只剩「+ 添加」（没加入的卡）；已加入的卡不再挂任何东西 */
    var tools = S.editing && notAdded
      ? '<div class="t-tools">' +
          '<button class="t-tool t-add" data-act="card-add">+ 添加</button>' +
        '</div>'
      : '';
    /* 整卡钩子：插件返回整个卡体（小米式卡片：作者自由排样式），
       核心只包外框（尺寸类、data-entity、编辑工具、拖把手） */
    var defH = HC.find(tile, { span: span, rows: rows });
    /* 插件整卡钩子可以弃权（半高列表行这类宿主模板）：返回空就落回宿主默认排版 */
    var bodyH = defH && defH.html
      ? defH.html(tile, stateOf(tile.entity), attrsOf(tile.entity),
        { span: span, rows: rows, tiny: tiny, half: half, editing: !!S.editing })
      : '';
    /* 手选脸对当前尺寸弃权（如半高脸被拉回 1×1）：回落 autoPick 的尺寸脸，
       而不是落宿主模板——否则卡面与风格弹层「当前」对不上（实测厕所灯 pid 残留半高脸） */
    if (!bodyH && defH && editState().pid && editState().pid[tile.entity] === defH.id) {
      var alt = HC.autoPick(tile, { span: span, rows: rows });
      if (alt && alt !== defH && alt.html) {
        bodyH = alt.html(tile, stateOf(tile.entity), attrsOf(tile.entity),
          { span: span, rows: rows, tiny: tiny, half: half, editing: !!S.editing });
        if (bodyH) defH = alt;
      }
    }
    if (bodyH) {
      /* 灯卡染色：实体有色（rgb_color）优先跟实体色；否则用插件声明的设计色相 tint；
         都没有就落回全局 --lv-warm 琥珀。色相以三元组写进卡根，族内 CSS 的
         rgb(var(--lv-warm)) 全部跟着染，插件自身保持无色 */
      var tint = '';
      if (tile.type === 'light') {
        var ta = attrsOf(tile.entity);
        if (ta && ta.rgb_color && ta.rgb_color.length >= 3) tint = ta.rgb_color.join(',');
        else if (defH && defH.tint) tint = defH.tint;
      }
      /* 手机桌面式归一：卡面只放图形，名字由宿主统一渲染在卡片外下方（插件不再自排名字） */
      return '<div class="' + cls + ' ext" data-entity="' + esc(tile.entity) + '"' +
        (span > 1 ? ' data-span="' + span + '"' : '') + (rows > 1 ? ' data-rows="' + rows + '"' : '') +
        (tint ? ' style="--lv-warm:' + tint + '"' : '') + '>' +
        '<div class="t-surf">' + bodyH + '</div>' +
        /* 名字槽在卡内（半高脸自排 t-hname 赢首匹配）：宿主不再挂外标签，避免双名 */
        (bodyH.indexOf('data-role="cardname"') > -1 ? '' :
          '<div class="t-label" data-role="cardname">' + esc(displayName(tile)) + '</div>') +
        tools + grip + '</div>';
    }
    /* 半高条 = HA tile 卡横排：图标胶囊（状态色 20% 底）+ 名字/状态两行，
       行高 1 个 unit（≈ HA 的 56px 行高），单行省略号 */
    if (half) {
      var stH = stateOf(tile.entity), attrsH = attrsOf(tile.entity);
      return '<div class="' + cls + '" data-entity="' + esc(tile.entity) + '">' +
        '<span class="t-strip-ico" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</span>' +
        '<div class="t-strip-info">' +
          '<span class="t-strip-name" data-role="cardname">' + esc(displayName(tile)) + '</span>' +
          '<span class="t-strip-state' + (isNa(stH) ? ' muted' : '') + '" data-role="hstate">' + stripState(tile, stH, attrsH) + '</span>' +
        '</div>' + tools + grip + '</div>';
    }
    /* 1×1 只有两种读法（照用户手绘）：
       控制类 = 一个圆钮放在正中（图标就是可以按的东西），下面一行「状态 · 名称」；
       传感类 = 大字读数 + 单位放在正中，下面一行只有名称。 */
    if (tiny) {
      var stT = stateOf(tile.entity), attrsT = attrsOf(tile.entity);
      /* 读数和控制是两种卡：能读出可信数字的（传感器/空调/天气）用大字读数卡，
         其余（灯、开关、窗帘、摄像头、场景）用控制卡——圆钮就是可以按的东西。 */
      /* 选择/数字/音箱也是「读数卡」：当前挡位/数值/播放状态就是它的状态，圆钮颜色表达不了 */
      var tplOv = (editState().templates || {})[tile.entity];
      var readTiny = tplOv ? (tplOv === 'read') :
        (isNumberSensor(tile, attrsT) || binarySensor(tile) || tile.type === 'climate' || tile.type === 'weather' ||
        tile.type === 'select' || tile.type === 'number' || tile.type === 'media' || tile.type === 'tracker');
      /* 控制卡只写名称：圆钮的颜色就是状态，不需要再写一个「开」 */
      var line = '<div class="t-line' + (readTiny ? ' t-line-c' : '') + '" data-role="cardname">' + esc(displayName(tile)) + '</div>';
      var core = readTiny
        ? '<div class="t-core"><div class="t-big' + (isNa(stT) ? ' muted' : '') + '" data-role="val">' + tinyRead(tile, stT, attrsT) + '</div></div>' + line
        : '<div class="t-core"><div class="t-round" data-role="ico" data-icon="' + esc(iconFor(tile)) + '">' + svg(iconFor(tile)) + '</div></div>' + line;
      return '<div class="' + cls + '" data-entity="' + esc(tile.entity) + '">' + core + tools + grip + '</div>';
    }
    return '<div class="' + cls + '" data-entity="' + esc(tile.entity) + '"' +
      (span > 1 ? ' data-span="' + span + '"' : '') + (rows > 1 ? ' data-rows="' + rows + '"' : '') + '>' +
      /* HA 参考版式：表卡（meter）图标素色靠右上、名称居左；控制类照米家左图标右电源钮 */
      '<div class="tile-head">' +
      (mode === 'meter'
        ? '<div class="t-id"><div class="t-name">' + esc(displayName(tile)) + '</div>' +
          '<div class="t-sub" data-role="sub"></div></div>' + icoWrap(tile, mode, S.editing)
        : icoWrap(tile, mode, S.editing) +
          '<div class="t-id"><div class="t-name">' + esc(displayName(tile)) + '</div>' +
          '<div class="t-sub" data-role="sub"></div></div>' +
          (S.editing || !powerable(tile)
            ? ''
            : '<button class="t-power" data-act="toggle" title="开关">' + svg('power') + '</button>')) +
      '</div>' +
      tools +
      '<div class="tile-mid">' + midHtml(tile, { span: span, rows: rows }) + '</div>' +
      grip +
      '</div>';
  }

  /* 每张卡的子节点引用缓存：状态推送每秒多次，updateTile 每次要查 8 个 data-role，
     查一次缓存到 node.__c，之后直接命中。renderGrid 重建 innerHTML 会换新节点，缓存随之重建。 */
  function tileChild(node, sel) {
    var c = node.__c || (node.__c = {});
    var v = c[sel];
    if (v === undefined) v = c[sel] = node.querySelector(sel);
    return v;
  }

  /** 图标与刻度：只在真的变了才写 DOM（每 6 秒一次的状态推送不该反复重建节点） */
  function paintTileIcon(ico, tile, st, attrs, tiny, half) {
    var icoName = iconFor(tile);
    if (ico.getAttribute('data-icon') !== icoName) {
      ico.setAttribute('data-icon', icoName);
      /* 仪表模式的块底有一根细刻度，重建字形时要一起补回来（1×1 圆钮和半高条里没有刻度） */
      ico.innerHTML = svg(icoName) + (iconMode(tile) === 'meter' && !tiny && !half ? '<i><b></b></i>' : '');
    }
    /* 刻度表示读数深浅：只在数值真的动了才写 style，不每推送都写 */
    var lvl = (tiny || half) ? NaN : meterLevel(tile, st, attrs);
    var lvStr = isNaN(lvl) ? '0%' : Math.round(lvl * 100) + '%';
    if (ico.getAttribute('data-lvl') !== lvStr) {
      ico.setAttribute('data-lvl', lvStr);
      ico.style.setProperty('--lvl', lvStr);
    }
    /* 没有可信区间（门磁、人体感应、PM2.5 这类）就把刻度整根藏掉：
       一根空槽会让人以为读数坏了 */
    var meterBar = ico.querySelector('i');
    var md = isNaN(lvl) ? 'none' : '';
    if (meterBar && meterBar.style.display !== md) meterBar.style.display = md;
  }

  /** 读数节点（大字 val / 半高 hval）：只在类名或内容真的变了才写 DOM */
  function paintReadout(el, cls, html) {
    if (el.className !== cls) el.className = cls;
    if (el.innerHTML !== html) {
      el.innerHTML = html;
      /* 读数变了弹一下：传感器/亮度推送时让人看见数字动了 */
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
      (function (n) { setTimeout(function () { n.classList.remove('pop'); }, 280); })(el);
    }
  }

  /** 百分比进度条：关着就画到 0（但条还在，点一下就能把灯调亮）。
      正在被手指拖的那一条不跟服务器回包走，否则拖到一半会被拉回去。
      不支持调光的灯（onoff）把条藏掉——骨架是渲染时就画好的，所以这里只切显隐。 */
  function paintTileBar(pbar, tile, st, attrs) {
    var pm = pctMeta(tile, attrs);
    if (!pm) {
      if (pbar.style.display !== 'none') pbar.style.display = 'none';
      return;
    }
    if (pbar.style.display === 'none') pbar.style.display = '';
    /* 拖动中：按实体判断（DOM 可能已被重建）
       刚松手 1.2s 内：HA 会把 brightness 的过渡中间值一条条推回来，
       照画就会出现「松手后自己往回弹」，所以给一个静默窗口。
       但关灯不算「中间值」——灯都关了，条必须立刻画到 0。 */
    var dragNow = S.pctDrag && S.pctDrag.entity === tile.entity;
    var holding = S.pctHold && S.pctHold.entity === tile.entity && Date.now() < S.pctHold.until;
    /* 0.7.109：HA 已经到目标（差 ≤3%）就提前放行，不等窗口走完 */
    if (holding && S.pctHold.target != null && Math.abs(pm.pct - S.pctHold.target) <= 3) holding = false;
    if (!dragNow && (st !== 'on' || !holding)) setBarPct(pbar, st === 'on' ? pm.pct : 0);
  }

  function updateTile(node, item) {
    if (!node) return;
    var tile = item.tile, st = stateOf(tile.entity), attrs = attrsOf(tile.entity);
    /* 保留 span-N（卡片宽度）与 selected（编辑态选中），否则每次状态推送都会把宽度/选中抹掉 */
    /* updateTile 每次状态推送都跑一次：尺寸直接用手里的 tile 算，不再按实体反查 */
    var sp = cardSpan(tile.entity, num(prefs().cols, 4), tile);
    var rw = cellRows(tile);
    var tiny = sp === 1 && rw === 1;
    var half = rw < 1;
    var tcls = tileClass(tile, {
      span: sp, rows: rw, na: isNa(st), on: isOn(tile),
      selected: S.tileSel === node && node.className.indexOf('selected') >= 0,
      /* 批量选择也存着：状态包一来就会重写 className，不补回来勾选就没了 */
      picked: !!(S.bulk && S.bulkSel[tile.entity]),
    });
    /* 开关弹跳动画类：状态推送重写 className 时保留，否则动画会被抹掉 */
    if (node.classList.contains('just-toggled')) tcls += ' just-toggled';
    if (node.classList.contains('sensor-pop')) tcls += ' sensor-pop';
    /* 整卡钩子的透明外框类同样要保留，否则第一次状态推送就把 ext 抹掉 */
    if (node.classList.contains('ext')) tcls += ' ext';
    if (node.className !== tcls) {
      /* 开关状态翻转：弹一下图标，让人看见「我按的这个变了」 */
      var wasOn = node.className.indexOf(' on') >= 0;
      var isOnNow = tcls.indexOf(' on') >= 0;
      node.className = tcls;
      if (wasOn !== isOnNow) {
        node.classList.add('just-toggled');
        (function (n) { setTimeout(function () { n.classList.remove('just-toggled'); }, 350); })(node);
        var pw = tileChild(node, '.t-power');
        if (pw) { pw.classList.add('pulse'); (function (p) { setTimeout(function () { p.classList.remove('pulse'); }, 450); })(pw); }
      }
    }
    /* 二元传感器（门磁/人体/漏水）状态翻转：整卡轻弹一下（isOn 不含 door/window，
       所以开关那套 just-toggled 不覆盖，单独一套反馈） */
    if (binarySensor(tile) && !isNa(st)) {
      var prevSt = node.getAttribute('data-st');
      if (prevSt !== null && prevSt !== st) {
        node.classList.add('sensor-pop');
        (function (n) { setTimeout(function () { n.classList.remove('sensor-pop'); }, 350); })(node);
      }
      node.setAttribute('data-st', st);
    }
    var raw3 = accentFor(tile);
    var tacc = themeAcc(raw3);
    if (node.getAttribute('data-accent') !== tacc) {
      node.setAttribute('data-accent', tacc);
      node.style.setProperty('--accent', tacc);
      node.style.setProperty('--acc-c', accContainer(raw3));
      node.style.setProperty('--acc-line', accLine(raw3));
    }

    /* 图标与数值只在真的变了才写 DOM：每 6 秒一次的状态推送不该反复重建节点 */
    var ico = tileChild(node, '[data-role="ico"]');
    if (ico) paintTileIcon(ico, tile, st, attrs, tiny, half);

    var val = tileChild(node, '[data-role="val"]');
    if (val) {
      /* 1×1 传感卡用大字读数（t-big），宽卡还是原来的 t-val；
         数值渲染可被卡片插件的 val 钩子接管（插件化二期） */
      var dots = selDotsHtml(tile, st, attrs);
      if (dots) paintReadout(val, 't-dots', dots);
      else {
        var dv = HC.find(tile, { span: sp, rows: rw });
        var vh = (dv && dv.val) ? dv.val(tile, st, attrs) : valHtml(tile, st, attrs);
        paintReadout(val, tiny ? 't-big' + (isNa(st) ? ' muted' : '') : valClass(tile, st), vh);
      }
    }

    /* 半高条副行（HA tile 卡两行文字的第二行） */
    var hstate = tileChild(node, '[data-role="hstate"]');
    if (hstate) {
      paintReadout(hstate, 't-strip-state' + (isNa(st) ? ' muted' : ''), stripState(tile, st, attrs));
    }

    var pbar = tileChild(node, '[data-role="pbar"]');
    if (pbar) paintTileBar(pbar, tile, st, attrs);

    /* HA 参考：空调卡面弧环随状态推送重画（值弧 d + knob 位置 + 圆心模式字） */
    var carc = tileChild(node, '[data-role="carcv"]');
    if (carc) paintArcCard(node, tile, st, attrs);

    /* 传感器曲线：只有数值型传感器才显示，第一次露出来时立刻补画 */
    var spk = tileChild(node, '.t-spark');
    if (spk) {
      var wantSpark = isNumberSensor(tile, attrs) && !isNa(st);
      var scls = wantSpark ? 't-spark' : 't-spark none';
      if (spk.className !== scls) spk.className = scls;
      if (wantSpark && !spk.getAttribute('data-h')) setTimeout(sparkPaint, 30);
    }

    var sub = tileChild(node, '[data-role="sub"]');
    if (sub) {
      var stxt = subText(tile, st, attrs);
      /* 名称下面那行是「房间 · 状态」；单房间视图里 item.room 为空，就只留状态。
         传感器那种「人体感应 | 人体感应」和名称重复的写法直接省掉。 */
      if (stxt && stxt === displayName(tile)) stxt = '';
      var meta = item.room ? (stxt ? item.room + ' · ' + stxt : item.room) : stxt;
      if (sub.textContent !== meta) sub.textContent = meta;
    }

    /* 1×1 卡片下方只有名称：状态由圆钮的颜色负责，不再写状态词 */
    var cn = tileChild(node, '[data-role="cardname"]');
    if (cn) {
      var cnname = displayName(tile);
      if (cn.textContent !== cnname) cn.textContent = cnname;
    }

    var set = tileChild(node, '[data-role="set"]');
    if (set) {
      if (tile.type === 'climate') {
        var cur = num(attrs.current_temperature, NaN);
        set.textContent = isNaN(cur) ? '设定温度' : '室温 ' + cur.toFixed(1) + '°';
      } else if (tile.type === 'cover') {
        set.textContent = hasPosition(attrs) ? '位置 ' + Math.round(num(attrs.current_position, 0)) + '%' : '';
      }
    }

    /* 插件增量更新钩子：卡面自定义节点（变体 SVG 等）随状态推送更新 */
    var dvP = HC.find(tile, { span: sp, rows: rw });
    if (dvP && dvP.paint) {
      dvP.paint(node, st, attrs, { span: sp, rows: rw, tiny: tiny, half: half });
    }
  }

  /* ---------------- 列表渲染 ---------------- */
  /* 记住上次看的房间：每天凌晨静默重载后不该跳回「全部」 */
  function savedRoom() {
    try { return localStorage.getItem('hc.room') || ''; } catch (e) { return ''; }
  }
  function saveRoom(id) {
    try { localStorage.setItem('hc.room', id); } catch (e) { }
  }

  /* 记住最后看的页面：应用被杀掉/重启后回到同一页（主页面还是设置页、设置页里哪个标签）。
     每次切换就立刻写盘，进程被临时杀掉也不丢最后一次状态 */
  function lastPageRead() {
    try { return JSON.parse(localStorage.getItem('hc.lastPage') || 'null') || null; } catch (e) { return null; }
  }
  function lastPageWrite(view, tab) {
    try { localStorage.setItem('hc.lastPage', JSON.stringify({ view: view || 'main', tab: tab || '' })); } catch (e) { }
  }

  /* 所有「用户配置」的读写都收口到 store.js（window.HCStore）：
     面板里改的东西要能一键存成文件、同步进 HA 账户，所以不再直接碰 localStorage */
  function storeRaw(key) { try { return (window.HCStore ? window.HCStore.get(key) : '') || ''; } catch (e) { return ''; } }
  function storeWrite(key, raw) { try { if (window.HCStore) window.HCStore.set(key, raw); } catch (e) { } }
  function storeJSON(key, def) { try { return window.HCStore ? window.HCStore.getJSON(key, def) : def; } catch (e) { return def; } }

  /* ---- 房间可见性：墙上只看常用的几个房间，其余在设置里关掉 ---- */
  var HIDDEN_KEY = 'hc.hidden';
  /* 缓存：这两个函数在每次状态推送里会被调很多次，localStorage 读+JSON.parse 不必每次都做 */
  var hiddenRaw = null, hiddenList = null;

  function hiddenRooms() {
    try {
      var raw = storeRaw('hidden');
      if (raw === hiddenRaw && hiddenList) return hiddenList;
      var arr = raw ? JSON.parse(raw) : [];
      hiddenRaw = raw;
      hiddenList = Array.isArray(arr) ? arr : [];
      return hiddenList;
    } catch (e) { return []; }
  }

  function saveHidden(list) {
    hiddenRaw = null;
    hiddenList = null;
    storeWrite('hidden', JSON.stringify(list || []));
  }


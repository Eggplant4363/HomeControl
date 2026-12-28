/* hc-diag：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 诊断面板（长按左上角时间） ---------------- */
  function maskToken(tk) {
    if (!tk) return '（未设置）';
    var s = String(tk);
    return s.length <= 6 ? '••••' : '••••' + s.slice(-4);
  }

  /* 设备自己连在哪个网：上墙后最容易出错的就是「平板连错了 Wi-Fi」 */
  function netText() {
    var b = window.AndroidBridge;
    if (!b || !b.netInfo) return '—';
    var r = null;
    try { r = JSON.parse(b.netInfo()); } catch (e) { return '—'; }
    if (!r) return '—';
    return (r.ip || '无 IP') + (r.ssid ? ' · ' + r.ssid : ' · 未连 Wi-Fi');
  }

  /** 长时间挂墙看有没有内存/DOM 泄漏：节点数只涨不跌就要查渲染路径 */
  /** DOM 节点基线：挂墙长跑时用来自检「有没有越画越多」 */
  function nodeCount() { return document.getElementsByTagName('*').length; }
  function checkMemGuard(manual) {
    if (!S.nodeBase) S.nodeBase = nodeCount();
    var ratio = num((cfg.memGuard && cfg.memGuard.ratio), 1.6);
    var extra = num((cfg.memGuard && cfg.memGuard.extra), 80);
    var n = nodeCount();
    var limit = Math.round(S.nodeBase * ratio) + extra;
    if (manual || n > limit) actLog('mem ' + n + '/' + S.nodeBase + ' limit ' + limit + (n > limit ? ' RELOAD' : ''));
    if (n > limit) {
      S.nodeBase = n;
      toast('页面节点异常增多，正在重载…');
      setTimeout(function () { location.reload(); }, 1200);
    }
  }
  function memText() {
    var nodes = 0;
    try { nodes = nodeCount(); } catch (e) { }
    S.memSamples = (S.memSamples || 0) + 1;
    S.memFirst = S.memFirst || nodes;
    return nodes + ' 节点（首次 ' + S.memFirst + '） · 渲染 ' + (S.renderCount || 0) + ' 次';
  }

  function appVer() {
    try {
      var b = window.AndroidBridge;
      if (!b || !b.info) return '（web 预览）';
      var d = JSON.parse(b.info() || '{}');
      return (d.ver || '?') + ' · ' + (d.model || '?');
    } catch (e) { return '?'; }
  }

  function diagRows() {
    var ua = navigator.userAgent || '';
    var m = ua.match(/Chrome\/[\d.]+/);
    var ha = readHaFile() || {};
    var mode = S.real ? '真实 HA' : '模拟数据';
    var conn = S.status ? (S.status.connected ? '已连接' : (S.status.text || '未连接')) : '—';
    var tiles = 0;
    (cfg.rooms || []).forEach(function (r) { tiles += (r.tiles || []).length; });
    var url = ha.url || (cfg.ha && cfg.ha.url) || '—';
    var rows = [
      ['模式', mode],
      ['版本', appVer()],
      ['HA 地址', haHttpBase(url) || '（未设置）'],
      ['令牌', maskToken(ha.token)],
      ['连接', conn],
      ['连通测试', probeText(S.lastProbe)],
      ['布局', S.real ? ((cfg.rooms || []).length + ' 个房间 / ' + tiles + ' 张卡') : ((cfg.rooms || []).length + ' 个房间 / ' + tiles + ' 张卡')],
      ['实体', String(Object.keys(S.states || {}).length) + ' 个'],
      ['内存', memText()],
      ['网络', netText()],
      ['视口', window.innerWidth + '×' + window.innerHeight + ' @' + (window.devicePixelRatio || 1) + 'x'],
      ['内核', (m ? m[0] : '未知') + ' / ' + (ua.indexOf('wv') > -1 ? 'WebView' : '浏览器')],
      ['最近错误', S.lastErr || '无']
    ];
    var html = '';
    rows.forEach(function (r) {
      html += '<div class="diag-row"><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b></div>';
    });
    return html;
  }

  function diagSheetHtml() {
    return '<div class="cfg-head">设备与连接诊断</div>' +
      '<div class="diag">' + diagRows() + '</div>' +
      '<div class="cfg-actions">' +
      '<button class="btn primary" data-act="diag-reload">重新加载</button>' +
      '<button class="btn" data-act="diag-cache">清缓存并重载</button>' +
      '<button class="btn" data-act="diag-probe">测试连接</button>' +
      '<button class="btn" data-act="diag-cfg">连接设置</button>' +
      '<button class="btn" data-act="diag-panel">设置</button>' +
      '<button class="btn" data-act="diag-mock">回模拟数据</button>' +
      '<button class="btn" data-act="close">关闭</button>' +
      '</div>';
  }

  function refreshDiagProbe() {
    var ha = readHaFile() || {};
    var box = el.sheetInner.querySelector('.diag');
    if (!box) return;
    checkMemGuard(true);
    if (!S.real) { S.lastProbe = null; box.innerHTML = diagRows(); return; }
    var url = haHttpBase(ha.url || (cfg.ha && cfg.ha.url) || '');
    var token = normalizeToken(ha.token || (cfg.ha && cfg.ha.token) || '');
    var pr = probeHa(url, token);
    S.lastProbe = pr;
    box.innerHTML = diagRows();
  }


/* hc-settings：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------- 整页设置视图（替代 fixed 弹层，见 README「设置页滚动」） ---------- */
  /* 设置页的宿主：整页视图优先，没有 #view（老结构/兜底）时退回 fixed 弹层 */
  /** 只改被点击那一行按钮的选中态（不重建 DOM，老机器上也不会丢焦点） */
  function markSeg(key, btn) {
    var row = btn && btn.parentNode;
    if (!row || !row.children) return;
    for (var i = 0; i < row.children.length; i++) {
      var b = row.children[i];
      if (!b || b.className === undefined) continue;
      var on = b === btn;
      var cls = 'seg' + (on ? ' on' : '');
      var wasOn = b.className.indexOf('on') >= 0;
      if (b.className !== cls) b.className = cls;
      if (on && !wasOn) { b.classList.remove('seg-pop'); void b.offsetWidth; b.classList.add('seg-pop'); (function (n) { setTimeout(function () { n.classList.remove('seg-pop'); }, 250); })(b); }
    }
  }

  function settingsHost() {
    return (S.sheetShow === 'panel' && el.view) ? el.view : el.sheetInner;
  }

  /* panel/js/update.js 的状态变了就调这里：只换设置页里「升级」那一块。
     整页重建会把用户的滚动位置和按钮焦点一起掀掉，检查更新时尤其明显 */
  window.__hcUpdRepaint = function () {
    if (!window.HCUpdate) return;
    var host = settingsHost();
    if (!host) return;
    var box = host.querySelector('#updSec') || $('updSec');
    if (!box || !box.parentNode) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = window.HCUpdate.sectionHtml();
    var fresh = tmp.firstChild;
    if (fresh && fresh.nodeType === 1) box.parentNode.replaceChild(fresh, box);
  };

  function openSettingsView() {
    if (!el.view) { openPanelSheet(); return; }
    S.sheetShow = 'panel';
    S.sheetItem = null;
    S.sheetEntity = null;
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    el.view.innerHTML = panelSheetHtml();
    el.view.className = 'view show panes';
    el.view.scrollTop = 0;
    lastPageWrite('settings', settingsTab());
    actLog('settings view open');
  }

  function closeSettingsView() {
    if (!el.view) { closeSheet(); return; }
    S.sheetShow = null;
    lastPageWrite('main');
    el.view.className = 'view';
    setTimeout(function () {
      if (el.view && el.view.className.indexOf('show') < 0) el.view.innerHTML = '';
    }, 60);
    freezeGrid(false);
    actLog('settings view close');
  }

  function openPanelSheet() {
    S.sheetItem = null;
    S.sheetEntity = null;
    freezeGrid(true);
    el.sheetInner.innerHTML = panelSheetHtml();
    if (el.sheetInner) el.sheetInner.scrollTop = 0;
    S.sheetOpenedAt = Date.now();
    lastPageWrite('settings', settingsTab());
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
  }

  function toggleRoom(id) {
    var hid = hiddenRooms();
    var i = hid.indexOf(id);
    if (i > -1) hid.splice(i, 1); else hid.push(id);
    saveHidden(hid);
    actLog('room ' + id + ' ' + (i > -1 ? 'show' : 'hide'));
    /* 只改这一行的按钮，不重建整张弹层 */
    var host = settingsHost();
    var btn = (host && host.querySelector) ? host.querySelector('.p-sw[data-act="room-toggle:' + id + '"]') : null;
    if (btn) {
      var off = hid.indexOf(id) > -1;
      btn.className = 'p-sw' + (off ? '' : ' on');
      btn.innerHTML = off ? '已隐藏' : '显示中';
    } else {
      if (host) host.innerHTML = panelSheetHtml();
      S.sheetOpenedAt = Date.now();
    }
    renderTabs();
    if (S.room !== 'all' && hid.indexOf(S.room) > -1) { S.room = 'all'; markTabs(); }
    renderGrid(true);
  }

  function openSceneSheet() {
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = sceneSheetHtml();
    S.sheetOpenedAt = Date.now();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
  }

  function openDiagSheet() {
    freezeGrid(true);
    if (el.app) el.app.style.background = 'var(--bg-deep)';
    S.sheetItem = null;
    S.sheetEntity = null;
    el.sheetInner.innerHTML = diagSheetHtml();
    el.mask.className = 'mask show';
    el.sheet.className = 'sheet show';
    /* 探活会阻塞几秒，先出页面再测，避免弹层迟迟不出现 */
    setTimeout(refreshDiagProbe, 80);
  }

  function reloadSoon(why) {
    toast(why || '正在重新加载…');
    setTimeout(function () { location.reload(); }, 600);
  }
  /* 编辑工具条：按钮在 #editBar 里，不一定和 el.grid 同父，单独用事件委托
     挂在 document 上，避免绑在还不在文档里的元素上导致点了没反应 */
  function onEditBarClick(ev) {
    var node = ev.target;
    while (node && node !== document) {
      if (node.getAttribute && node.getAttribute('data-act')) break;
      node = node.parentNode;
    }
    if (!node || node === document) return;
    var a = node.getAttribute('data-act');
    if (a !== 'edit-add' && a !== 'edit-done') return;
    ev.stopPropagation();
    if (a === 'edit-add') { openAddSheet(); return; }
    if (a === 'edit-done') { exitEdit(); return; }
  }

/* 设置页（整页视图）与所有弹层共用同一套 data-act 路由 */
  function onSheetClick(ev) {
      var actEl = closest(ev.target, null, 'data-act');
      if (!actEl) return;
      var act = actEl.getAttribute('data-act');
      if (act.indexOf('add-open:') === 0) { S.addDev = act.slice(9); paintSheet(addSheetHtml()); return; }
      /* 二级菜单：换标签页只重建设置页（内容少，重建比逐行改省事），滚动回到顶 */
      if (act === 'settings-tab') {
        S.settingsTab = actEl.getAttribute('data-val');
        lastPageWrite('settings', S.settingsTab);
        /* 市场隐藏期间不拉索引：mktFetch 回来会整页重渲，进页面时图标/预览闪一下 */
        var th = settingsHost();
        if (th) th.innerHTML = panelSheetHtml();
        if (el.view && S.sheetShow === 'panel') el.view.scrollTop = 0;
        if (el.sheetInner) el.sheetInner.scrollTop = 0;
        actLog('settings tab ' + S.settingsTab);
        return;
      }
      if (act === 'mkt') { mktInstall(actEl.getAttribute('data-val')); return; }
      if (act === 'mkt-del') { mktDelete(actEl.getAttribute('data-val')); return; }

      /* pcfg 弹层没有 sheetItem，不能掉进下面的 !item 兜底 return：返回单独走 */
      if (act === 'span-close' && S.sheetShow === 'pcfg') { closeSheet(); return; }
      if (act.indexOf('pcfg-set:') === 0) {
        var cp = act.slice(9).split(':');
        HC.setCfg(cp[0], cp[1], cp[2], cp[3]);
        if (S.sheetShow === 'pcfg' && S.pcfgPid) el.sheetInner.innerHTML = pcfgSheetHtml(S.pcfgPid, S.pcfgCard);
        /* 卡面插件设置要立刻见效：重绘网格让 paint 拿到新 cfg */
        renderGrid(true);
        return;
      }
      if (act.indexOf('mkt-type:') === 0) {
        S.mktType = act.slice(9);
        var thM = settingsHost();
        if (thM) thM.innerHTML = panelSheetHtml();
        return;
      }
      if (act.indexOf('mkt-size:') === 0) {
        S.mktSize = act.slice(9);
        var thS = settingsHost();
        if (thS) thS.innerHTML = panelSheetHtml();
        return;
      }
      if (act === 'ent-refresh') { refreshEntities(false); return; }
      if (act.indexOf('log-') === 0) { diagAction(act); return; }
      if (act === 'diag-open') { if (S.sheetShow === 'panel') closeSettingsView(); else closeSheet(); setTimeout(openDiagSheet, 60); return; }
      if (act === 'diag-probe') { toast('正在测试连接…'); setTimeout(refreshDiagProbe, 60); return; }
      if (act === 'diag-reload') { reloadSoon('正在重新加载…'); return; }
      if (act === 'diag-cache') {
        try { localStorage.clear(); } catch (e) { }
        reloadSoon('已清缓存，正在重载…');
        return;
      }
      if (act === 'diag-cfg') { openConfigSheet(); return; }
      if (act === 'diag-mock') { clearConfig(); return; }
      if (act === 'guide-config') { dismissGuide(); openConfigSheet(); return; }
      if (act === 'guide-demo') { dismissGuide(); closeSheet(); toast('先看模拟数据；随时长按右上角填地址'); return; }
      if (act.indexOf('store-') === 0) {
        var repaintStore = function () { var sh = settingsHost(); if (sh) sh.innerHTML = panelSheetHtml(); };
        var show = function (ok, msg) { toast(msg); repaintStore(); };
        if (act === 'store-file') { window.HCStore.toFile(show); return; }
        if (act === 'store-load') { window.HCStore.fromFile(show); return; }
        if (act === 'store-push') { toast('正在备份本设备配置到 HA…'); window.HCStore.push(show); return; }
        if (act === 'store-pull') { window.HCStore.pull(show); return; }
      }
      if (act === 'cfg-save') { saveConfig(); return; }
      /* 49 多服务器：切换/删除/添加当前 */
      if (act.indexOf('ha-sw:') === 0 || act.indexOf('ha-del:') === 0) {
        var hl = readHaList() || { list: [], idx: 0 };
        var n = num(act.split(':')[1], 0);
        if (act.indexOf('ha-del:') === 0) {
          hl.list.splice(n, 1);
          if (hl.idx >= hl.list.length) hl.idx = Math.max(0, hl.list.length - 1);
          toast('已删除一台服务器');
        } else {
          hl.idx = n;
          toast('已切到 ' + ((hl.list[n] || {}).name || ('服务器 ' + (n + 1))));
        }
        writeHaList(hl);
        if (S.backend && S.backend.reconnect) S.backend.reconnect();
        openConfigSheet();
        return;
      }
      if (act === 'ha-add') {
        var hl2 = readHaList() || { list: [], idx: 0 };
        var curUrl = haHttpBase((S.ha && S.ha.url) || '');
        var curTok = (S.ha && S.ha.token) || '';
        hl2.list.push({ name: '服务器 ' + (hl2.list.length + 1), url: curUrl, token: curTok });
        hl2.idx = hl2.list.length - 1;
        writeHaList(hl2);
        toast('当前地址已入列（' + curUrl + '）');
        openConfigSheet();
        return;
      }
      if (act === 'cfg-mock') { clearConfig(); return; }
      /* MQTT 节：保存/停用由 HCMqtt 自己写文件并重启客户端，这里只重画弹层刷状态行 */
      if (act === 'mqtt-save') { if (window.HCMqtt) { HCMqtt.save(); var mh = settingsHost(); if (mh) mh.innerHTML = panelSheetHtml(); } return; }
      if (act === 'mqtt-off') { if (window.HCMqtt) { HCMqtt.disable(); var mo = settingsHost(); if (mo) mo.innerHTML = panelSheetHtml(); toast('已停用 MQTT'); } return; }
      if (act === 'rename-open') { openRename(); return; }
    if (act === 'rename-save') { saveRename(); return; }
    if (act === 'rename-cancel') { closeSheet(); return; }
    if (act === 'icon-open') { openIconSheet(); return; }
    if (act.indexOf('icon-set:') === 0) {
      if (S.sheetItem && S.sheetItem.tile) {
        setIcon(S.sheetItem.tile.entity, act.slice(9));
        renderGrid(true);
        el.sheetInner.innerHTML = iconSheetHtml(S.sheetItem.tile);
        toast('已改图标');
      }
      return;
    }
    if (act === 'icon-default') {
      if (S.sheetItem && S.sheetItem.tile) {
        setIcon(S.sheetItem.tile.entity, '');
        renderGrid(true);
        el.sheetInner.innerHTML = iconSheetHtml(S.sheetItem.tile);
        toast('已恢复默认图标');
      }
      return;
    }
    if (act === 'icon-done') { closeSheet(); return; }
    if (act === 'names-reset') { clearNames(); renderGrid(true); var nh = settingsHost(); if (nh) nh.innerHTML = panelSheetHtml(); toast('已恢复默认名称'); return; }
    /* 事件通知（notify.js）：动作一律由 app.js 路由回模块 */
    if (act === 'notify-toggle') { if (window.HCNotify) window.HCNotify.setCfg('on', actEl.getAttribute('data-val') === 'true'); repaintNotifySettings(); return; }
    if (act === 'notify-wake') { if (window.HCNotify) window.HCNotify.setCfg('wake', actEl.getAttribute('data-val') === 'true'); repaintNotifySettings(); return; }
    if (act === 'notify-add') { if (window.HCNotify) window.HCNotify.setPick(true); repaintNotifySettings(); return; }
    if (act === 'notify-pick-back') { if (window.HCNotify) window.HCNotify.setPick(false); repaintNotifySettings(); return; }
    if (act.indexOf('notify-pick:') === 0) { if (window.HCNotify) window.HCNotify.add(act.slice(12)); return; }
    if (act.indexOf('notify-cond:') === 0) { if (window.HCNotify) window.HCNotify.setCond(act.slice(12), actEl.getAttribute('data-val')); return; }
    if (act.indexOf('notify-remove:') === 0) { if (window.HCNotify) window.HCNotify.remove(act.slice(14)); return; }
    if (act === 'notify-clear') { if (window.HCNotify) window.HCNotify.clearLog(); repaintNotifyCenter(); return; }
    if (act === 'close') { if (S.sheetShow === 'panel' && el.view) closeSettingsView(); else closeSheet(); return; }
      if (act.indexOf('room-toggle:') === 0) { toggleRoom(act.slice(12)); return; }
      if (act === 'room-reset') {
        saveHidden([]);
        var rh = settingsHost();
        if (rh) rh.innerHTML = panelSheetHtml();
        renderTabs();
        renderGrid(true);
        toast('已恢复默认房间');
        return;
      }
      if (act === 'diag-panel') { if (el.view) closeSheet(); setTimeout(openSettingsView, 60); return; }
      if (act === 'edit-add') { openAddSheet(); return; }
      /* 添加卡片列表里点一行：这张卡加进去 / 拿掉（addToggle 自己重画并保住滚动，这里不再补一刀） */
      if (act.indexOf('add-toggle:') === 0) { addToggle(act.slice(11)); return; }
      if (act.indexOf('add-device:') === 0) { addDeviceToggle(act.slice(11)); return; }
    if (act.indexOf('add-open:') === 0) { S.addDev = act.slice(9); paintSheet(addSheetHtml()); return; }
    if (act === 'add-back') { S.addDev = ''; paintSheet(addSheetHtml()); return; }
      if (act === 'add-done') { closeSheet(); setTimeout(function () { toast('已保存'); }, 60); return; }
      if (act === 'add-room') {
        var rr = roomById(S.room);
        if (rr) { (rr.tiles || []).forEach(function (t) { if (t && t.entity) addToggle(t.entity); }); }
        return;
      }
      /* 这四个动作各自内部会重画弹层（refreshSheet 保住滚动），这里别再补一次 innerHTML */
      if (act === 'edit-all-on') { editAddAll(true); return; }
      if (act === 'edit-all-off') { editAddAll(false); return; }
      if (act.indexOf('edit-toggle:') === 0) { editToggle(act.slice(12)); return; }
      if (act === 'edit-tab-on') { editTabOn(); return; }
      if (act === 'edit-tab-off') { editTabOff(); return; }
      if (act === 'edit-done') { closeSheet(); setTimeout(function () { renderGrid(true); toast('已保存'); }, 60); return; }
      if (act === 'edit-mode') { closeSheet(); setTimeout(enterEdit, 60); return; }
      if (act === 'edit-exit') { closeSheet(); setTimeout(exitEdit, 60); return; }
      if (act === 'edit-tab-on') { editTabOn(); return; }
      if (act === 'edit-tab-off') { editTabOff(); return; }
      if (act === 'pick') {
        openPick(actEl.getAttribute('data-key'));
        return;
      }
      if (act === 'pref') {
        var pkey = actEl.getAttribute('data-key');
        setPref(pkey, actEl.getAttribute('data-val'));
        markSeg(pkey, actEl);
        repaintSegRow(pkey);
        if (pkey === 'cols' || pkey === 'size') { gridClassOnly(); }
        if (pkey === 'size') { setColumns(el.grid, num(prefs().cols, 4)); }
        else if (pkey === 'allCards') renderGrid(true);
        else if (pkey === 'sensors' || pkey === 'offline') renderGrid(true);
        if (pkey.indexOf('batt') === 0) battGuard();
        if (pkey === 'battSoft') applyBattSoft();
        if (pkey === 'entRefresh') scheduleEntityRefresh();
        if (pkey === 'awayScreen' || pkey === 'awayOff') applyScreenPolicy();
        if (pkey === 'animOff') applyAnimOff();
        if (pkey === 'cpuPerf') applyCpuPerf();
        if (pkey === 'battWhitelist') applyBattWhitelist();
        return;
      }
      if (act === 'screen-auth') {
        try {
          AndroidBridge.openWriteSettings();
          toast('在系统设置里允许「修改系统设置」，回来就能离家熄屏');
        } catch (e) { toast('打不开系统设置'); }
        return;
      }
      if (act === 'pref-reset') {
        resetPrefs();
        applyBattSoft();   /* 软件停充被重置回「关」：若正停充就恢复充电 */
        ['cols', 'size', 'sensors', 'offline', 'tap', 'undo', 'autoDim', 'bright', 'night', 'burn', 'awayScreen', 'awayOff', 'entRefresh', 'lyricSize', 'battLow', 'battHigh', 'battSoft', 'autoBriNight', 'nightBriStart', 'nightBriEnd', 'nightBri', 'autoBriAway', 'awayBri', 'briSensor', 'animOff', 'cpuPerf', 'battWhitelist'].forEach(repaintSegRow);
        scheduleEntityRefresh();
        applyScreenPolicy();
        autoBriPump(true);   /* 恢复默认后规则全关：把压着的亮度放回基线 */
        setBriLabel('bright', num(prefs().bright, 100) + '%');
        gridClassOnly();
        renderTabs();
        toast('已恢复默认设置');
        return;
      }
      if (act === 'open-cfg') { openConfigSheet(); return; }
      if (act === 'music-cfg') { openMusicCfgSheet(); return; }
      if (act === 'music-open') {
        if (S.sheetShow === 'panel') closeSettingsView(); else closeSheet();
        setTimeout(function () { if (window.MusicUI) window.MusicUI.open(); }, 140);
        return;
      }
      if (act === 'music-kind') { S.musicKindSel = actEl.getAttribute('data-val'); markSeg('music', actEl); return; }
      if (act === 'music-save') { saveMusicCfg(false); return; }
      if (act === 'music-demo') { saveMusicCfg(true); return; }
      if (act === 'batt-switch') { openBattSwitchSheet(); return; }
      if (act === 'ha-pl') { openHaPlSheet(); return; }
      if (act.indexOf('ha-pl-set:') === 0) {
        var plId = act.slice(10);
        var plName = actEl.getAttribute('data-name') || '';
        var muPl = window.MusicUI;
        if (muPl && muPl.setHaPlaylist) muPl.setHaPlaylist(plId, plName);
        closeSheet();
        setTimeout(openSettingsView, 60);
        toast(plId ? ('HA 播放先播「' + plName + '」') : 'HA 播放改用曲库第一首');
        return;
      }
      if (act.indexOf('batt-switch-set:') === 0) {
        var sid = act.slice(16);
        setPref('battSwitch', sid);
        closeSheet();
        setTimeout(openSettingsView, 60);
        battGuard();
        toast(sid ? '已设置充电开关，开始守护' : '已清除充电开关');
        return;
      }
      if (act === 'batt-switch-clear') {
        setPref('battSwitch', '');
        closeSheet();
        setTimeout(openSettingsView, 60);
        toast('已清除充电开关');
        return;
      }
      if (act === 'ent-refresh') { refreshEntities(false); return; }
      if (act === 'panel-reload') { reloadSoon('正在重新加载…'); return; }
      if (act.indexOf('sleep-set:') === 0) {
        var sp = act.split(':');
        var se = editState(); se.sleep = se.sleep || {};
        se.sleep[sp[1]] = Date.now() + num(sp[2], 30) * 60000;
        storeWrite('hc.edit', JSON.stringify(se));
        toast('睡眠定时：' + sp[2] + ' 分钟后关空调');
        refreshSheet();
        return;
      }
      if (act.indexOf('sleep-cancel:') === 0) {
        var sc = editState(); if (sc.sleep) delete sc.sleep[act.split(':')[1]];
        storeWrite('hc.edit', JSON.stringify(sc));
        toast('已取消睡眠定时');
        refreshSheet();
        return;
      }
      if (act.indexOf('upd-') === 0) {
        var up = window.HCUpdate;
        if (!up) { toast('这个版本没有升级模块'); return; }
        if (act === 'upd-check') up.check();
        else if (act === 'upd-download') up.download();
        else if (act === 'upd-install') up.install();

        else if (act === 'upd-rollback') up.rollback();
        else if (act === 'upd-perm') up.openPerm();
        else if (act === 'upd-none') up.reset();
        else if (act === 'upd-retry-mirror') { up.setChannel('mirror', { mirror: 'https://gh-proxy.com/' }); up.download(); }
        else if (act === 'upd-ch-custom') up.setChannel('mirror', { mirror: (document.getElementById('updMirror') || {}).value });
        else if (act === 'upd-ch-proxy') up.setChannel('proxy', { proxyHost: (document.getElementById('updProxyHost') || {}).value, proxyPort: (document.getElementById('updProxyPort') || {}).value });
        else if (act.indexOf('upd-ch:') === 0) {
          var ca = act.slice(7); var ci = ca.indexOf(':');
          if (ci < 0) up.setChannel('direct'); else up.setChannel('mirror', { mirror: ca.slice(ci + 1) });
        }
        return;
      }
      if (act === 'scene-run') {
        doAct('scene-run', {
          entity: actEl.getAttribute('data-entity'),
          name: actEl.getAttribute('data-entity')
        });
        return;
      }
      var item = S.sheetItem;
      if (!item) return;
      var id = item.tile.entity;
      if (act.indexOf('mode:') === 0) { setMode(id, act.slice(5)); return; }
      if (act.indexOf('fan:') === 0) { setFan(id, act.slice(4)); return; }
      if (act.indexOf('swing:') === 0) { setSwing(id, act.slice(6)); return; }
      if (act.indexOf('preset:') === 0) { setPreset(id, act.slice(7)); return; }
      /* 传感器曲线时间范围切换 */
      if (act.indexOf('spark-range:') === 0 && item) {
        var sid2 = item.tile.entity;
        S.sparkHours = S.sparkHours || {};
        S.sparkHours[sid2] = parseInt(act.slice(12), 10);
        if (S.sparkCache) delete S.sparkCache[sid2];
        renderSheet();
        sparkPaint();
        return;
      }
      /* 摄像头快照保存（canvas 导出，跨域污染时优雅失败） */
      if (act === 'cam-snapshot' && item) {
        var cimg = el.sheetInner.querySelector('.cam-big');
        if (!cimg) { toast('没有画面可保存'); return; }
        try {
          var cv = document.createElement('canvas');
          cv.width = cimg.naturalWidth || 640; cv.height = cimg.naturalHeight || 480;
          cv.getContext('2d').drawImage(cimg, 0, 0);
          var a = document.createElement('a');
          a.href = cv.toDataURL('image/png');
          a.download = item.tile.entity + '.png';
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          toast('快照已保存');
        } catch (e) { toast('保存失败（画面跨域无法导出）'); }
        return;
      }
      /* 摄像头全屏：切换 cam-stage 的全屏类 */
      if (act === 'cam-full' && item) {
        var stage = el.sheetInner.querySelector('.cam-stage');
        if (stage) {
          var full = stage.className.indexOf(' full') >= 0;
          stage.className = full ? 'cam-stage' : 'cam-stage full';
          var fb = el.sheetInner.querySelector('[data-act="cam-full"]');
          if (fb) fb.textContent = full ? '全屏' : '退出全屏';
        }
        return;
      }
      /* 灯亮度预设 / 效果、窗帘开合预设 */
      if (act.indexOf('bri:') === 0 && item) {
        callService('light', 'turn_on', { entity_id: item.tile.entity, brightness_pct: parseInt(act.slice(4), 10) }).then(null, function () {});
        return;
      }
      if (act.indexOf('effect:') === 0 && item) {
        callService('light', 'turn_on', { entity_id: item.tile.entity, effect: act.slice(7) }).then(null, function () {});
        return;
      }
      if (act.indexOf('cover-pos:') === 0 && item) {
        callService('cover', 'set_cover_position', { entity_id: item.tile.entity, position: parseInt(act.slice(10), 10) }).then(null, function () {});
        return;
      }
      if (act.indexOf('sel:') === 0) { setSelect(id, act.slice(4)); return; }
      if (act.indexOf('media-') === 0) { mediaAct(id, act.slice(6)); return; }
      doAct(act, item);
    
  }


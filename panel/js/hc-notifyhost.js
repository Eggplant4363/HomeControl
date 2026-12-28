/* hc-notifyhost：从 app.js 纯搬迁（行为不变） */
'use strict';

  /* ---------------- 事件通知（notify.js）宿主 ---------------- */
  /* 通知/关注清单用的名字：优先卡片的 displayName（带房间/设备前缀），没卡片退到 HA 的 friendly_name */
  function notifyNameOf(id, st) {
    var tile = tileByEntity(id);
    if (tile) return displayName(tile);
    var e = st || (S.states || {})[id];
    if (e && e.attributes && e.attributes.friendly_name) return e.attributes.friendly_name;
    return String(id).split('.')[1] || id;
  }

  /* 「添加关注」的候选实体：门磁/人体/漏水等 binary_sensor、人在不在，还有带 device_class/单位的 sensor */
  function notifyCandidates() {
    var out = [], st = S.states || {}, seen = {}, id, e, d, a, ok;
    for (id in st) {
      if (seen[id]) continue;
      e = st[id];
      if (!e) continue;
      d = id.split('.')[0];
      a = e.attributes || {};
      ok = false;
      if (d === 'binary_sensor' || d === 'person' || d === 'device_tracker') ok = true;
      else if (d === 'sensor' && (a.device_class || a.unit_of_measurement)) ok = true;
      if (!ok) continue;
      seen[id] = 1;
      out.push({ id: id, name: notifyNameOf(id, e), type: d });
    }
    out.sort(function (x, y) { return String(x.name).localeCompare(String(y.name)); });
    return out;
  }

  function repaintNotifySettings() {
    var th = settingsHost();
    if (th) th.innerHTML = panelSheetHtml();
    if (window.HCNotify) window.HCNotify.paintBell();
  }
  function repaintNotifyCenter() {
    if (S.sheetShow === 'notify' && el.sheetInner && window.HCNotify) el.sheetInner.innerHTML = window.HCNotify.centerHtml();
    if (window.HCNotify) window.HCNotify.paintBell();
  }

  /* 通知中心：铃铛点开的弹层。打开即全部已读（角标清零）。 */
  function openNotifyCenter() {
    if (!window.HCNotify) { toast('这个版本没有通知模块'); return; }
    if (S.sheetShow === 'panel' && el.view) closeSettingsView();
    window.HCNotify.markSeen();
    S.sheetShow = 'notify';
    S.sheetItem = null;
    S.sheetEntity = null;
    if (el.sheetInner) { el.sheetInner.innerHTML = window.HCNotify.centerHtml(); el.sheetInner.scrollTop = 0; }
    S.sheetOpenedAt = Date.now();
    freezeGrid(true);
    if (el.mask) el.mask.className = 'mask show';
    if (el.sheet) el.sheet.className = 'sheet show';
    actLog('notify center open');
  }

  window.__PANEL_NOTIFY_HOST__ = {
    candidates: function () { return notifyCandidates(); },
    nameOf: function (id, st) { return notifyNameOf(id, st); },
    repaint: function () { var th = settingsHost(); if (th) th.innerHTML = panelSheetHtml(); },
    wake: function () { if (S.dimOn) exitDim(); },
    isDim: function () { return !!S.dimOn; }
  };

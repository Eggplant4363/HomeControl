'use strict';
/* 全功能测试：一条 CDP 连接跑完面板所有功能域，全部用 DOM 断言 + logcat 证据，不截图。
 * 用法：node tools/linux/fulltest.js [serial]        （serial 缺省读 HC_DEVICE / 自动单设备）
 * 前提：平板 /sdcard/HomeControl/debug.flag 存在（CDP 端口才开）。
 * 原则：每个用例自己收尾——开关过的恢复原状、打开的弹层关掉，跑完设备留在首页。
 *
 * 坑（bindDim）：面板闲置 90s 自动熄屏后，wake 是 document 捕获级监听器，
 * 会把之后第一下发往任何控件的点击吞掉用来唤醒（stopPropagation + 400ms 吞噬窗口）。
 * 所以本脚本：a) 每 8s 发一次 document 级合成 mouseup 心跳（wake→scheduleDim 重置闲置计时）；
 * b) 每个要点屏幕的用例前先 ensureAwake()。 */

const cdp = require('../lib/cdp');
const sleep = cdp.sleep;

const serial = process.argv[2] || process.env.HC_DEVICE || '';

/* ---- 小工具 ---- */
function logcatDump() {
  return (cdp.adbOut(serial, ['logcat', '-d']) || '').replace(/\r/g, '');
}
function logcatClear() {
  cdp.adb(serial, ['logcat', '-c']);
}

const results = [];
async function run(name, fn) {
  const t0 = Date.now();
  try {
    const info = await fn();
    results.push({ name, ok: true, info: info || '', ms: Date.now() - t0 });
    console.log('  PASS  ' + name + (info ? '  —— ' + info : ''));
  } catch (e) {
    results.push({ name, ok: false, info: String((e && e.message) || e), ms: Date.now() - t0 });
    console.log('  FAIL  ' + name + '  —— ' + ((e && e.message) || e));
  }
}

(async () => {
  const conn = await cdp.connectWebView({ serial });
  const ws = conn.ws;
  /* 报错带上表达式前 70 字符，FAIL 时能定位是哪一步 */
  const ev = async expr => {
    try {
      return await cdp.evaluate(ws, expr);
    } catch (e) {
      e.message = (e.message || String(e)) + '  [expr: ' + String(expr).replace(/\s+/g, ' ').slice(0, 70) + '…]';
      throw e;
    }
  };
  const evj = expr => ev('JSON.stringify(' + expr + ')').then(s => (s ? JSON.parse(s) : null));
  const waitFor = (expr, ms) => cdp.wait(ws, expr, ms);
  const clickSel = async sel => {
    const ok = await ev('(function(){var e=document.querySelector(' + JSON.stringify(sel) + ');if(!e)return false;e.click();return true;})()');
    if (!ok) throw new Error('找不到元素：' + sel);
    return true;
  };
  /* 熄屏保活：document 级合成 mouseup——wake 收到就 scheduleDim 重置计时；
     事件路径只到 document，不会碰到 grid/卡片上的任何处理器 */
  const heartbeat = setInterval(() => {
    cdp.evaluate(ws, '(document.dispatchEvent(new MouseEvent("mouseup",{bubbles:false})),1)').catch(() => { });
  }, 8000);
  /* 点击用例前置：确认没在熄屏；在熄屏就发一次唤醒并等吞噬窗口（400ms）过去 */
  const ensureAwake = async () => {
    const dim = await ev('(function(){var d=document.getElementById("dim");return !!(d&&/show/.test(d.className));})()');
    await ev('(document.dispatchEvent(new MouseEvent("mousedown",{bubbles:false})),1)');
    await sleep(dim ? 700 : 120);
  };

  console.log('设备 ' + (serial || '(自动)') + ' · pid ' + conn.pid + ' · 目标 ' + (conn.target.url || '').slice(0, 60));
  logcatClear();
  await ensureAwake();

  /* ============ 1. 启动与渲染 ============ */
  let boot;
  await run('1 启动渲染：boot 隐藏 / 卡片 / 标签页 / 状态', async () => {
    boot = await evj(`(function(){
      var st = window.__PANEL_TEST__ ? window.__PANEL_TEST__.stats() : null;
      var dot = document.querySelector('#status .dot');
      return {
        boot: (function(){var b=document.getElementById('boot');return b?b.className:'(none)';})(),
        tiles: document.querySelectorAll('#grid .tile').length,
        na: document.querySelectorAll('#grid .tile.na').length,
        tabs: document.querySelectorAll('#tabs .tab').length,
        sceneChips: document.querySelectorAll('#scenes .chip[data-scene]').length,
        statusText: document.getElementById('statusText').textContent,
        dotClass: dot ? dot.className : '',
        stats: st
      };
    })()`);
    if (!boot.tiles) throw new Error('#grid 没有卡片');
    if (!boot.stats || boot.stats.entities < 100) throw new Error('实体数太少：' + JSON.stringify(boot.stats));
    if (!boot.tabs) throw new Error('#tabs 没有标签页');
    if (/连接中/.test(boot.statusText)) throw new Error('状态还停在「连接中…」');
    return '卡 ' + boot.tiles + '（离线 ' + boot.na + '）· 实体 ' + boot.stats.entities +
      ' · 标签 ' + boot.tabs + ' · 场景键 ' + boot.sceneChips + ' · ' + boot.statusText;
  });

  /* ============ 2. JSB 桥 ============ */
  await run('2 JSB 桥：AndroidBridge 方法齐全', async () => {
    const b = await evj('(function(){var b=window.AndroidBridge;if(!b)return null;var k=[];for(var x in b){if(typeof b[x]==="function")k.push(x);}return k;})()');
    if (!b) throw new Error('window.AndroidBridge 不存在');
    /* 桥负责设备侧能力（日志/REST/文件/升级/音量…）；开关走 HA 通道，不在桥里 */
    const need = ['log', 'info', 'rest'];
    const missing = need.filter(x => b.indexOf(x) < 0);
    if (missing.length) throw new Error('桥缺少核心方法：' + missing.join(', ') + '（现有 ' + b.length + ' 个）');
    return b.length + ' 个方法，核心 log/info/rest 齐全';
  });

  /* ============ 3. 开关卡片（真切换并恢复） ============ */
  await run('3 卡片开关：点灯 → ACT toggle → 状态翻转 → 点回恢复', async () => {
    await ensureAwake();
    const pick = await evj(`(function(){
      var tiles=document.querySelectorAll('#grid .tile[data-entity]:not(.na)'),i,e,pick=null;
      for(i=0;i<tiles.length;i++){e=tiles[i].getAttribute('data-entity')||'';if(e.indexOf('light.')===0){pick=tiles[i];break;}}
      if(!pick)for(i=0;i<tiles.length;i++){e=tiles[i].getAttribute('data-entity')||'';if(e.indexOf('switch.')===0){pick=tiles[i];break;}}
      if(!pick)return null;
      return {entity:pick.getAttribute('data-entity'),on:pick.className.indexOf(' on')>=0};
    })()`);
    if (!pick) throw new Error('当前房间没有在线的 light./switch. 卡片');
    const sel = '#grid .tile[data-entity="' + pick.entity + '"]';
    const onExpr = '(function(){var t=document.querySelector(' + JSON.stringify(sel) + ');return t?t.className.indexOf(' + JSON.stringify(' on') + ')>=0:null;})()';

    logcatClear();
    await ev('(function(){document.querySelector(' + JSON.stringify(sel) + ').click();return 1;})()');
    /* 等 logcat 出 ACT toggle */
    let sawAct = false;
    for (let i = 0; i < 24 && !sawAct; i++) { await sleep(300); sawAct = /JSB ACT toggle/.test(logcatDump()); }
    if (!sawAct) throw new Error('点了 ' + pick.entity + ' 但 logcat 没出现 JSB ACT toggle');
    /* 等 HA 状态推回来、tile 翻转 */
    const target = !pick.on;
    if (!await waitFor(onExpr + '===' + target, 10000)) throw new Error('切换后 ' + pick.entity + ' 状态没翻转（期望 on=' + target + '）');
    /* 恢复原状 */
    logcatClear();
    await ev('(function(){document.querySelector(' + JSON.stringify(sel) + ').click();return 1;})()');
    if (!await waitFor(onExpr + '===' + pick.on, 10000)) throw new Error('恢复点击后状态没回到 on=' + pick.on);
    return pick.entity + ' on=' + pick.on + ' → 切换 → 翻转确认 → 已恢复';
  });

  /* ============ 4. 场景键 ============ */
  await run('4 场景键：点一个 → chip 激活 → toast 回执', async () => {
    if (!boot.sceneChips) return '（该房间没有场景键，跳过点击）';
    await ensureAwake();
    /* 处理器同步把 chip 标成 active——这是「处理器跑没跑」的直接证据 */
    const active = await ev(`(function(){
      var c=document.querySelector('#scenes .chip[data-scene]');
      if(!c)return 'NO_CHIP';
      c.click();
      return /active/.test(c.className)?'active':'not-active';
    })()`);
    if (active === 'NO_CHIP') throw new Error('#scenes 没有 .chip[data-scene]');
    if (active !== 'active') throw new Error('点场景键后 chip 没标 active（处理器没跑？）');
    /* 场景走 HA WS call_service，成功/失败都有 toast 回执 */
    let receipt = '';
    for (let i = 0; i < 20 && !receipt; i++) {
      await sleep(300);
      receipt = await ev('(function(){var t=document.querySelector(".toast.show");return t?t.textContent.trim().slice(0,30):"";})()');
    }
    if (!receipt) throw new Error('场景执行后没有 toast 回执');
    if (/操作失败/.test(receipt)) throw new Error('场景执行失败：' + receipt);
    return 'chip 激活 + 回执「' + receipt + '」';
  });

  /* ============ 5. 设置页：逐标签渲染 ============ */
  await run('5 设置页：打开 + 逐标签渲染 + 关闭', async () => {
    await ensureAwake();
    await clickSel('#gear');
    if (!await waitFor('!!document.querySelector(".set-shell")', 4000)) throw new Error('设置页没打开（.set-shell 未出现）');
    const tabs = await evj('(window.__PANEL_TEST__.SETTINGS_TABS||[]).map(function(x){return x.id;})');
    if (!tabs || !tabs.length) throw new Error('SETTINGS_TABS 为空');
    const bad = [];
    for (const id of tabs) {
      const sel = '.set-nav-i[data-val="' + id + '"]';
      const clicked = await ev('(function(){var b=document.querySelector(' + JSON.stringify(sel) + ');if(!b)return false;b.click();return true;})()');
      if (!clicked) throw new Error('找不到标签按钮：' + sel);
      await sleep(350);
      const len = await ev('(function(){var v=document.querySelector("#view")||document.querySelector(".sheet");return v?v.textContent.trim().length:0;})()');
      if (!len) bad.push(id);
    }
    if (bad.length) throw new Error('这些标签页渲染为空：' + bad.join(', '));
    /* 关闭：优先设置页自带的返回按钮，找不到就点遮罩 */
    const closed = await ev('(function(){var b=document.querySelector(".set-head [data-act=\\"close\\"]");if(b){b.click();return "btn";}var m=document.querySelector(".mask.show");if(m){m.click();return "mask";}return "none";})()');
    await sleep(400);
    if (await waitFor('!!document.querySelector(".set-shell")', 3000)) throw new Error('设置页没关掉（close 途径：' + closed + '）');
    return tabs.length + ' 个标签全部渲染有内容：' + tabs.join(', ');
  });

  /* ============ 6. 负一屏音乐 ============ */
  await run('6 负一屏音乐：打开 / 状态 / 关闭', async () => {
    const has = await ev('!!window.MusicUI');
    if (!has) throw new Error('window.MusicUI 不存在（music.js 没加载）');
    await ev('window.MusicUI.open(); 1');
    if (!await waitFor('window.MusicUI.isOpen()', 4000)) throw new Error('MusicUI.open() 后 isOpen 仍为 false');
    const st = await evj('window.MusicUI.status()');
    const bodyCls = await ev('document.body.className');
    if (!/music-open/.test(bodyCls)) throw new Error('body 没有 music-open 类');
    await ev('window.MusicUI.close(); 1');
    if (await waitFor('window.MusicUI.isOpen()', 4000)) throw new Error('MusicUI.close() 后仍打开');
    return 'status=' + JSON.stringify(st && { status: st.status, text: st.text, playlists: st.playlists });
  });

  /* ============ 7. 通知中心 ============ */
  await run('7 通知中心：铃铛打开 / 有内容 / 关闭', async () => {
    const has = await ev('!!window.HCNotify');
    if (!has) throw new Error('window.HCNotify 不存在（notify.js 没加载）');
    await ensureAwake();
    await clickSel('#notifyBell');
    if (!await waitFor('!!document.querySelector(".sheet.show")', 4000)) throw new Error('点铃铛后弹层没出现');
    const len = await ev('(document.querySelector(".sheet.show").textContent||"").trim().length');
    if (!len) throw new Error('通知中心内容为空');
    await sleep(450); /* 遮罩有 400ms 静默期，防止「开了立刻关」 */
    await ev('(function(){var m=document.querySelector(".mask.show");if(m)m.click();return 1;})()');
    await sleep(400);
    if (await waitFor('!!document.querySelector(".sheet.show")', 2000)) throw new Error('通知中心没关掉');
    return '通知中心打开正常，内容 ' + len + ' 字，已关闭';
  });

  /* ============ 8. 诊断浮层 ============ */
  await run('8 诊断：长按时间打开 / 诊断行 / 关闭', async () => {
    await ensureAwake();
    /* 长按 = mousedown 后 800ms 触发；期间不能补 mouseup */
    await ev('(function(){var t=document.getElementById("time");t.dispatchEvent(new MouseEvent("mousedown",{bubbles:true}));return 1;})()');
    if (!await waitFor('!!document.querySelector(".diag")', 5000)) throw new Error('长按时间后 .diag 没出现');
    const rows = await ev('document.querySelectorAll(".diag .diag-row").length');
    const sample = await ev('(function(){var r=document.querySelector(".diag .diag-row");return r?r.textContent.trim().replace(/\\s+/g," "):"";})()');
    if (!rows) throw new Error('.diag 里没有诊断行');
    await ev('(function(){var t=document.getElementById("time");t.dispatchEvent(new MouseEvent("mouseup",{bubbles:true}));return 1;})()');
    await clickSel('.sheet [data-act="close"]');
    await sleep(300);
    return rows + ' 行诊断（示例：' + sample.slice(0, 40) + '…），已关闭';
  });

  /* ============ 9. 熄屏遮罩 ============ */
  await run('9 熄屏遮罩：enterDim 纯黑 / exitDim 恢复', async () => {
    await ev('window.__PANEL_TEST__.enterDim(); 1');
    if (!await waitFor('/show/.test(document.getElementById("dim").className)', 3000)) {
      throw new Error('enterDim 后 #dim 没有 show 类');
    }
    const css = await ev('(function(){var s=getComputedStyle(document.getElementById("dim"));return s.backgroundColor+"|"+s.opacity;})()');
    if (!/^rgb\(0, 0, 0\)/.test(css.split('|')[0])) throw new Error('遮罩不是纯黑：' + css);
    await ev('window.__PANEL_TEST__.exitDim(); 1');
    if (!await waitFor('!(function(){var d=document.getElementById("dim");return d&&/show/.test(d.className);})()', 3000)) {
      throw new Error('exitDim 后 #dim 还在 show');
    }
    return '纯黑遮罩正常（' + css + '），已退出';
  });

  /* ============ 10. 编辑模式 ============ */
  await run('10 编辑模式：进入 / 编辑栏 / 退出', async () => {
    await ensureAwake();
    await clickSel('#editBtn');
    if (!await waitFor('/ok/.test(document.getElementById("editBtn").className)', 3000)) throw new Error('点编辑按钮后 #editBtn 没亮（ok 类）');
    const barLen = await ev('(document.getElementById("editBar")||{textContent:""}).textContent.trim().length');
    await clickSel('#editBtn');
    if (await waitFor('/ok/.test(document.getElementById("editBtn").className)', 3000)) throw new Error('再点一次没退出编辑模式');
    return '编辑模式进出正常（编辑栏 ' + barLen + ' 字）';
  });

  /* ============ 11. 全程无 JS 错误 ============ */
  await run('11 全程无 JS 错误（logcat JSERR 计数）', async () => {
    const log = logcatDump();
    const errs = log.split('\n').filter(l => /JSERR/.test(l));
    if (errs.length) throw new Error(errs.length + ' 条 JSERR：' + errs.slice(0, 2).join(' | ').slice(0, 120));
    const acts = (log.match(/JSB ACT/g) || []).length;
    return '0 条 JSERR · 本轮桥动作 ' + acts + ' 次';
  });

  /* ============ 收尾：回到首页 ============ */
  clearInterval(heartbeat);
  await ev('(function(){try{if(window.MusicUI&&window.MusicUI.isOpen())window.MusicUI.close();}catch(e){}return 1;})()');
  cdp.closeAll(ws, conn.edge);

  const fails = results.filter(r => !r.ok);
  console.log('\n结果：' + (results.length - fails.length) + '/' + results.length + ' PASS' + (fails.length ? '（' + fails.map(f => f.name).join('；') + '）' : ''));
  console.log(fails.length ? 'FULLTEST FAIL' : 'FULLTEST PASS');
  process.exit(fails.length ? 1 : 0);
})().catch(e => {
  console.error('FULLTEST ERROR:', (e && e.stack) || e);
  process.exit(2);
});
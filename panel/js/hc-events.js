/* hc-events：从 app.js 纯搬迁（行为不变） */
'use strict';

  function bindEvents() {
    document.addEventListener('click', onEditBarClick, false);
    document.addEventListener('click', onTileBarClick, false);
    /* pcfg 弹层：点空白处收起，不再放返回按钮。
       click 与 touchend 双通道：真机轻点若没合成 click（被 preventDefault），
       touchend 位移小于阈值也当「点空白」处理 */
    var ptDown = null;
    document.addEventListener('touchstart', function (ev) { ptDown = gripPoint(ev); }, true);
    document.addEventListener('touchend', function (ev) {
      if (S.sheetShow !== 'pcfg' || !ptDown) return;
      var pt = gripPoint(ev);
      if (pt) {
        var dx = pt.clientX - ptDown.clientX, dy = pt.clientY - ptDown.clientY;
        if (dx * dx + dy * dy > 144) return;
      }
      if (el.sheet && el.sheet.contains(ev.target)) return;
      ev.stopPropagation();
      closeSheet();
    }, true);
    document.addEventListener('click', function (ev) {
      if (S.sheetShow !== 'pcfg') return;
      if (el.sheet && el.sheet.contains(ev.target)) return;
      ev.stopPropagation();
      closeSheet();
    }, true);
    /* 窗口尺寸变了（旋转/分屏）重算方形行高：只改网格内联样式，不重建卡片 */
    var rzTimer = null;
    window.addEventListener('resize', function () {
      if (rzTimer) clearTimeout(rzTimer);
      rzTimer = setTimeout(function () { rzTimer = null; gridClassOnly(); }, 180);
    });
    if (false) {
      el.editBar.addEventListener('click', function (ev) {
        actLog('EB ' + (ev.target && ev.target.getAttribute ? ev.target.getAttribute('data-act') : '?'));
        var b = closest(ev.target, 'eb-btn') || closest(ev.target, 'btn') || (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-act') ? ev.target : null);
        if (!b) return;
        var a = b.getAttribute('data-act');
        if (a === 'edit-all-on') { editAddAll(true); return; }
        if (a === 'edit-all-off') { editAddAll(false); return; }
        if (a === 'edit-done') { exitEdit(); return; }
      });
    }

    el.tabs.addEventListener('click', function (ev) {
      var tab = closest(ev.target, 'tab');
      if (!tab) return;
      var room = tab.getAttribute('data-room');
      if (room === S.room) return;
      S.room = room;
      saveRoom(room);
      markTabs();
      renderGrid(true);
      el.grid.scrollTop = 0;
    });

    el.scenes.addEventListener('click', function (ev) {
      var chip = closest(ev.target, 'chip');
      if (!chip) return;
      if (chip.getAttribute('data-scene-more')) { openSceneSheet(); return; }
      var entity = chip.getAttribute('data-scene');
      if (!entity) return;
      chip.className = 'chip active';
      var name = chip.textContent;
      setTimeout(function () { if (chip) chip.className = 'chip'; }, 1400);
      callService(entity.split('.')[0], 'turn_on', { entity_id: entity })
        .then(function () { toast('场景已执行：' + name); })
        .then(null, function () {});
    });

    el.grid.addEventListener('click', function (ev) {
      if (S.lpFired) return;
      /* 刚拖完拉伸手柄：这一次 click 是拖动产生的，不能当选中/开关处理 */
      if (S.gripFired) return;
      /* 刚拖动过卡片换位置：同上，松手那一下不能顺手把卡选中/开关 */
      if (S.dragFired) return;
      /* 刚拖/点过亮度条：那是「设置百分比」，绝不能再顺手把灯关掉 */
      if (S.pctFired) return;
      var tileEl = closest(ev.target, null, 'data-entity') || closest(ev.target, 'tile');
      if (!tileEl) {
        S.tileSel = null;
        /* 空墙上的「＋添加卡片」等功能按钮不在 S.tileEls 里：编辑态直接走 data-act */
        if (S.editing) {
          var fAct0 = closest(ev.target, null, 'data-act');
          if (fAct0) doAct(fAct0.getAttribute('data-act'), null);
        }
        return;
      }
      var idx = S.tileEls.indexOf(tileEl);
      if (idx < 0 || !S.items[idx]) {
        /* 编辑态末尾的功能按钮（添加/导出/导入）不在 S.tileEls 里，直接走 data-act */
        var fAct = closest(ev.target, null, 'data-act');
        if (fAct && S.editing) doAct(fAct.getAttribute('data-act'), null);
        return;
      }
      var item = S.items[idx];
      var actEl = closest(ev.target, null, 'data-act');
      /* 编辑态先接管选中/勾选：卡片里那些控制按钮（空调 ±、窗帘 开/关…）
         一律不响应——否则点空调的 − 会真的去改你家温度，而且这张卡也就选不中了。
         只有「+ 添加」这颗按钮例外，它本来就是编辑态的功能。 */
      if (S.editing && !(actEl && actEl.getAttribute('data-act') === 'card-add')) {
        if (S.bulk) bulkToggle(tileEl, item);
        else selectTile(S.tileSel === tileEl ? null : tileEl, item);
        return;
      }
      if (actEl && S.holdFired && actEl.getAttribute('data-hold')) {
        /* 长按已经处理过，这一次的 click 不再走短按逻辑 */
        S.holdFired = false;
        return;
      }
      if (actEl) {
        var actAttr = actEl.getAttribute('data-act');
        S.tileSel = S.editing ? tileEl : null;
        doAct(actAttr, item);
        if (S.sheetShow === 'add') refreshAddRows();
        return;
      }
      /* 23 闹钟卡：点卡直接弹时间滚轮 */
      if (item.tile.entity === '__alarm__') { openPick('alarmTime'); return; }
      primary(item);
    });

    el.grid.addEventListener('touchstart', function (ev) {
      var tileEl = closest(ev.target, null, 'data-entity') || closest(ev.target, 'tile');
      /* 宽度按钮长按 → 全档列表（短按仍是 +1 循环） */
      var holdEl = closest(ev.target, null, 'data-hold');
      if (holdEl && tileEl) {
        clearTimeout(S.holdTimer);
        S.holdTimer = setTimeout(function () {
          S.holdFired = true;
          setTimeout(function () { S.holdFired = false; }, 700);
          var hidx = S.tileEls.indexOf(tileEl);
          if (hidx >= 0 && S.items[hidx]) doAct(holdEl.getAttribute('data-hold'), S.items[hidx]);
        }, 520);
      }
      if (!tileEl || S.editing || closest(ev.target, null, 'data-act')) return;
      clearTimeout(S.lpTimer);
      S.lpTimer = setTimeout(function () {
        S.lpFired = true;
        setTimeout(function () { S.lpFired = false; }, 900);
        var idx = S.tileEls.indexOf(tileEl);
        if (idx >= 0 && S.items[idx]) openSheet(S.items[idx]);
      }, 520);
    }, true);
    var cancelLp = function () { clearTimeout(S.lpTimer); clearTimeout(S.holdTimer); };
    el.grid.addEventListener('touchend', cancelLp, true);
    el.grid.addEventListener('touchcancel', cancelLp, true);
    el.grid.addEventListener('touchmove', cancelLp, true);

    /* ---------- 磁贴式拉伸：编辑态卡片右下角手柄 ---------- */
    function gripPoint(ev) {
      if (ev.touches && ev.touches.length) return ev.touches[0];
      if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
      return ev;
    }
    function gripDown(ev) {
      if (!S.editing) return;
      /* 批量选择模式只要点选，不要拉伸 */
      if (S.bulk) return;
      var g = closest(ev.target, null, 'data-grip');
      var tileEl = g ? closest(g, 'tile') : null;
      var entity = g ? g.getAttribute('data-grip') : null;
      var pt = gripPoint(ev);
      if (!pt) return;
      if (!tileEl || !entity) {
        tileEl = closest(ev.target, 'tile');
        if (!tileEl) return;
        var rc = tileEl.getBoundingClientRect();
        var zone = cornerZone(rc);
        if (pt.clientX < rc.right - zone || pt.clientY < rc.bottom - zone) return;
        entity = tileEl.getAttribute('data-entity');
        if (!entity) return;
      }
      var cols = num(prefs().cols, 4);
      var gap = ROW_GAP;
      var gw = el.grid.clientWidth || 0;
      var colW = cols > 0 ? (gw - gap * (cols - 1)) / cols : 0;
      if (!(colW > 0)) colW = 120;
      /* 记住 renderGrid 给的显式起点：gripMove 只写 span 不写起点的话，
         自动放置会把这张卡和旁边的「＋添加卡片」格子换位置（松手才恢复） */
      var gcS = (/^(\d+)/.exec(tileEl.style.gridColumn) || [])[1];
      var grS = (/^(\d+)/.exec(tileEl.style.gridRow) || [])[1];
      S.grip = {
        entity: entity, el: tileEl,
        x0: pt.clientX, y0: pt.clientY,
        c0: cardSpan(entity, cols), r0: rowSpan(entity),
        /* 竖向一格 = 网格的一个半行单位（含行距），即新编码的 1 档（半高） */
        stepX: colW + gap, stepY: (rowHeight(cols) + gap) / 2,
        cols: cols, c: cardSpan(entity, cols), r: rowSpan(entity),
        cs0: gcS ? num(gcS, 1) : 0, rs0: grS ? num(grS, 1) : 0,
        /* 等比缩放模型（和 zoomCard 同一套）：基准 bw×bh，k 档宽高同乘 */
        bw: (function () { var v = defaultCellW(tileByEntity(entity)) || 1; return v < 1 ? 1 : v; })(),
        bh: (function () { var v = defaultCellH(tileByEntity(entity)) || 1; return v < 1 ? 1 : v; })()
      };
      S.gripFired = true;
      clearTimeout(S.lpTimer); clearTimeout(S.holdTimer);
      if (tileEl.className.indexOf('resizing') < 0) tileEl.className += ' resizing';
      actLog('grip down ' + entity);
      if (ev.cancelable) ev.preventDefault();
    }
    function gripMove(ev) {
      var st = S.grip;
      if (!st) return;
      var pt = gripPoint(ev);
      if (!pt) return;
      var dc = Math.round((pt.clientX - st.x0) / st.stepX);
      var dr = Math.round((pt.clientY - st.y0) / st.stepY);
      /* 拖拽也走等比 k 档：横竖取大者当升档数，宽高同乘基准，出不了 1×2 / 半高这种非等比形状 */
      var k = 1 + Math.max(dc, dr, 0);
      var maxK = Math.min(Math.floor(st.cols / st.bw), Math.floor(4 / st.bh));
      if (maxK < 1) maxK = 1;
      if (k > maxK) k = maxK;
      if (k < 1) k = 1;
      var c = st.bw * k;
      var r = st.bh * k;
      if (c === st.c && r === st.r) { if (ev.cancelable) ev.preventDefault(); return; }
      st.c = c; st.r = r;
      /* 实时让位（用户反馈：拉大时邻卡被盖住，应该随拉大往右移）：更新 span 类后
         placeTiles 全量重排——邻卡跟着大卡长出去的方向让位，添加格也一并排好；
         包 FLIP 让移动平滑滑动而不是瞬跳。gripUp 仍清 inline 交回 renderGrid */
      var cls = st.el.className.replace(/\s*span-[1-6]/g, '').replace(/\s*rows-4/g, '');
      if (c > 1) cls += ' span-' + c;
      if (r >= 4) cls += ' rows-4';
      st.el.className = cls;
      flipMove(function () { placeTiles(); });
      /* 拖动时不在卡上回显尺寸标：卡片本身正在实时改大小，这就是反馈 */
      if (ev.cancelable) ev.preventDefault();
    }
    function gripUp(ev) {
      var st = S.grip;
      if (!st) return;
      S.grip = null;
      st.el.className = st.el.className.replace(/\s*resizing/g, '');
      st.el.style.gridColumn = '';
      st.el.style.gridRow = '';
      var addEl = el.grid.querySelector('#addTile');
      if (addEl) { addEl.style.gridColumn = ''; addEl.style.gridRow = ''; }
      setTimeout(function () { S.gripFired = false; }, 400);
      if (ev && ev.cancelable) ev.preventDefault();
      if (st.c !== st.c0 || st.r !== st.r0) {
        resizeCard(st.entity, st.c, st.r);
      } else {
        /* 只是在那个角上点了一下、没拖动：当成点卡片本身。
           否则小卡（6 列时整张才 113px）右下 88px 角区几乎盖住整张卡，永远选不中。
           这一次的 click 会被上面 gripFired 的 400ms 立即早退挡掉，不会双触发。 */
        if (S.editing) {
          var gi = S.tileEls.indexOf(st.el);
          var gItem = gi >= 0 ? S.items[gi] : null;
          if (gItem) {
            if (S.bulk) bulkToggle(st.el, gItem);
            else selectTile(S.tileSel === st.el ? null : st.el, gItem);
          }
        }
      }
      actLog('grip up ' + st.entity + ' ' + st.c + 'x' + st.r);
    }
    el.grid.addEventListener('touchstart', gripDown, true);
    el.grid.addEventListener('mousedown', gripDown, true);
    document.addEventListener('touchmove', gripMove, { passive: false, capture: true });
    document.addEventListener('mousemove', gripMove, true);
    document.addEventListener('touchend', gripUp, true);
    document.addEventListener('touchcancel', gripUp, true);
    document.addEventListener('mouseup', gripUp, true);

    /* ---------- 编辑态：按住卡片拖到想放的位置 ----------
       和「拉伸」的分工：卡片右下角 88px 那块仍然归拉伸，卡片其它地方按住拖动 = 换位置。
       拖动时一张克隆卡跟着手指走，其余卡实时 FLIP 让位重排；源卡本体隐藏（opacity:0）
       留在网格里只当落位占位；手指底下那张卡亮一圈 = 松手就插到它前面/后面。 */
    var DRAG_LIFT = 14;      /* 移动超过这么多像素才算拖动，否则还是「点选」 */
    var DRAG_CORNER = 88;    /* 右下角拉伸区最多占这么大，小卡片按比例缩 */

    /* 右下角拉伸区：按卡片短边取 1/3，上限 88px、下限 22px。
       平板上一张 ½ 高卡片才 40 多 CSS px 高，写死 88px 会把整张卡都变成拉伸区，
       于是怎么按都是「改尺寸」，永远拖不动也选不中 —— 所以必须跟着卡片缩。 */
    function cornerZone(rc) {
      var m = Math.min(rc.width || 0, rc.height || 0);
      var zone = Math.round(m * 0.34);
      if (zone > DRAG_CORNER) zone = DRAG_CORNER;
      if (zone < 22) zone = 22;
      return zone;
    }

    function dragStart(ev) {
      if (!S.editing || S.bulk || S.grip || S.drag) return;
      if (ev.button != null && ev.button !== 0) return;
      var tileEl = closest(ev.target, 'tile');
      if (!tileEl || tileEl.className.indexOf('t-empty') >= 0) return;
      if (closest(ev.target, null, 'data-grip')) return;
      /* 卡内按钮不参与拖动；整卡切换面（插件卡面 .lv1 / 宿主电源钮）例外：
         否则插件卡面整个被 data-act 拒掉，编辑态拖卡换位置永远拖不动 */
      var actD = closest(ev.target, null, 'data-act');
      if (actD && actD.getAttribute('data-act') !== 'toggle') return;
      var pt = gripPoint(ev);
      if (!pt) return;
      var rc = tileEl.getBoundingClientRect();
      var zone = cornerZone(rc);
      if (pt.clientX > rc.right - zone && pt.clientY > rc.bottom - zone) return;
      var entity = tileEl.getAttribute('data-entity');
      if (!entity) return;
      /* 拖动起点快照：当时的 DOM 顺序（还原/预览都按它算，不随中途重排漂移） */
      var baseOrder = [];
      for (var bi = 0; bi < el.grid.children.length; bi++) {
        var bn = el.grid.children[bi];
        if (bn.id === 'addTile') continue;
        var be = bn.getAttribute('data-entity');
        if (be) baseOrder.push(be);
      }
      S.drag = {
        el: tileEl, entity: entity, x0: pt.clientX, y0: pt.clientY,
        started: false, ghost: null, over: null, after: false,
        w: rc.width, h: rc.height, baseOrder: baseOrder, pvKey: ''
      };
    }

    function dragMove(ev) {
      var st = S.drag;
      if (!st) return;
      var pt = gripPoint(ev);
      if (!pt) return;
      var dx = pt.clientX - st.x0, dy = pt.clientY - st.y0;
      if (!st.started) {
        if (dx * dx + dy * dy < DRAG_LIFT * DRAG_LIFT) return;
        st.started = true;
        S.dragFired = true;
        clearTimeout(S.lpTimer);
        clearTimeout(S.holdTimer);
        st.el.className += ' drag-src';
        st.ghost = st.el.cloneNode(true);
        st.ghost.className = 'tile drag-ghost';
        st.ghost.style.width = st.w + 'px';
        st.ghost.style.height = st.h + 'px';
        /* 克隆卡挂在 body 上，继承不到 #grid 上的 --fsz/--unit/--cellw 这些变量，
           图标/文字的 calc() 会掉回默认值（看起来「卡片被放大」），所以把变量一起搬过去 */
        var gvars = ['--fsz', '--fsz-t', '--fsz-n', '--fsz-v', '--fsz-s', '--cellw', '--cellh', '--unit', '--k'];
        for (var gi = 0; gi < gvars.length; gi++) {
          var gv = el.grid.style.getPropertyValue(gvars[gi]);
          if (gv) st.ghost.style.setProperty(gvars[gi], gv);
        }
        document.body.appendChild(st.ghost);
        actLog('drag start ' + st.entity);
      }
      if (ev.cancelable) ev.preventDefault();
      st.ghost.style.left = (pt.clientX - st.w / 2) + 'px';
      st.ghost.style.top = (pt.clientY - st.h / 2) + 'px';
      /* 手指底下是哪张卡：elementFromPoint 会跳过 ghost（它是 pointer-events:none）。
         手指落在隐藏的源卡本体上时保持上一次落位判断、直接返回：插到目标卡前面时
         源卡正好坐到手指底下，若判成「无目标」就会重排回原序 → 目标卡回到手指下 →
         又被判「插前面」，两个状态随 touchmove 来回翻 = 目标卡来回闪。 */
      var under = document.elementFromPoint(pt.clientX, pt.clientY);
      var target = under ? closest(under, 'tile') : null;
      if (target && target === st.el) return;
      if (target && target.className.indexOf('drag-ghost') >= 0) target = null;
      if (target && !target.getAttribute('data-entity')) target = null;   /* 添加格之类没有实体的不算 */
      /* 手指没压在卡上（大卡拖过去很常见：ghost 中心=手指，常落在卡间空白）：
         取离手指最近的卡当落位目标，「往左移」就不用刻意指到目标卡上面才生效 */
            if (!target) target = nearestTile(st, pt.clientX, pt.clientY);
      if (target) {
        /* 用户定案（2026-12-28）：以目标卡中线为 1/2 界——手指越过中线才翻到另一侧
           （上/左=插前面、下/右=插后面），不超过中线保持上次判断不动。
           主导轴选上下还是左右比（偏得明显的那轴），过线判定留 8px 余量，
           手指骑在中线上微抖不会来回翻。大卡往左放 = 横向主导 = 插前面。 */
        var trc = target.getBoundingClientRect();
        var ddx = pt.clientX - (trc.left + trc.width / 2);
        var ddy = pt.clientY - (trc.top + trc.height / 2);
        var M = 8;
        if (Math.abs(ddy) >= Math.abs(ddx) + 6) {
          if (ddy > M) st.after = true;
          else if (ddy < -M) st.after = false;
        } else if (Math.abs(ddx) >= Math.abs(ddy) + 6) {
          if (ddx > M) st.after = true;
          else if (ddx < -M) st.after = false;
        }
      }
      if (target !== st.over) {
        if (st.over) st.over.className = st.over.className.replace(/\s*drag-over/g, '');
        st.over = target;
        if (target) target.className += ' drag-over';
      }
      /* 实时让位（Launcher3/iOS 桌面同款）：落位变化（换了目标卡或前后翻转）就立刻重排，
         其余卡 FLIP 滑向新位置，源卡（不可见）坐在将要落的那个格子里，不等松手才一次性重排 */
      /* 没目标（手指离所有卡都远）：冻结上一次判断、不弹回——大卡重排会挪很多布局，
         手指一会儿近卡一会儿远卡的话会在「重排/还原」之间来回摆；松手时才再查远近 */
      var pvKey = target ? (target.getAttribute('data-entity') + (st.after ? ':1' : ':0')) : st.pvKey;
      if (pvKey !== st.pvKey) { st.pvKey = pvKey; dragReflow(st, target); }
    }

    function dragEnd(ev) {
      var st = S.drag;
      if (!st) return;
      S.drag = null;
      if (!st.started) return;               /* 没超过阈值：交给 click 去选中 */
      if (ev && ev.cancelable) ev.preventDefault();
      st.el.className = st.el.className.replace(/\s*drag-src/g, '');
      if (st.ghost && st.ghost.parentNode) st.ghost.parentNode.removeChild(st.ghost);
      if (st.over) st.over.className = st.over.className.replace(/\s*drag-over/g, '');
      setTimeout(function () { S.dragFired = false; }, 400);
/* 取消语义：整段拖动从没判到过有效目标（st.over 一直是 null）才还原原序；
         只要拖过某张卡，松手就提交预览落位——大卡重排后卡片自己挪走了，
         手指离旧位置远不代表想取消（看到什么预览就提交什么） */
      var target = st.over ? st.over.getAttribute('data-entity') : null;
      var dropped = false;
      if (target && target !== st.entity) dropped = editDrop(st.entity, target, st.after);
      /* 没落在有效目标上（或顺序没变）：把网格 FLIP 滑回拖动开始时的顺序 */
      if (!dropped) dragRestore(st);
      actLog('drag end ' + st.entity);
    }
    /* 手指最近的卡（排除源卡/添加格/克隆）；超过 240px 返回 null */
    function nearestTile(st, x, y) {
      var kids = el.grid.children, best = null, bestD = 1e18;
      for (var ti = 0; ti < kids.length; ti++) {
        var kn = kids[ti];
        if (kn.id === 'addTile' || kn === st.el || !kn.getAttribute('data-entity')) continue;
        if (kn.className.indexOf('drag-ghost') >= 0) continue;
        var kr = kn.getBoundingClientRect();
        var kcx = kr.left + kr.width / 2 - x, kcy = kr.top + kr.height / 2 - y;
        var kd = kcx * kcx + kcy * kcy;
        if (kd < bestD) { bestD = kd; best = kn; }
      }
      return bestD < 240 * 240 ? best : null;
    }

    /* ---------- 拖动实时让位（FLIP） ----------
       真机启动器（Launcher3 的 performReorder、iOS 桌面）拖一张卡时其余卡实时滑开让位，
       不是松手才一次性重排。Chromium 转不了 grid-column/grid-row 这种离散属性，
       所以用 FLIP：先量旧位置 → 重排 DOM + placeTiles → 贴反向 translate →
       提交布局后清掉，让 transform 滑回 0（只动 transform/opacity，老 WebView 不掉帧）。 */
    function gridOrderNow() {
      var cur = [], ch = el.grid.children, i, e2;
      for (i = 0; i < ch.length; i++) {
        if (ch[i].id === 'addTile') continue;
        e2 = ch[i].getAttribute ? ch[i].getAttribute('data-entity') : null;
        if (e2) cur.push(e2);
      }
      return cur;
    }
    function applyGridOrder(order) {
      var byEnt = {}, addTile = null, ch = el.grid.children, i, e2;
      for (i = 0; i < ch.length; i++) {
        if (ch[i].id === 'addTile') { addTile = ch[i]; continue; }
        e2 = ch[i].getAttribute ? ch[i].getAttribute('data-entity') : null;
        if (e2) byEnt[e2] = ch[i];
      }
      for (i = 0; i < order.length; i++) {
        var n = byEnt[order[i]];
        if (n) el.grid.appendChild(n);          /* appendChild 已存在节点 = 移动，顺序即 order */
      }
      if (addTile) el.grid.appendChild(addTile);
    }
    function flipMove(mutate) {
      var ch = el.grid.children, i, nodes = [], rects0 = [];
      for (i = 0; i < ch.length; i++) { nodes.push(ch[i]); rects0.push(ch[i].getBoundingClientRect()); }
      mutate();
      for (i = 0; i < nodes.length; i++) {
        var r1 = nodes[i].getBoundingClientRect();
        var dx = rects0[i].left - r1.left, dy = rects0[i].top - r1.top;
        if (dx * dx + dy * dy < 1) continue;
        nodes[i].style.transition = 'none';
        nodes[i].style.transform = 'translate(' + Math.round(dx) + 'px,' + Math.round(dy) + 'px)';
      }
      void el.grid.offsetWidth;                  /* 先提交反向位移（这一帧不动画） */
      for (i = 0; i < nodes.length; i++) {
        if (!nodes[i].style.transform) continue;
        nodes[i].style.transition = 'transform .18s cubic-bezier(.22,1,.36,1)';
        nodes[i].style.transform = '';           /* 滑回新位置 */
      }
    }
    function dragReflow(st, target) {
      var order = st.baseOrder.slice(), i, ent = st.entity;
      if (target) {
        var tEnt = target.getAttribute('data-entity');
        if (tEnt && tEnt !== ent) {
          i = order.indexOf(ent);
          if (i >= 0) order.splice(i, 1);
          var j = order.indexOf(tEnt);
          if (j >= 0) order.splice(st.after ? j + 1 : j, 0, ent);
        }
      }
      if (gridOrderNow().join('#') === order.join('#')) return;   /* 已是目标顺序：别动 */
      flipMove(function () { applyGridOrder(order); placeTiles(); });
    }
    function dragRestore(st) {
      if (gridOrderNow().join('#') === st.baseOrder.join('#')) return;
      flipMove(function () { applyGridOrder(st.baseOrder); placeTiles(); });
    }

    el.grid.addEventListener('touchstart', dragStart, true);
    el.grid.addEventListener('mousedown', dragStart, true);
    document.addEventListener('touchmove', dragMove, { passive: false, capture: true });
    document.addEventListener('mousemove', dragMove, true);
    document.addEventListener('touchend', dragEnd, true);
    document.addEventListener('touchcancel', dragEnd, true);
    document.addEventListener('mouseup', dragEnd, true);

    /* ---------- 卡片百分比进度条：点/拖直接改亮度 ----------
       这三段在磁贴拉伸之后注册，所以拖动开始时能先一步清掉长按定时器
       （同一个 touchstart 上，长按监听器先跑、我们后跑，正好把它取消）。
       横坐标 → 百分比是纯函数 pctFromX()，离线单测可以直接断言。 */
    function pctPt(ev) {
      if (ev.touches && ev.touches.length) return ev.touches[0];
      if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
      return ev;
    }
    function pctAt(ev, bar) {
      var pt = pctPt(ev);
      if (!pt || pt.clientX == null) return null;
      var rc = bar.getBoundingClientRect();
      return pctFromX(pt.clientX, rc.left, rc.width);
    }
    /** 本地先画、再异步告诉 HA：手指看到的响应不受网络延迟影响 */
    function pctPaint(d, p) {
      d.pct = p;
      setBarPct(d.bar, p);
      patch(d.entity, 'on', { brightness: Math.round(p * 255 / 100) });
    }
    function pctSend(d, force) {
      var now = Date.now();
      if (!force && now - d.sentAt < 140) return;   /* 拖动中限流，别把 HA 打满 */
      /* 点一下 = down 已发、up 同值：不再重发（0.7.109 前一下点两遍命令） */
      if (force && d.sentPct === d.pct) return;
      d.sentAt = now;
      d.sentPct = d.pct;
      /* 发出去之后的一小段时间里，HA 推回来的中间值不覆盖本地手感：
         过渡灯会一条条回包，照画就会出现「松手后自己往回弹」。
         0.7.109：窗口从固定 1.5s 改成「到目标放行」（见 paintTileBar），最长 5s——
         鱼缸灯这类慢过渡灯 1.5s 根本不够，窗口一过条就被中间值拽着走 */
      S.pctHold = { entity: d.entity, target: d.pct, until: now + 5000 };
      var data = { entity_id: d.entity };
      data[d.meta.key] = d.pct;
      callService(d.meta.domain, d.meta.service, data).then(null, function () { });
    }
    function barDown(ev) {
      if (S.editing) return;
      var bar = closest(ev.target, 't-bar');
      if (!bar || bar.getAttribute('data-role') !== 'pbar') return;
      var tileEl = closest(bar, 'tile');
      if (!tileEl) return;
      var idx = S.tileEls.indexOf(tileEl);
      var item = idx >= 0 ? S.items[idx] : null;
      if (!item) return;
      var entity = item.tile.entity;
      if (isNa(stateOf(entity))) return;
      var meta = pctMeta(item.tile, attrsOf(entity));
      if (!meta) return;
      var p = pctAt(ev, bar);
      if (p == null) return;
      S.pctDrag = { entity: entity, bar: bar, meta: meta, pct: meta.pct, sentAt: 0, sentPct: -1 };
      S.pctFired = true;
      clearTimeout(S.lpTimer);
      clearTimeout(S.holdTimer);
      if (bar.className.indexOf('dragging') < 0) bar.className = 't-bar dragging';
      actLog('pct down ' + entity + ' ' + p);
      pctPaint(S.pctDrag, p);
      pctSend(S.pctDrag, true);
      if (ev.cancelable) ev.preventDefault();
    }
    function barMove(ev) {
      var d = S.pctDrag;
      if (!d) return;
      var p = pctAt(ev, d.bar);
      if (p == null) return;
      if (p !== d.pct) pctPaint(d, p);
      pctSend(d, false);
      if (ev.cancelable) ev.preventDefault();
    }
    function barUp(ev) {
      var d = S.pctDrag;
      if (!d) return;
      S.pctDrag = null;
      pctSend(d, true);
      updateByEntity(d.entity);   /* 拖拽期 patch 限流攒下的最后一笔，松手补齐 */
      S.pctHold = { entity: d.entity, target: d.pct, until: Date.now() + 5000 };
      d.bar.className = 't-bar';
      setTimeout(function () { S.pctFired = false; }, 400);
      actLog('pct up ' + d.entity + ' ' + d.pct);
      if (ev && ev.cancelable) ev.preventDefault();
    }
    el.grid.addEventListener('touchstart', barDown, true);
    el.grid.addEventListener('mousedown', barDown, true);
    document.addEventListener('touchmove', barMove, { passive: false, capture: true });
    document.addEventListener('mousemove', barMove, true);
    document.addEventListener('touchend', barUp, true);
    document.addEventListener('touchcancel', barUp, true);
    document.addEventListener('mouseup', barUp, true);

    /* HA 参考：空调卡面弧环可直接拖——按住弧跟手算角度定温度，松手 set_temperature */
    function arcNodeOf(ev) {
      var t = ev.target;
      while (t && t !== el.grid) {
        if (t.classList && t.classList.contains('t-arc')) return t.closest('.tile');
        t = t.parentNode;
      }
      return null;
    }
    function arcPos(d, ev) {
      var arc = d.node.querySelector('.t-arc');
      var r = arc.getBoundingClientRect();
      var pt = (ev.touches && ev.touches[0]) ? ev.touches[0] : ev;
      var ang = Math.atan2(pt.clientY - (r.top + r.height / 2), pt.clientX - (r.left + r.width / 2)) * 180 / Math.PI;
      if (ang < 0) ang += 360;
      if (ang < 135) ang += 360;
      ang = Math.max(135, Math.min(405, ang));
      d.frac = (ang - 135) / 270;
      d.tgt = Math.round((d.lo + d.frac * (d.hi - d.lo)) / d.step) * d.step;
      d.tgt = Math.round(d.tgt * 100) / 100;
      paintArcCard(d.node, null, stateOf(d.entity), { temperature: d.tgt, min_temp: d.lo, max_temp: d.hi });
      var v = d.node.querySelector('[data-role="val"]');
      if (v) v.innerHTML = d.tgt + '<span class="u">°C</span>';
    }
    function arcDown(ev) {
      var node = arcNodeOf(ev);
      if (!node || S.editing) return;
      var ent = node.getAttribute('data-entity');
      var attrs = attrsOf(ent);
      S.arcDrag = {
        entity: ent, node: node,
        lo: num(attrs.min_temp, 16), hi: num(attrs.max_temp, 32),
        step: num(attrs.target_temp_step, 1)
      };
      arcPos(S.arcDrag, ev);
      ev.stopPropagation();
      if (ev.cancelable) ev.preventDefault();
    }
    function arcMove(ev) {
      if (!S.arcDrag) return;
      arcPos(S.arcDrag, ev);
      if (ev.cancelable) ev.preventDefault();
    }
    function arcUp(ev) {
      var d = S.arcDrag;
      if (!d) return;
      S.arcDrag = null;
      var cur = num(attrsOf(d.entity).temperature, 24);
      patch(d.entity, null, { temperature: d.tgt });
      callService('climate', 'set_temperature', { entity_id: d.entity, temperature: d.tgt })
        .then(null, function () { patch(d.entity, null, { temperature: cur }); });
      actLog('arc drag ' + d.entity + ' ' + d.tgt);
      if (ev && ev.cancelable) ev.preventDefault();
    }
    el.grid.addEventListener('touchstart', arcDown, true);
    el.grid.addEventListener('mousedown', arcDown, true);
    document.addEventListener('touchmove', arcMove, { passive: false, capture: true });
    document.addEventListener('mousemove', arcMove, true);
    document.addEventListener('touchend', arcUp, true);
    document.addEventListener('touchcancel', arcUp, true);
    document.addEventListener('mouseup', arcUp, true);

    el.mask.addEventListener('click', function () {
      /* 打开弹层的那一次触摸，其 click 可能在弹层已经出现之后才派发，
         落点就变成了遮罩 → 会「开了立刻关」，这里给 400ms 静默期 */
      if (S.sheetOpenedAt && Date.now() - S.sheetOpenedAt < 400) return;
      closeSheet();
    });
    el.toast.addEventListener('click', function (ev) {
      /* 带动作的 toast 整条都可以点：整条只有一个语义（撤销），
         不依赖点中那两个字（触屏上 20px 宽的目标太苛刻） */
      if (!toastUndo) return;
      var fn = toastUndo;
      toastUndo = null;
      el.toast.className = 'toast';
      fn();
    });

    /* 长按状态胶囊 → 连接设置（墙上不方便摸电脑时可直接在平板改配置） */
    var cfgTimer = null;
    var cfgPressAt = 0;
    var startCfg = function () { cfgPressAt = new Date().getTime(); clearTimeout(cfgTimer); cfgTimer = setTimeout(openConfigSheet, 800); };
    var cancelCfg = function () {
      clearTimeout(cfgTimer);
      var held = new Date().getTime() - cfgPressAt;
      if (cfgPressAt) actLog('capsule tap held=' + held);
      if (cfgPressAt && held < 700) {
        if (S.unconfigured) {
          /* 还没配置：短按胶囊直接进设置，比"重连"有意义 */
          openConfigSheet();
        } else if (S.real && S.backend && S.backend.reconnect) {
          toast('正在重新连接…');
          S.backend.reconnect();
        }
      }
      cfgPressAt = 0;
    };
    el.status.addEventListener('touchstart', startCfg, false);
    el.status.addEventListener('touchend', cancelCfg, false);
    el.status.addEventListener('touchmove', cancelCfg, false);
    el.status.addEventListener('touchcancel', cancelCfg, false);
    el.status.addEventListener('mousedown', startCfg, false);
    el.status.addEventListener('mouseup', cancelCfg, false);

    /* 长按左上角时间 → 设备/连接诊断（上墙后自己排查用） */
    var diagTimer = null;
    var startDiag = function () { clearTimeout(diagTimer); diagTimer = setTimeout(openDiagSheet, 800); };
    var stopDiag = function () { clearTimeout(diagTimer); };
    ['touchstart', 'mousedown'].forEach(function (ev) { el.time.addEventListener(ev, startDiag, false); });
    ['touchend', 'touchmove', 'touchcancel', 'mouseup'].forEach(function (ev) { el.time.addEventListener(ev, stopDiag, false); });

    el.sheet.addEventListener('click', onSheetClick);
    if (el.view) el.view.addEventListener('click', onSheetClick);
    /* 亮度滑块：input 边拖边生效，change 松手再对齐一次（老 WebView 两个事件行为不一致） */
    ['input', 'change'].forEach(function (ev) {
      el.sheet.addEventListener(ev, onBriInput);
      if (el.view) el.view.addEventListener(ev, onBriInput);
    });
    /* 时间滚轮：事件委托挂在弹层上（设置页会整块重画，绑在滚轮上活不过下一次重画） */
    ['touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (ev) {
      el.sheet.addEventListener(ev, onWheelTouch, false);
      if (el.view) el.view.addEventListener(ev, onWheelTouch, false);
    });
    if (el.view) el.view.addEventListener('pointerdown', function (e) {
      var t = closest(e.target, null, 'data-act');
      if (!t) return;
      t.className += ' hit';
      setTimeout(function () { t.className = t.className.replace(/ hit/g, ''); }, 160);
    });

    document.addEventListener('keydown', function (ev) {
      if (ev.keyCode !== 27) return;
      if (pickKind) { closePick(); return; }   /* 小窗开着先关小窗，别把底下的弹层一起收了 */
      closeSheet();
    });
  }

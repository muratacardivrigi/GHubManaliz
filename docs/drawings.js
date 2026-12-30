/*
 * Manaliz — çizim katmanı (TradingView tarzı araçlar)
 *
 * Grafiğin üstüne şeffaf bir <canvas> konur; çizimler zaman/fiyat olarak saklanır
 * ve her kaydırma/yakınlaştırmada piksel koordinatına yeniden çevrilir.
 * Yalnız ana (mum) panelinde çalışır.
 *
 * Zaman: UTC saniye (Swift tarafında sembol başına saklanır). Grafik zamanı yerel
 * saate kaydırılmış olduğundan dönüşümde payload.tz eklenir/çıkarılır.
 * Mum aralığı düzenli olduğundan zaman ↔ "logical" indeks doğrusal çevrilir;
 * böylece son mumun sağındaki boş alana da çizim yapılabilir.
 */
(function () {
  "use strict";

  const TWO_POINT = { trend: 1, ray: 1, rect: 1, range: 1, fib: 1 };
  const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const FIB_COLORS = ["#8A8A90", "#E74C3C", "#F39C12", "#2ECC71", "#2DD4C4", "#5DADE2", "#8A8A90"];
  const COLOR = "#2DD4C4";
  const HIT = 6;

  function create(api) {
    // api: { el, chart(), series(), payload(), num(v), post(msg), readOnly? } — readOnly: çizimler görünür, dokunulmaz (Safari sürümü)
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position:absolute;inset:0;z-index:4;pointer-events:none;";
    api.el.parentNode.appendChild(canvas);
    const ctx = canvas.getContext("2d");

    let tool = "cursor";
    let items = [];          // kalıcı çizimler
    let selectedId = null;
    let draft = null;        // oluşturulmakta olan çizim
    let downPos = null;      // draft başlangıç basışı (sürükleyerek çizim için)
    let drag = null;         // { id, handle, start, orig }
    let pressCaptured = false;

    // ── Koordinat dönüşümleri ─────────────────────────────────────
    function ready() {
      const p = api.payload();
      return api.chart() && api.series() && p && p.candles.length;
    }
    function t0() { return api.payload().candles[0].time; }

    function tToX(t) {
      const p = api.payload();
      const L = (t + p.tz - t0()) / p.intervalSec;
      // Lightweight Charts kesirli logical için 0 döndürüyor (ör. 4h'te çizilmiş 08:00
      // noktası 1d grafikte 1003.33 → çizgi en sola kaçıyordu). İki komşu tam sayı
      // arasında doğrusal hesapla.
      const ts = api.chart().timeScale();
      const L0 = Math.floor(L), f = L - L0;
      const x0 = ts.logicalToCoordinate(L0);
      if (x0 == null) return null;
      if (f < 1e-9) return x0;
      const x1 = ts.logicalToCoordinate(L0 + 1);
      return x1 == null ? x0 : x0 + (x1 - x0) * f;
    }
    function pToY(price) {
      const y = api.series().priceToCoordinate(price);
      return y == null ? null : y;
    }
    function toPoint(x, y) {
      const p = api.payload();
      const L = api.chart().timeScale().coordinateToLogical(x);
      const price = api.series().coordinateToPrice(y);
      if (L == null || price == null) return null;
      return { t: Math.round(t0() + Math.round(L) * p.intervalSec - p.tz), p: price };
    }
    function plotRect() {
      const c = api.chart();
      let h = 0;
      try { h = c.panes()[0].getHeight(); } catch (e) { h = canvas.clientHeight; }
      return { w: c.timeScale().width(), h: h };
    }
    function localPos(e) {
      const r = api.el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function inPlot(pos) {
      const r = plotRect();
      return pos.x >= 0 && pos.y >= 0 && pos.x <= r.w && pos.y <= r.h;
    }

    // ── Çizim ─────────────────────────────────────────────────────
    function resize() {
      const dpr = window.devicePixelRatio || 1;
      const w = api.el.clientWidth, h = api.el.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
        canvas.style.width = w + "px"; canvas.style.height = h + "px";
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function redraw() {
      resize();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!ready()) return;
      const r = plotRect();
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, r.w, r.h); ctx.clip();
      items.forEach(function (d) { drawOne(d, d.id === selectedId, r); });
      if (draft) drawOne(draft, true, r);
      ctx.restore();
    }

    function label(text, x, y, bg, align) {
      ctx.font = "11px -apple-system, BlinkMacSystemFont, sans-serif";
      const w = ctx.measureText(text).width + 10, h = 18;
      let lx = align === "right" ? x - w : (align === "center" ? x - w / 2 : x);
      ctx.fillStyle = bg; ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, y - h / 2, w, h, 4); else ctx.rect(lx, y - h / 2, w, h);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF"; ctx.textBaseline = "middle";
      ctx.fillText(text, lx + 5, y + 0.5);
    }

    function handle(x, y) {
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = "#13141A"; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = "#FFFFFF"; ctx.stroke();
    }

    function line(x1, y1, x2, y2, color, width, dash) {
      ctx.beginPath(); ctx.setLineDash(dash || []);
      ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
      ctx.strokeStyle = color; ctx.lineWidth = width || 1.5; ctx.stroke();
      ctx.setLineDash([]);
    }

    function drawOne(d, sel, r) {
      const color = d.color || COLOR;
      const ax = tToX(d.a.t), ay = pToY(d.a.p);
      const bx = d.b ? tToX(d.b.t) : null, by = d.b ? pToY(d.b.p) : null;
      const w = sel ? 2 : 1.5;

      switch (d.type) {
        case "hline":
          if (ay == null) return;
          line(0, ay, r.w, ay, color, w);
          label(api.num(d.a.p), r.w - 2, ay, color, "right");
          if (sel && ax != null) handle(ax, ay);
          return;
        case "vline":
          if (ax == null) return;
          line(ax, 0, ax, r.h, color, w);
          if (sel && ay != null) handle(ax, ay);
          return;
      }
      if (ax == null || ay == null || bx == null || by == null) return;

      if (d.type === "trend") {
        line(ax, ay, bx, by, color, w);
      } else if (d.type === "ray") {
        // a → b yönünde grafiğin kenarına kadar uzat
        const dx = bx - ax, dy = by - ay;
        let k = 1;
        if (Math.abs(dx) > 0.01) k = Math.max(1, ((dx > 0 ? r.w : 0) - ax) / dx);
        else if (Math.abs(dy) > 0.01) k = Math.max(1, ((dy > 0 ? r.h : 0) - ay) / dy);
        line(ax, ay, ax + dx * k, ay + dy * k, color, w);
      } else if (d.type === "rect") {
        ctx.fillStyle = "rgba(45,212,196,0.10)";
        ctx.fillRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
        ctx.lineWidth = w; ctx.strokeStyle = color;
        ctx.strokeRect(Math.min(ax, bx), Math.min(ay, by), Math.abs(bx - ax), Math.abs(by - ay));
      } else if (d.type === "range") {
        drawRange(d, ax, ay, bx, by, sel);
      } else if (d.type === "fib") {
        drawFib(d, ax, ay, bx, by);
      }
      if (sel) { handle(ax, ay); handle(bx, by); }
    }

    // Fiyat aralığı: kutu + dikey ok + fark etiketi
    function drawRange(d, ax, ay, bx, by) {
      const up = d.b.p >= d.a.p;
      const col = up ? "#2ECC71" : "#E74C3C";
      const fill = up ? "rgba(46,204,113,0.13)" : "rgba(231,76,60,0.13)";
      const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx);
      ctx.fillStyle = fill;
      ctx.fillRect(x1, Math.min(ay, by), x2 - x1, Math.abs(by - ay));
      line(x1, ay, x2, ay, col, 1); line(x1, by, x2, by, col, 1);
      const mx = (x1 + x2) / 2;
      line(mx, ay, mx, by, col, 1.5);
      // ok ucu
      const dir = by < ay ? 1 : -1;
      ctx.beginPath(); ctx.moveTo(mx, by); ctx.lineTo(mx - 5, by + 7 * dir); ctx.lineTo(mx + 5, by + 7 * dir);
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();

      const diff = d.b.p - d.a.p;
      const pct = d.a.p ? diff / d.a.p * 100 : 0;
      const bars = Math.round(Math.abs(d.b.t - d.a.t) / api.payload().intervalSec);
      const text = (diff >= 0 ? "+" : "") + api.num(diff) + "  (" + (pct >= 0 ? "+" : "") + pct.toFixed(2) + "%)  ·  " + bars + " bar";
      const ly = up ? Math.min(ay, by) - 14 : Math.max(ay, by) + 14;
      label(text, mx, ly, col, "center");
    }

    // Fibonacci düzeltme: 1 = başlangıç (a), 0 = bitiş (b)
    function drawFib(d, ax, ay, bx, by) {
      const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx);
      line(ax, ay, bx, by, "rgba(138,138,144,0.6)", 1, [4, 4]);
      FIB.forEach(function (lv, i) {
        const price = d.b.p + (d.a.p - d.b.p) * lv;
        const y = pToY(price);
        if (y == null) return;
        line(x1, y, x2, y, FIB_COLORS[i], 1);
        ctx.font = "10px -apple-system, sans-serif";
        ctx.fillStyle = FIB_COLORS[i]; ctx.textBaseline = "bottom";
        ctx.fillText(lv + "  (" + api.num(price) + ")", x1 + 3, y - 1);
      });
    }

    // ── İsabet testi ─────────────────────────────────────────────
    function distSeg(px, py, x1, y1, x2, y2) {
      const dx = x2 - x1, dy = y2 - y1;
      const L = dx * dx + dy * dy;
      let t = L ? ((px - x1) * dx + (py - y1) * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
    }

    function hitTest(pos) {
      const r = plotRect();
      // Önce seçili çizimin tutamaçları
      const sel = items.find(function (d) { return d.id === selectedId; });
      if (sel) {
        const ax = tToX(sel.a.t), ay = pToY(sel.a.p);
        if (ax != null && ay != null && Math.hypot(pos.x - ax, pos.y - ay) <= HIT + 2) return { d: sel, handle: "a" };
        if (sel.b) {
          const bx = tToX(sel.b.t), by = pToY(sel.b.p);
          if (bx != null && by != null && Math.hypot(pos.x - bx, pos.y - by) <= HIT + 2) return { d: sel, handle: "b" };
        }
      }
      for (let i = items.length - 1; i >= 0; i--) {
        const d = items[i];
        const ax = tToX(d.a.t), ay = pToY(d.a.p);
        if (d.type === "hline") { if (ay != null && Math.abs(pos.y - ay) <= HIT) return { d: d, handle: null }; continue; }
        if (d.type === "vline") { if (ax != null && Math.abs(pos.x - ax) <= HIT) return { d: d, handle: null }; continue; }
        if (!d.b) continue;
        const bx = tToX(d.b.t), by = pToY(d.b.p);
        if (ax == null || ay == null || bx == null || by == null) continue;
        const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
        if (d.type === "trend") { if (distSeg(pos.x, pos.y, ax, ay, bx, by) <= HIT) return { d: d, handle: null }; }
        else if (d.type === "ray") {
          const dx = bx - ax, dy = by - ay;
          const k = Math.abs(dx) > 0.01 ? Math.max(1, ((dx > 0 ? r.w : 0) - ax) / dx) : 1;
          if (distSeg(pos.x, pos.y, ax, ay, ax + dx * k, ay + dy * k) <= HIT) return { d: d, handle: null };
        } else if (d.type === "fib") {
          if (pos.x >= x1 - HIT && pos.x <= x2 + HIT) {
            for (const lv of FIB) {
              const y = pToY(d.b.p + (d.a.p - d.b.p) * lv);
              if (y != null && Math.abs(pos.y - y) <= HIT) return { d: d, handle: null };
            }
          }
        } else if (pos.x >= x1 - HIT && pos.x <= x2 + HIT && pos.y >= y1 - HIT && pos.y <= y2 + HIT) {
          return { d: d, handle: null };   // rect / range: içi veya kenarı
        }
      }
      return null;
    }

    // ── Durum değişiklikleri ─────────────────────────────────────
    function commit() { api.post({ type: "drawings", items: items }); }

    function select(id) {
      if (selectedId === id) return;
      selectedId = id;
      api.post({ type: "selection", selected: !!id });
    }

    function finishTool() {
      draft = null; downPos = null;
      if (tool !== "cursor") { tool = "cursor"; api.el.style.cursor = ""; api.post({ type: "toolDone" }); }
    }

    function uid() { return "d" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

    function addDrawing(d) {
      items.push(d);
      select(d.id);
      commit();
      finishTool();
      redraw();
    }

    // ── Fare ─────────────────────────────────────────────────────
    function onDown(e) {
      if (e.type === "mousedown") {             // pointerdown'da yakalandıysa uyumluluk olayını da durdur
        if (pressCaptured) { e.stopPropagation(); e.preventDefault(); }
        return;
      }
      pressCaptured = false;
      if (api.readOnly || e.button !== 0 || !ready()) return;
      const pos = localPos(e);
      if (!inPlot(pos)) return;

      if (tool !== "cursor") {
        pressCaptured = true; e.stopPropagation(); e.preventDefault();
        const pt = toPoint(pos.x, pos.y);
        if (!pt) return;
        if (!TWO_POINT[tool]) {
          addDrawing({ id: uid(), type: tool, a: pt, b: null, color: COLOR });
          return;
        }
        if (!draft) {
          draft = { id: uid(), type: tool, a: pt, b: { t: pt.t, p: pt.p }, color: COLOR };
          downPos = pos;
        } else {
          draft.b = pt;
          const d = draft; draft = null;
          addDrawing(d);
        }
        redraw();
        return;
      }

      const hit = hitTest(pos);
      if (hit) {
        pressCaptured = true; e.stopPropagation(); e.preventDefault();
        select(hit.d.id);
        drag = { id: hit.d.id, handle: hit.handle, start: pos,
                 orig: JSON.parse(JSON.stringify(hit.d)) };
        redraw();
      } else if (selectedId) {
        select(null);
        redraw();
      }
    }

    function movePoint(pt, dx, dy) {
      const x = tToX(pt.t), y = pToY(pt.p);
      if (x == null || y == null) return pt;
      return toPoint(x + dx, y + dy) || pt;
    }

    function onMove(e) {
      if (!ready()) return;
      const pos = localPos(e);
      if (drag) {
        const d = items.find(function (x) { return x.id === drag.id; });
        if (!d) { drag = null; return; }
        const dx = pos.x - drag.start.x, dy = pos.y - drag.start.y;
        if (drag.handle === "a") d.a = toPoint(pos.x, pos.y) || d.a;
        else if (drag.handle === "b") d.b = toPoint(pos.x, pos.y) || d.b;
        else {
          d.a = movePoint(drag.orig.a, dx, dy);
          if (drag.orig.b) d.b = movePoint(drag.orig.b, dx, dy);
        }
        redraw();
        return;
      }
      if (draft) {
        const pt = toPoint(pos.x, pos.y);
        if (pt) { draft.b = pt; }
      }
      redraw();   // fiyat ekseni sürüklenince de koordinatlar değişir
    }

    function onUp(e) {
      if (drag) { drag = null; commit(); return; }
      if (draft && downPos) {
        const pos = localPos(e);
        // Sürükleyerek çizim: bırakınca bitir; tek tıkta ikinci tıklamayı bekle
        if (Math.hypot(pos.x - downPos.x, pos.y - downPos.y) > 5) {
          const pt = toPoint(pos.x, pos.y);
          if (pt) draft.b = pt;
          const d = draft; draft = null;
          addDrawing(d);
        }
      }
    }

    api.el.addEventListener("pointerdown", onDown, true);
    api.el.addEventListener("mousedown", onDown, true);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    new ResizeObserver(redraw).observe(api.el);

    window.addEventListener("keydown", function (e) {
      if (api.readOnly) return;
      if (e.key === "Escape") { finishTool(); redraw(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && selectedId) { removeSelected(); e.preventDefault(); }
    });

    function removeSelected() {
      if (!selectedId) return;
      items = items.filter(function (d) { return d.id !== selectedId; });
      select(null);
      commit();
      redraw();
    }

    // ── Dış API ──────────────────────────────────────────────────
    return {
      // Tam çizimde Swift'ten gelir; seçim, çizim hâlâ varsa korunur
      setItems: function (list) {
        if (drag) return;
        items = (list || []).slice();
        if (selectedId && !items.some(function (d) { return d.id === selectedId; })) select(null);
        redraw();
      },
      setTool: function (t) {
        tool = t || "cursor";
        draft = null; downPos = null;
        api.el.style.cursor = tool === "cursor" ? "" : "crosshair";
        if (tool !== "cursor") select(null);
        redraw();
      },
      deleteSelected: removeSelected,
      clear: function () { items = []; select(null); commit(); redraw(); },
      redraw: redraw
    };
  }

  window.ManalizDrawings = { create: create };
})();

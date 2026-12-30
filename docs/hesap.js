'use strict';
// GHubManaliz — gösterge hesapları (ağ ve ekran yok; saf hesap).
// Mum: {t,o,h,l,c,v,b}  t = açılış (ms), b = alıcı hacmi. Çıktı dizileri mumlarla hizalıdır, hesaplanamayan nokta null.
(function (kok) {
  // ── Zaman dilimleri
  const DK = 60000, SA = 60 * DK, GUN = 24 * SA;
  const DILIM = {
    '5m':  { ms: 5 * DK,  ust: '4h',  oi: '5m' },
    '15m': { ms: 15 * DK, ust: '12h', oi: '5m' },
    '1h':  { ms: SA,      ust: '1d',  oi: '15m' },
    '4h':  { ms: 4 * SA,  ust: '3d',  oi: '1h' },
    '1d':  { ms: GUN,     ust: '1w',  oi: '4h' },
    '1w':  { ms: 7 * GUN, ust: '1M',  oi: '1d' }
  };

  // ── Gösterge ayarları (TradingView'in standart değerleri)
  const AYAR = {
    ema: [20, 50, 200], ribbon: [20, 25, 30, 35, 40, 45, 50, 55], ribbonLog: 0,
    mtType: 1, mtFast: 5, mtSlow: 10, mtSafetyType: 1, mtSafety: 55, mtHtfType: 0, mtHtf: 9, mtFlags: 1, mtZones: 1,
    stPeriod: 10, stMult: 3, tenkan: 9, kijun: 26, senkouB: 52, bbPeriod: 20, bbMult: 2, donchianLen: 20, breakoutVol: 1,
    rsiPeriod: 14, rsiUpper: 70, rsiLower: 30, rsiX1: 14, rsiX2: 50,
    stochRsiLen: 14, stochLen: 14, stochK: 3, stochD: 3, stochUpper: 80, stochLower: 20,
    macdFast: 12, macdSlow: 26, macdSignal: 9, cciPeriod: 20, cciLevel: 100, adxPeriod: 14, adxLevel: 25,
    obvEma: 14, liqMarkK: 100, heatModel: 1, heatWinH: 0, cbpSma: 14
  };

  // ── Yardımcılar
  const bos = n => new Array(n).fill(null);
  function topla(v, a, b) { let s = 0; for (let i = a; i < b; i++) s += v[i]; return s; }
  /** Kısa diziyi mumlara hizalar: v[0] → bas. mum */
  function hizala(v, bas, n) {
    const o = bos(n);
    if (bas >= 0) for (let j = 0; j < v.length && bas + j < n; j++) o[bas + j] = v[j];
    return o;
  }
  function sikistir(s) {
    const i = s.findIndex(x => x !== null);
    return i < 0 ? { bas: 0, v: [] } : { bas: i, v: s.slice(i).map(x => x === null ? 0 : x) };
  }
  /** Wilder ortalaması, SMA ile başlar */
  function rma(v, p) {
    if (p <= 0 || v.length < p) return [];
    let e = topla(v, 0, p) / p; const o = [e];
    for (let i = p; i < v.length; i++) { e = (e * (p - 1) + v[i]) / p; o.push(e); }
    return o;
  }
  function emaD(v, p) {
    if (p <= 0 || v.length < p) return [];
    const k = 2 / (p + 1); let e = topla(v, 0, p) / p; const o = [e];
    for (let i = p; i < v.length; i++) { e = v[i] * k + e * (1 - k); o.push(e); }
    return o;
  }
  function smaD(v, p) {
    if (p <= 0 || v.length < p) return [];
    let s = topla(v, 0, p); const o = [s / p];
    for (let i = p; i < v.length; i++) { s += v[i] - v[i - p]; o.push(s / p); }
    return o;
  }
  function wmaD(v, p) {
    if (p <= 0 || v.length < p) return [];
    const den = p * (p + 1) / 2, o = [];
    for (let i = p - 1; i < v.length; i++) { let s = 0; for (let j = 0; j < p; j++) s += v[i - p + 1 + j] * (j + 1); o.push(s / den); }
    return o;
  }
  const ema = (v, p) => hizala(emaD(v, p), p - 1, v.length);
  /** 0 SMA, 1 EMA, 2 WMA */
  const ma = (tur, v, p) => hizala((tur === 0 ? smaD : tur === 2 ? wmaD : emaD)(v, p), p - 1, v.length);

  function rsi(c, p) {
    const n = c.length, o = bos(n);
    if (p <= 0 || n <= p) return o;
    const g = [], l = [];
    for (let i = 1; i < n; i++) { const d = c[i] - c[i - 1]; g.push(Math.max(d, 0)); l.push(Math.max(-d, 0)); }
    let ag = topla(g, 0, p) / p, al = topla(l, 0, p) / p;
    const deger = () => al === 0 ? 100 : 100 - 100 / (1 + ag / al);
    o[p] = deger();
    for (let i = p; i < g.length; i++) { ag = (ag * (p - 1) + g[i]) / p; al = (al * (p - 1) + l[i]) / p; o[i + 1] = deger(); }
    return o;
  }
  function stochRSI(c, rl, sl, kP, dP) {
    const n = c.length, r = sikistir(rsi(c, rl));
    if (sl <= 0 || r.v.length < sl) return { k: bos(n), d: bos(n) };
    const ham = [];
    for (let i = sl - 1; i < r.v.length; i++) {
      let lo = Infinity, hi = -Infinity;
      for (let j = i - sl + 1; j <= i; j++) { lo = Math.min(lo, r.v[j]); hi = Math.max(hi, r.v[j]); }
      ham.push(hi === lo ? 0 : (r.v[i] - lo) / (hi - lo) * 100);
    }
    const ks = smaD(ham, kP), ds = smaD(ks, dP), kb = r.bas + sl - 1 + kP - 1;
    return { k: hizala(ks, kb, n), d: hizala(ds, kb + dP - 1, n) };
  }
  function macd(c, f, s, sg) {
    const ef = ema(c, f), es = ema(c, s);
    const m = ef.map((a, i) => a !== null && es[i] !== null ? a - es[i] : null), k = sikistir(m);
    const sig = hizala(emaD(k.v, sg), k.bas + sg - 1, c.length);
    return { m, s: sig, h: m.map((a, i) => a !== null && sig[i] !== null ? a - sig[i] : null) };
  }
  const gercekAralik = (a, e) => Math.max(a.h - a.l, Math.abs(a.h - e.c), Math.abs(a.l - e.c));
  function atrD(cs, p) {
    if (cs.length <= p) return [];
    const tr = []; for (let i = 1; i < cs.length; i++) tr.push(gercekAralik(cs[i], cs[i - 1]));
    return rma(tr, p);
  }
  function adx(cs, p) {
    const n = cs.length, A = bos(n), P = bos(n), M = bos(n);
    if (n <= p * 2 + 2) return { adx: A, arti: P, eksi: M };
    const tr = [], pd = [], md = [];
    for (let i = 1; i < n; i++) {
      const c = cs[i], e = cs[i - 1], up = c.h - e.h, dn = e.l - c.l;
      tr.push(gercekAralik(c, e)); pd.push(up > dn && up > 0 ? up : 0); md.push(dn > up && dn > 0 ? dn : 0);
    }
    const wt = v => { if (v.length < p) return []; let s = topla(v, 0, p); const o = [s]; for (let i = p; i < v.length; i++) { s = s - s / p + v[i]; o.push(s); } return o; };
    const T = wt(tr), Pp = wt(pd), Mm = wt(md), dx = [], yer = [];
    for (let i = 0; i < T.length; i++) {
      if (!(T[i] > 0)) continue;
      const a = 100 * Pp[i] / T[i], b = 100 * Mm[i] / T[i], t = a + b;
      P[p + i] = a; M[p + i] = b;
      dx.push(t > 0 ? 100 * Math.abs(a - b) / t : 0); yer.push(p + i);
    }
    rma(dx, p).forEach((v, j) => { A[yer[p - 1 + j]] = v; });
    return { adx: A, arti: P, eksi: M };
  }
  function bollinger(c, p, k) {
    const n = c.length, u = bos(n), m = bos(n), l = bos(n);
    if (p > 0) for (let i = p - 1; i < n; i++) {
      const o = topla(c, i - p + 1, i + 1) / p; let t = 0;
      for (let j = i - p + 1; j <= i; j++) t += (c[j] - o) * (c[j] - o);
      const sd = Math.sqrt(t / p); u[i] = o + k * sd; m[i] = o; l[i] = o - k * sd;
    }
    return { u, m, l };
  }
  function cci(cs, p) {
    const n = cs.length, o = bos(n), tp = cs.map(x => (x.h + x.l + x.c) / 3);
    if (p > 0) for (let i = p - 1; i < n; i++) {
      const s = topla(tp, i - p + 1, i + 1) / p; let t = 0;
      for (let j = i - p + 1; j <= i; j++) t += Math.abs(tp[j] - s);
      const md = t / p; o[i] = md > 0 ? (tp[i] - s) / (0.015 * md) : 0;
    }
    return o;
  }
  function obv(cs, p) {
    if (!cs.length) return { o: [], e: [] };
    let a = 0; const v = [0];
    for (let i = 1; i < cs.length; i++) { if (cs[i].c > cs[i - 1].c) a += cs[i].v; else if (cs[i].c < cs[i - 1].c) a -= cs[i].v; v.push(a); }
    return { o: v, e: ema(v, p) };
  }
  function supertrend(cs, p, k) {
    const n = cs.length, v = bos(n), y = bos(n), a = atrD(cs, p);
    if (a.length < 2) return { v, y };
    const b = n - a.length; let U = 0, L = 0, tr = 1;
    for (let i = 0; i < a.length; i++) {
      const c = b + i, orta = (cs[c].h + cs[c].l) / 2, ru = orta + k * a[i], rl = orta - k * a[i];
      if (i === 0) { U = ru; L = rl; }
      else {
        const pc = cs[c - 1].c, pu = U, pl = L;
        U = ru < pu || pc > pu ? ru : pu; L = rl > pl || pc < pl ? rl : pl;
        if (tr === -1 && cs[c].c > pu) tr = 1; else if (tr === 1 && cs[c].c < pl) tr = -1;
      }
      v[c] = tr === 1 ? L : U; y[c] = tr === 1;
    }
    return { v, y };
  }
  function tepeDip(cs, a, b) { let h = -Infinity, l = Infinity; for (let i = a; i < b; i++) { if (cs[i].h > h) h = cs[i].h; if (cs[i].l < l) l = cs[i].l; } return [h, l]; }
  function ichimoku(cs, tP, kP, bP) {
    const orta = p => cs.map((_, i) => { if (i < p - 1) return null; const [h, l] = tepeDip(cs, i - p + 1, i + 1); return (h + l) / 2; });
    const t = orta(tP), k = orta(kP);
    return { t, k, a: t.map((x, i) => x !== null && k[i] !== null ? (x + k[i]) / 2 : null), b: orta(bP) };
  }
  /** Önceki p mumun tepe/dibi (mevcut mum hariç) */
  function donchian(cs, p) {
    const n = cs.length, h = bos(n), l = bos(n);
    if (p > 0) for (let i = p; i < n; i++) [h[i], l[i]] = tepeDip(cs, i - p, i);
    return { h, l };
  }
  function hacimOrani(cs, i, p) {
    if (p <= 0 || i < p) return 0;
    let s = 0; for (let j = i - p; j < i; j++) s += cs[j].v;
    const o = s / p; return o > 0 ? cs[i].v / o : 0;
  }

  // ── Açık pozisyon (OI) örnekleri → mumlar.  oi: [{t, u: USDT, k: coin}]
  function oiKovalari(cs, oi) {
    const k = new Map(); if (!cs.length) return k;
    let b = 0;
    for (const x of oi.slice().sort((a, z) => a.t - z.t)) {
      if (x.t < cs[0].t) continue;
      while (b + 1 < cs.length && cs[b + 1].t <= x.t) b++;
      if (!k.has(b)) k.set(b, []); k.get(b).push(x);
    }
    return k;
  }
  function oiKapanis(cs, oi) {
    const k = oiKovalari(cs, oi), o = new Map();
    for (const [i, l] of k) o.set(i, k.has(i + 1) ? k.get(i + 1)[0] : l[l.length - 1]);
    return o;
  }
  function oiMumlari(cs, oi) {
    const k = oiKovalari(cs, oi), o = new Map();
    for (const [i, l] of k) {
      const c = (k.has(i + 1) ? k.get(i + 1)[0] : l[l.length - 1]).u, v = l.map(x => x.u).concat(c);
      o.set(i, { o: l[0].u, h: Math.max(...v), l: Math.min(...v), c });
    }
    return o;
  }

  // ── Tahmini likidasyon ısı haritası / haritası (gerçekleşmiş likidasyon DEĞİL)
  // OI artışı = o mumda yeni pozisyon; kaldıraç kademelerine dağıtılır, fiyat değen seviye silinir, OI azalınca hepsi küçülür.
  const KADEME1 = [[10, .30], [25, .30], [50, .25], [100, .15]];
  const KADEME2 = [[5, .10], [10, .20], [20, .15], [25, .15], [50, .15], [75, .10], [100, .15]];
  const MMR = 0.004;
  function adim(f) {
    const ham = Math.max(f * 0.0025, 1e-9), b = Math.pow(10, Math.floor(Math.log10(ham))), x = ham / b;
    return (x < 1.5 ? 1 : x < 3.5 ? 2 : x < 7.5 ? 5 : 10) * b;
  }
  const ekle = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  function likKatmani(cs, oiHam, acik, p) {
    const oi = oiKapanis(cs, oiHam), isi = acik.has('liqHeat'), harita = acik.has('liqMap'), tz = kayma();
    let idx = [...oi.keys()].sort((a, b) => a - b);
    const son = cs.length ? cs[cs.length - 1].c : 0;
    if (idx.length <= 2 || !(son > 0)) return {};
    const m2 = p.heatModel === 2, kademe = m2 ? KADEME2 : KADEME1, sonT = cs[idx[idx.length - 1]].t;
    const cikti = { opt: { model: m2 ? 2 : 1, win: p.heatWinH, maxWin: Math.trunc((sonT - cs[idx[0]].t) / SA), heat: isi } };
    if (p.heatWinH > 0) { const b = sonT - p.heatWinH * SA; idx = idx.filter(i => cs[i].t >= b); if (idx.length <= 2) return cikti; }
    const step = adim(son), kova = f => Math.floor(f / step);
    let L = new Map(), S = new Map(), anlar = [];
    for (let n = 1; n < idx.length; n++) {
      const i = idx[n], c = cs[i];
      for (const k of L.keys()) if (!((k + .5) * step < c.l)) L.delete(k);
      for (const k of S.keys()) if (!((k + .5) * step > c.h)) S.delete(k);
      const o0 = oi.get(idx[n - 1]).u, d = oi.get(i).u - o0;
      if (!(o0 > 0)) continue;
      if (d > 0) {
        const f = (c.h + c.l + c.c) / 3, pay = c.v > 0 ? Math.min(.75, Math.max(.25, c.b / c.v)) : .5;
        for (const [kal, w] of kademe) { ekle(L, kova(f * (1 - 1 / kal + MMR)), d * pay * w); ekle(S, kova(f * (1 + 1 / kal - MMR)), d * (1 - pay) * w); }
      } else if (d < 0) {
        const f = Math.max(0, 1 + d / o0);
        for (const [k, v] of L) L.set(k, v * f); for (const [k, v] of S) S.set(k, v * f);
      }
      if (isi) { const v = new Map(L); for (const [k, x] of S) ekle(v, k, x); anlar.push([i, v]); }
    }
    if (isi && m2) {                                   // Model 2: fiyat ekseninde Gauss yumuşatma
      const R = 6, cek = []; for (let j = -R; j <= R; j++) cek.push(Math.exp(-(j * j) / 8));
      const t = topla(cek, 0, cek.length);
      anlar = anlar.map(([i, v]) => { const y = new Map(); for (const [b, x] of v) cek.forEach((w, j) => ekle(y, b + j - R, x * w / t)); return [i, y]; });
    }
    const hepsi = []; for (const a of anlar) for (const v of a[1].values()) hepsi.push(v);
    if (isi && hepsi.length) {
      const duzey = m2 ? 16 : 10, sirali = Float64Array.from(hepsi).sort();
      const ref = Math.max(sirali[Math.trunc((sirali.length - 1) * .995)], 1e-9), taban = m2 ? .01 : .08;
      const acikS = new Map(), kosu = new Map();
      const kapat = b => { const o = acikS.get(b); if (o) { if (!kosu.has(b)) kosu.set(b, []); kosu.get(b).push([o.a, o.b, o.l]); acikS.delete(b); } };
      anlar.forEach(([i, v], k) => {
        const t = cs[i].t / 1000 + tz, gor = new Set();
        for (const [b, x] of v) {
          const q = x / ref; if (!(q >= taban)) continue;
          const l = Math.min(duzey, Math.max(1, Math.ceil(Math.min(q, 1) * duzey))), o = acikS.get(b);
          gor.add(b);
          if (o && o.l === l && o.k === k - 1) { o.b = t; o.k = k; } else { kapat(b); acikS.set(b, { a: t, b: t, l, k }); }
        }
        for (const b of [...acikS.keys()]) if (!gor.has(b)) kapat(b);
      });
      for (const b of [...acikS.keys()]) kapat(b);
      cikti.heat = { step, model: m2 ? 2 : 1, levels: duzey, rows: [...kosu.keys()].sort((a, b) => a - b).map(b => ({ p: b * step, r: kosu.get(b) })) };
    }
    if (harita) {
      const lo = kova(son * .85), hi = kova(son * 1.15);
      const k = [...new Set([...L.keys(), ...S.keys()])].filter(x => x >= lo && x <= hi).sort((a, b) => a - b);
      cikti.liqMap = { step, price: son, levels: k.map(x => [x * step, L.get(x) || 0, S.get(x) || 0]) };
    }
    return cikti;
  }

  // ── Grafik paketi (grafik.html → Manaliz.render / live)
  const YES = '#2ECC71', KIR = '#E74C3C', MAVI = '#3498DB', TUR = '#F39C12', SARI = '#F1C40F', BB = '#5DADE2', TEAL = '#1ABC9C', LILA = '#B39DDB';
  const SEV = 'rgba(235,235,235,0.35)', SEV2 = 'rgba(243,156,18,0.55)', GIZLI = 'rgba(0,0,0,0)';
  const yesil = a => `rgba(46,204,113,${a})`, kirmizi = a => `rgba(231,76,60,${a})`;
  const emaRengi = p => p < 10 ? '#F39C12' : p < 30 ? '#2DD4C4' : p < 75 ? '#B07CE8' : p < 150 ? '#5DADE2' : '#EBEBEB';
  /** Yerel saat kayması (sn): grafik kütüphanesi UTC gösterir */
  const kayma = () => -new Date().getTimezoneOffset() * 60;
  const hane = f => f >= 1000 ? 1 : f >= 10 ? 2 : f >= 1 ? 3 : f >= .01 ? 4 : 6;

  /** v: {mumlar, sembol, dilim, acik:Set, ayar, oi, prim:Map(t→{ham,duz}), lik:[{t,long,u}], likBeri, ust, basamak, kuyruk} */
  function paket(v) {
    const cs = v.mumlar, n = cs.length, D = DILIM[v.dilim], p = v.ayar || AYAR, acik = v.acik, tz = kayma(), tam = v.kuyruk == null;
    const bas = tam ? 0 : Math.max(0, n - v.kuyruk), T = cs.map(x => x.t / 1000 + tz), C = cs.map(x => x.c);
    const pr = v.basamak == null ? hane(n ? C[n - 1] : 0) : v.basamak;
    const oi = v.oi || [], prim = v.prim || new Map(), ust = v.ust || [];
    const nok = (s, renk) => { const o = []; for (let i = bas; i < n; i++) if (s[i] !== null && s[i] !== undefined) { const x = { time: T[i], value: s[i] }, r = renk && renk(i); if (r) x.color = r; o.push(x); } return o; };
    const seri = (key, type, color, title, data, ek) => Object.assign({ key, type, color, width: 2, style: 0, step: false, title, precision: 2, data }, ek);
    const cizgi = (key, color, width, title, s, ek, renk) => seri(key, 'line', color, title, nok(s, renk), Object.assign({ width }, ek));
    const F = { precision: pr }, HC = { format: 'volume' }, sev = (value, color, title) => ({ value, color, title: title || '' });
    const y = {
      symbol: v.sembol, interval: v.dilim, intervalSec: D.ms / 1000, tz, precision: pr, markers: [], overlays: [], panes: [],
      candles: cs.slice(bas).map((x, j) => ({ time: T[bas + j], open: x.o, high: x.h, low: x.l, close: x.c }))
    };
    if (tam) y.drawings = [];
    if (!n) return y;
    const ust_ = (id, title, series) => y.overlays.push({ id, title, series, label: '', levels: [], height: 130 });
    const panel = (id, label, series, levels, height) => y.panes.push({ id, title: label, label, series, levels: levels || [], height: height || 130 });
    const isaret = (i, alt, color, shape, text) => y.markers.push({ time: T[i], position: alt ? 'belowBar' : 'aboveBar', color, shape, text });

    if (acik.has('volume')) y.volume = cs.slice(bas).map((x, j) => ({ time: T[bas + j], value: x.v, color: x.c >= x.o ? yesil(.35) : kirmizi(.35) }));

    if (acik.has('maThree')) {
      const f = ma(p.mtType, C, p.mtFast), s = ma(p.mtType, C, p.mtSlow), g = ma(p.mtSafetyType, C, p.mtSafety);
      const bu = (a, b) => a != null && b != null && a > b, ku = (a, b) => a != null && b != null && a < b;
      const A = '#00E676', K = '#FF5252', h = bos(n);
      if (ust.length) {                                // üst zaman dilimi: mumu kapanınca güncellenir (geleceğe bakmaz)
        const hm = ma(p.mtHtfType, ust.map(x => x.c), p.mtHtf); let k = -1;
        for (let i = 0; i < n; i++) {
          const t = cs[i].t;
          while (k + 1 < ust.length && ust[k + 1].t <= t) k++;
          if (k < 0) continue;
          const bit = k + 1 < ust.length ? ust[k + 1].t : Infinity;
          h[i] = t + D.ms >= bit || i === n - 1 ? hm[k] : k > 0 ? hm[k - 1] : null;
        }
      }
      const l = [];
      if (p.mtZones === 1) l.push(seri('mtZone', 'band', GIZLI, '', nok(new Array(n).fill(1), i => {
        const a = f[i], b = s[i], c = g[i];
        if (a !== null && b !== null && c !== null) { if (a >= b && b >= c) return 'rgba(76,175,80,0.25)'; if (a <= b && b <= c) return 'rgba(255,82,82,0.25)'; }
        return 'rgba(255,235,59,0.25)';
      }), { noLegend: true }));
      l.push(cizgi('mtFast', A, 1, 'Fast', f, F, i => i > 0 && bu(f[i], s[i - 1]) ? A : K),
        cizgi('mtSlow', A, 2, 'Slow', s, F, i => i > 0 && bu(s[i], g[i - 1]) ? A : K),
        cizgi('mtSafe', '#2196F3', 3, 'Safety', g, F, i => i > 0 && ku(g[i], s[i - 1]) ? '#2196F3' : '#FF9800'),
        cizgi('mtHtf', '#E040FB', 4, 'HTF ' + D.ust, h, F));
      ust_('mt3', 'Three-Cross', l);
      if (tam && p.mtFlags === 1) for (let i = 1; i < n; i++) {
        if (f[i] === null || g[i] === null || f[i - 1] === null || g[i - 1] === null) continue;
        if (f[i] > g[i] && f[i - 1] <= g[i - 1]) isaret(i, true, A, 'arrowUp', 'B');
        else if (f[i] < g[i] && f[i - 1] >= g[i - 1]) isaret(i, false, '#FF9800', 'arrowDown', 'S');
      }
    }
    if (acik.has('emaRibbon')) {
      const R = ['#f5eb5d', '#f5b771', '#f5b056', '#f57b4e', '#f56d58', '#f57d51', '#f55151', '#aa2707'], lg = p.ribbonLog === 1;
      const src = C.slice(1).map(x => lg ? Math.log(x) : x);      // ilk mum hesaba girmez
      ust_('ribbon', 'EMA Ribbon', p.ribbon.map((u, j) => cizgi('rib' + j, R[j], 2, j === 0 || j === 7 ? (lg ? 'LR' : 'R') + u : '',
        hizala(emaD(src, u).map(x => lg ? Math.exp(x) : x), u, n), F)));
    }
    if (acik.has('ema') && p.ema.length) ust_('ema', 'EMA', p.ema.slice().sort((a, b) => a - b).map(u => cizgi('ema' + u, emaRengi(u), u >= 50 ? 2 : 1, 'EMA' + u, ema(C, u), F)));
    if (acik.has('bollinger')) {
      const b = bollinger(C, p.bbPeriod, p.bbMult);
      ust_('bb', 'BB', [cizgi('bbU', BB, 1, 'BB↑', b.u, F), cizgi('bbM', BB, 1, '', b.m, { precision: pr, style: 2 }), cizgi('bbL', BB, 1, 'BB↓', b.l, F)]);
    }
    if (acik.has('supertrend')) {                      // iki seri de her mumda değer taşır, pasif yön saydam
      const s = supertrend(cs, p.stPeriod, p.stMult);
      ust_('st', 'Supertrend', [cizgi('stUp', YES, 2, 'ST', s.v, F, i => s.y[i] === true ? null : GIZLI), cizgi('stDn', KIR, 2, 'ST', s.v, F, i => s.y[i] === false ? null : GIZLI)]);
    }
    if (acik.has('ichimoku')) {
      const c = ichimoku(cs, p.tenkan, p.kijun, p.senkouB), k = Math.max(p.kijun - 1, 0), adimS = D.ms / 1000;
      const ileri = s => { const o = []; for (let i = bas; i < n; i++) if (s[i] !== null) { const j = i + k; o.push({ time: j < n ? T[j] : T[n - 1] + (j - n + 1) * adimS, value: s[i] }); } return o; };
      ust_('ichi', 'Ichimoku', [cizgi('tenkan', MAVI, 1, 'Tenkan', c.t, F), cizgi('kijun', '#E67E22', 1, 'Kijun', c.k, F),
        seri('spanA', 'line', yesil(.75), '', ileri(c.a), { width: 1, precision: pr }), seri('spanB', 'line', kirmizi(.75), '', ileri(c.b), { width: 1, precision: pr })]);
    }
    if (acik.has('breakout')) {
      const u = p.donchianLen, d = donchian(cs, u), E = { precision: pr, style: 2, step: true };
      ust_('bo', 'Donchian', [cizgi('boH', SARI, 1, u + '↑', d.h, E), cizgi('boL', SARI, 1, u + '↓', d.l, E)]);
      if (tam) for (let i = u; i < n; i++) {
        const yeter = p.breakoutVol <= 0 || hacimOrani(cs, i, u) >= p.breakoutVol;
        if (C[i] > d.h[i] && yeter) isaret(i, true, YES, 'arrowUp', ''); else if (C[i] < d.l[i] && yeter) isaret(i, false, KIR, 'arrowDown', '');
      }
    }

    // ── Alt paneller
    if (acik.has('rsi')) panel('rsi', 'RSI ' + p.rsiPeriod, [cizgi('rsi', LILA, 2, 'RSI ' + p.rsiPeriod, rsi(C, p.rsiPeriod))],
      [sev(p.rsiUpper, SEV2, '' + p.rsiUpper), sev(50, SEV), sev(p.rsiLower, SEV2, '' + p.rsiLower)]);
    if (acik.has('rsiCross')) {
      const a = rsi(C, p.rsiX1), b = rsi(C, p.rsiX2), k = new Array(n).fill(0);
      for (let i = 1; i < n; i++) { if (a[i] === null || b[i] === null || a[i - 1] === null || b[i - 1] === null) continue; if (a[i] > b[i] && a[i - 1] <= b[i - 1]) k[i] = 1; else if (a[i] < b[i] && a[i - 1] >= b[i - 1]) k[i] = -1; }
      panel('rsix', `RSI Two-Cross ${p.rsiX1} ${p.rsiX2}`, [
        seri('rsixBg', 'histogram', GIZLI, '', nok(k.map(x => x ? 100 : null), i => k[i] > 0 ? 'rgba(76,175,80,0.8)' : 'rgba(255,82,82,0.8)'), { noLegend: true }),
        cizgi('rsix1', '#9C27B0', 1, 'RSI-1', a), cizgi('rsix2', '#FF9800', 3, 'RSI-2', b)], [sev(70, '#4CAF50', '70'), sev(50, '#787B86'), sev(30, '#FF5252', '30')]);
      for (let i = bas; i < n; i++) if (k[i]) { const m = y.candles[i - bas]; m.color = m.wickColor = m.borderColor = k[i] > 0 ? 'rgba(33,150,243,0.8)' : 'rgba(255,152,0,0.8)'; }
    }
    if (acik.has('stochRSI')) {
      const s = stochRSI(C, p.stochRsiLen, p.stochLen, p.stochK, p.stochD);
      panel('stoch', `Stoch RSI ${p.stochK} ${p.stochD} ${p.stochRsiLen} ${p.stochLen}`, [cizgi('stK', MAVI, 2, 'K', s.k), cizgi('stD', TUR, 1, 'D', s.d)],
        [sev(p.stochUpper, SEV2, '' + p.stochUpper), sev(p.stochLower, SEV2, '' + p.stochLower)]);
    }
    if (acik.has('macd')) {
      const m = macd(C, p.macdFast, p.macdSlow, p.macdSignal);
      panel('macd', `MACD ${p.macdFast} ${p.macdSlow} ${p.macdSignal}`, [
        seri('macdH', 'histogram', YES, '', nok(m.h, i => { const h = m.h[i], e = i > 0 && m.h[i - 1] !== null ? m.h[i - 1] : h; return h >= 0 ? (h >= e ? yesil('0.85') : yesil('0.40')) : h <= e ? kirmizi('0.85') : kirmizi('0.40'); }), F),
        cizgi('macdL', MAVI, 2, 'MACD', m.m, F), cizgi('macdS', TUR, 1, 'Sinyal', m.s, F)], [sev(0, SEV)]);
    }
    if (acik.has('cci')) panel('cci', 'CCI ' + p.cciPeriod, [cizgi('cci', TEAL, 2, 'CCI ' + p.cciPeriod, cci(cs, p.cciPeriod), { precision: 0 })],
      [sev(p.cciLevel, SEV2, '' + p.cciLevel), sev(0, SEV), sev(-p.cciLevel, SEV2, '' + -p.cciLevel)]);
    if (acik.has('adx')) {
      const a = adx(cs, p.adxPeriod);
      panel('adx', 'ADX / DMI ' + p.adxPeriod, [cizgi('adx', SARI, 2, 'ADX', a.adx), cizgi('pdi', YES, 1, '+DI', a.arti), cizgi('mdi', KIR, 1, '−DI', a.eksi)], [sev(p.adxLevel, SEV2, '' + p.adxLevel)]);
    }
    if (acik.has('obv')) { const o = obv(cs, p.obvEma); panel('obv', 'OBV · EMA ' + p.obvEma, [cizgi('obv', BB, 2, 'OBV', o.o, HC), cizgi('obvEma', TUR, 1, 'EMA' + p.obvEma, o.e, HC)]); }
    if (acik.has('oi')) {
      const m = oiMumlari(cs, oi), l = [];
      for (let i = bas; i < n; i++) { const x = m.get(i); if (x) l.push({ time: T[i], open: x.o, high: x.h, low: x.l, close: x.c }); }
      panel('oi', 'OI Mum (USDT)', [seri('oi', 'candle', TEAL, 'OI', [], { format: 'volume', ohlc: l })], [], 150);
    }
    if (acik.has('oiBars')) {
      const m = oiKapanis(cs, oi), a = [], b = []; let lo = Infinity, hi = -Infinity;
      for (const x of m.values()) { lo = Math.min(lo, x.k); hi = Math.max(hi, x.k); }
      for (let i = bas; i < n; i++) { const x = m.get(i); if (x) { a.push({ time: T[i], value: x.k }); b.push({ time: T[i], value: x.u }); } }
      panel('oib', 'OI (Binance)', [seri('oibC', 'histogram', yesil(.85), 'O.i.', a, { format: 'volume', base: m.size ? Math.max(0, lo - (hi - lo) * .15) : 0 }),
        seri('oibV', 'line', '#F0B90B', 'O.I. NV', b, { format: 'volume', scale: 'oinv' })], [], 150);
    }
    if (acik.has('liq')) {
      const L = new Array(n).fill(0), S = new Array(n).fill(0), beri = v.likBeri || 0, lik = v.lik || [];
      for (let q = lik.length - 1; q >= 0; q--) {
        const e = lik[q]; if (e.t < cs[bas].t) break;
        let lo = 0, hi = n - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (cs[m].t <= e.t) { k = m; lo = m + 1; } else hi = m - 1; }
        if (k < 0 || e.t >= cs[k].t + D.ms) continue;
        if (e.long) L[k] += e.u; else S[k] += e.u;
      }
      const var_ = i => cs[i].t + D.ms > beri;
      const ne = v.likBeri ? new Date(v.likBeri).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' }) : '';
      panel('liq', 'Likidasyon · yalnız sayfa açıkken' + (ne ? ' · ilk ' + ne : ''), [seri('liqS', 'histogram', yesil(.85), 'Short', nok(S.map((x, i) => var_(i) ? x : null)), HC),
        seri('liqL', 'histogram', kirmizi(.85), 'Long', nok(L.map((x, i) => var_(i) ? -x : null)), HC)], [sev(0, SEV)]);
      const esik = p.liqMarkK * 1000, k = x => x >= 1e6 ? (x / 1e6).toFixed(1) + 'M' : Math.trunc(x / 1000) + 'K';
      if (tam && esik > 0) for (let i = 0; i < n; i++) { if (L[i] >= esik) isaret(i, true, KIR, 'circle', 'L ' + k(L[i])); if (S[i] >= esik) isaret(i, false, YES, 'circle', 'S ' + k(S[i])); }
    }
    if (acik.has('cbPremium')) {
      const al = ad => cs.map(x => { const q = prim.get(x.t); return q ? q[ad] : null; }), h = al('ham'), d = al('duz'), k = p.cbpSma, s = bos(n);
      if (k > 1) for (let i = k - 1; i < n; i++) { let t = 0, ok = true; for (let j = i - k + 1; j <= i; j++) { if (h[j] === null) { ok = false; break; } t += h[j]; } if (ok) s[i] = t / k; }
      const U = { precision: 3 }, l = [seri('cbpAdj', 'histogram', yesil(.75), 'Düzeltilmiş', nok(d, i => d[i] >= 0 ? yesil(.75) : kirmizi(.75)), U), cizgi('cbpRaw', LILA, 2, 'Ham', h, U)];
      if (k > 1) l.push(cizgi('cbpSma', TUR, 1, 'SMA' + k, s, { precision: 3, style: 2 }));
      panel('cbp', 'Coinbase Premium % · BTC' + (prim.size ? '' : ' — veri yükleniyor / yok'), l, [sev(0, SEV)]);
    }
    if (tam && (acik.has('liqHeat') || acik.has('liqMap'))) y.liq = likKatmani(cs, oi, acik, p);
    y.markers.sort((a, b) => a.time - b.time);
    return y;
  }

  const Hesap = { DILIM, AYAR, paket, likKatmani };
  if (typeof module !== 'undefined' && module.exports) module.exports = Hesap; else kok.Hesap = Hesap;
})(typeof window !== 'undefined' ? window : globalThis);

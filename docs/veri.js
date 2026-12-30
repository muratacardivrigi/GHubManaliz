'use strict';
// GHubManaliz — piyasa verisi (Binance USD-M Futures + Coinbase; anahtarsız, yalnız okuma).
// Ekran `Veri.iste(ad, sorgu)` ile sorar; bütün cevaplar bu cihazda hazırlanır, arada sunucu yoktur.
(function (kok) {
  const H = typeof module !== 'undefined' && module.exports ? require('./hesap.js') : kok.Hesap;
  const FAPI = 'https://fapi.binance.com', AKIS = 'wss://fstream.binance.com/market/';     // eski /ws yolu bağlanır ama mesaj göndermez
  const LISTE = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'INJUSDT'];
  const BASAMAK = { BTCUSDT: 1, ETHUSDT: 2, SOLUSDT: 2, BNBUSDT: 2, XRPUSDT: 4, DOGEUSDT: 5, INJUSDT: 3 };
  const GUN = 86400000;

  class VeriHatasi extends Error {}
  async function al(url) {
    let r;
    try { r = await fetch(url, { signal: AbortSignal.timeout ? AbortSignal.timeout(15000) : undefined }); }
    catch (_) { throw new VeriHatasi('Binance\'e ulaşılamıyor. İnternet bağlantını kontrol et.'); }
    if (r.status === 451 || r.status === 403) throw new VeriHatasi('Binance bu bağlantıyı engelliyor. VPN açıksa kapatıp dene.');
    if (r.status === 429 || r.status === 418) throw new VeriHatasi('Binance çok sık soruldu diyor, biraz bekle.');
    if (!r.ok) throw new VeriHatasi('Veri kaynağı hata verdi (' + r.status + ')');
    return r.json();
  }
  const f = (yol, q) => al(FAPI + yol + '?' + new URLSearchParams(q));

  // ── Borsa istekleri
  const mumlariAl = async (symbol, interval, limit) => (await f('/fapi/v1/klines', { symbol, interval, limit: limit || 1000 }))
    .map(r => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[5], b: +r[9] || 0 }));
  const oiSatir = r => ({ t: r.timestamp, u: +r.sumOpenInterestValue, k: +r.sumOpenInterest });
  const oiAl = async (symbol, period, limit, endTime) =>
    (await f('/futures/data/openInterestHist', Object.assign({ symbol, period, limit }, endTime ? { endTime } : {}))).map(oiSatir);
  /** Geriye doğru sayfalar; Binance yalnız son 30 günü verir. */
  async function oiGecmisi(symbol, period, ilk) {
    const taban = Date.now() - 30 * GUN; let o = [], son = 0;
    for (let i = 0; i < 6; i++) {
      const l = await oiAl(symbol, period, 500, son);
      if (!l.length) break;
      o = l.concat(o);
      if (l.length < 500 || l[0].t <= ilk || l[0].t <= taban) break;
      son = l[0].t - 1;
    }
    return o;
  }

  // ── Coinbase primi (BTC): ham = Coinbase / Binance spot; düzeltilmiş = USDT'nin dolar değeri hesaba katılmış
  const CB = { '5m': 300, '15m': 900, '1h': 3600, '4h': 3600, '1d': 86400, '1w': 86400 };
  const primSayisi = d => Math.min(500, Math.trunc(2400 / Math.max(1, Math.trunc(H.DILIM[d].ms / 1000 / CB[d]))));
  async function coinbase(urun, g, bas) {
    const o = new Map(); let son = Math.trunc(Date.now() / 1000);
    for (let i = 0; i < 10; i++) {
      const s = Math.max(bas, son - g * 299), iso = x => new Date(x * 1000).toISOString();
      const l = await al(`https://api.exchange.coinbase.com/products/${urun}/candles?` + new URLSearchParams({ granularity: g, start: iso(s), end: iso(son) }));
      l.forEach(r => o.set(r[0], r[4]));
      if (s <= bas) break; son = s;
    }
    return o;
  }
  function primHesapla(spot, c, u, dilim) {
    const g = CB[dilim], sn = H.DILIM[dilim].ms / 1000, o = new Map();
    const ck = [...c.keys()].sort((a, b) => a - b), uk = [...u.keys()].sort((a, b) => a - b);
    const son = (l, t) => { let a = 0, b = l.length - 1, r = null; while (a <= b) { const m = (a + b) >> 1; if (l[m] <= t) { r = l[m]; a = m + 1; } else b = m - 1; } return r; };
    for (const [t, k] of spot) {
      const h = t / 1000 + sn - g, a = son(ck, h), b = son(uk, h);
      if (a === null || b === null || !(h - a < sn + g) || !(k > 0) || !(u.get(b) > 0)) continue;
      const x = c.get(a), d = k * u.get(b);
      o.set(t, { ham: (x - k) / k * 100, duz: (x - d) / d * 100 });
    }
    return o;
  }
  async function primAl(dilim, sayi) {
    const g = CB[dilim], sn = H.DILIM[dilim].ms / 1000, bas = (Math.trunc(Date.now() / 1000 / sn) - sayi - 1) * sn - g;
    const [s, c, u] = await Promise.all([
      al('https://api.binance.com/api/v3/klines?' + new URLSearchParams({ symbol: 'BTCUSDT', interval: dilim, limit: sayi })),
      coinbase('BTC-USD', g, bas), coinbase('USDT-USD', g, bas)]);
    return primHesapla(new Map(s.map(r => [r[0], +r[4]])), c, u, dilim);
  }

  // ── Canlı akış: koparsa 1→2→4…30 sn bekleyip yeniden bağlanır
  class Akis {
    constructor(yol, gelen, koptu) { this.yol = yol; this.gelen = gelen; this.koptu = koptu; this.bek = 1; this.ilk = true; this.son = Date.now(); this.bagla(); }
    bagla() {
      if (this.bitti) return;
      let w; try { w = this.w = new WebSocket(AKIS + this.yol); } catch (_) { this.sonra(); return; }
      w.onopen = () => { if (!this.ilk && this.koptu) this.koptu(); this.ilk = false; };
      w.onmessage = e => { if (w !== this.w) return; this.bek = 1; this.son = Date.now(); let j; try { j = JSON.parse(e.data); } catch (_) { return; } this.gelen(j); };
      w.onclose = () => { if (w === this.w) this.sonra(); };
    }
    sonra() { if (this.bitti) return; clearTimeout(this.z); this.z = setTimeout(() => this.bagla(), this.bek * 1000); this.bek = Math.min(this.bek * 2, 30); }
    /** Ekran uyanınca: eski bağlantı sessizce ölmüş olabilir, beklemeden yenisi açılır. */
    tazele() { if (this.bitti) return; clearTimeout(this.z); this.bek = 1; const e = this.w; this.w = null; if (e) try { e.close(); } catch (_) {} this.bagla(); }
    kapat() { this.bitti = true; clearTimeout(this.z); const e = this.w; this.w = null; if (e) try { e.close(); } catch (_) {} }
  }

  // ── Cihazda saklananlar
  const oku = (k, y) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? y : v; } catch (_) { return y; } };
  const yaz = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };
  const SEMBOL = /^[A-Z0-9_\u4e00-\u9fff]{1,30}USDT$/;
  let liste = null, fav = null, borsa = null;
  function yukle() {
    if (liste) return;
    const l = oku('liste', null);
    liste = Array.isArray(l) ? l.filter(s => typeof s === 'string' && SEMBOL.test(s)) : LISTE.slice();
    const v = oku('favori', []); fav = new Set(Array.isArray(v) ? v : []);
    const b = oku('borsa', null); borsa = b && b.b && typeof b.b === 'object' ? b : { z: 0, b: BASAMAK };
  }
  let borsaIsi = null;
  /** İşlemdeki bütün USDT vadeli pariteler → fiyat basamağı. Günde bir tazelenir. */
  function borsaTaze() {
    yukle();
    if (Date.now() - borsa.z < GUN) return Promise.resolve();
    if (!borsaIsi) borsaIsi = al(FAPI + '/fapi/v1/exchangeInfo').then(j => {
      const b = {};
      for (const s of j.symbols) {
        if (s.status !== 'TRADING' || s.contractType !== 'PERPETUAL' || s.quoteAsset !== 'USDT') continue;
        const p = s.filters.find(x => x.filterType === 'PRICE_FILTER'); if (!p) continue;
        b[s.symbol] = ((p.tickSize.split('.')[1] || '').replace(/0+$/, '')).length;
      }
      if (Object.keys(b).length) { borsa = { z: Date.now(), b }; yaz('borsa', borsa); }
    }).finally(() => { borsaIsi = null; });
    return borsaIsi;
  }

  // ── Parite listesi fiyatları: yalnız liste ekrandayken akar
  const kota = new Map(); let listeAkis = null, listeYol = '', listeSoru = 0;
  function listeAc() {
    listeSoru = Date.now();
    const y = 'stream?streams=' + liste.map(s => encodeURIComponent(s.toLowerCase()) + '@miniTicker').join('/');
    if (!liste.length) { listeKapat(); return; }
    if (listeAkis && y === listeYol) return;
    listeKapat(); listeYol = y;
    listeAkis = new Akis(y, j => { const d = j.data; if (d && d.s) kota.set(d.s, { f: +d.c, a: +d.o }); });
  }
  function listeKapat() { if (listeAkis) listeAkis.kapat(); listeAkis = null; listeYol = ''; }
  const degisim = (x, a) => a > 0 && x > 0 ? (x - a) / a * 100 : 0;
  const listeVer = () => liste.map(s => { const q = kota.get(s) || { f: 0, a: 0 }; return { s, f: q.f, d: degisim(q.f, q.a), b: s in borsa.b ? borsa.b[s] : 4, y: fav.has(s) }; });

  // ── Likidasyonlar: Binance geçmiş vermez, yalnız gösterge açıkken bu cihazda birikir (30 gün, parite başına en çok 3000)
  const LIK_COK = 3000; let likAkis = null, lik = null, likKirli = new Set();
  function likYukle() { if (!lik) lik = oku('lik', {}) || {}; if (typeof lik !== 'object' || Array.isArray(lik)) lik = {}; }
  function likAc(s) {
    likYukle(); if (!lik[s]) { lik[s] = { beri: Date.now(), l: [] }; likKirli.add(s); }
    if (likAkis) return;
    likAkis = new Akis('ws/!forceOrder@arr', j => {
      const o = j.o; if (!o || !lik[o.s]) return;
      const u = +o.z * +o.ap; if (!(u > 0)) return;
      lik[o.s].l.push([o.T, o.S === 'SELL' ? 1 : 0, Math.round(u)]); likKirli.add(o.s);
    });
  }
  function likKapat() { likYaz(); if (likAkis) likAkis.kapat(); likAkis = null; }
  function likYaz() {
    if (!lik || !likKirli.size) return;
    const t = Date.now() - 30 * GUN;
    for (const s of likKirli) { const x = lik[s]; x.l = x.l.filter(e => e[0] >= t).slice(-LIK_COK); x.beri = Math.max(x.beri, t); }
    likKirli.clear(); yaz('lik', lik);
  }

  // ── Bir parite + zaman diliminin canlı verisi
  const EN_COK = 1000, OI_ISTER = ['oi', 'oiBars', 'liqHeat', 'liqMap'];
  class Grafik {
    constructor(s, d) {
      Object.assign(this, { s, d, mum: [], oi: [], prim: new Map(), ust: [], surum: Date.now(), isi: 0, oz: { a: 0, fon: 0, oi: 0, oid: 0 }, sonF: 0, sonSoru: Date.now(), suren: new Set(), deneme: {} });
    }
    hazirla() { return this.mum.length ? Promise.resolve() : this.yukle(); }
    yukle() {
      if (!this.is) this.is = mumlariAl(this.s, this.d).then(l => {
        if (this.bitti || !l.length) return;
        this.mum = l; this.surum++; this.sonF = Date.now();
        if (!this.akis) this.basla();
      }).finally(() => { this.is = null; });
      return this.is;
    }
    yeniden() { this.yukle().catch(() => {}); }
    basla() {
      this.akis = new Akis(`ws/${encodeURIComponent(this.s.toLowerCase())}@kline_${this.d}`, j => { if (j.k) this.isle(j.k); }, () => this.yeniden());
      this.dakikalik(); let n = 0;
      this.z = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (Date.now() - this.sonF > 45000) { this.yeniden(); this.akis.tazele(); }      // sessiz kopukluk
        if (++n % 4 === 0) this.dakikalik();
      }, 15000);
    }
    kapat() { this.bitti = true; clearInterval(this.z); if (this.akis) this.akis.kapat(); }
    uyan() { if (this.akis && Date.now() - this.sonF > 5000) { this.akis.tazele(); this.yeniden(); this.dakikalik(); } }
    isle(k) {
      const c = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v, b: +k.V || 0 }, m = this.mum, e = m[m.length - 1];
      if (!e || c.t < e.t) return;
      if (c.t === e.t) m[m.length - 1] = c;
      else {
        if (this.d !== '1w' && c.t - e.t > H.DILIM[this.d].ms) { this.yeniden(); return; }
        m.push(c); if (m.length > EN_COK + 200) { m.splice(0, m.length - EN_COK); this.surum++; }
      }
      this.sonF = Date.now();
    }
    /** Eksik ek veriyi arka planda getirir; gelince `surum` artar, ekran grafiği tazeler. */
    iste(g) {
      const D = H.DILIM[this.d];
      if (!this.oi.length && OI_ISTER.some(x => g.has(x))) this.getir('oi', async () => { const l = await oiGecmisi(this.s, D.oi, this.mum[0].t); if (l.length) { this.oi = l; this.surum++; } });
      if (!this.prim.size && g.has('cbPremium')) this.getir('prim', async () => { const p = await primAl(this.d, primSayisi(this.d)); if (p.size) { this.prim = p; this.surum++; } });
      if (!this.ust.length && g.has('maThree')) this.getir('ust', async () => { const l = await mumlariAl(this.s, D.ust, 500); if (l.length) { this.ust = l; this.surum++; } });
    }
    getir(ad, is) {
      if (this.suren.has(ad) || Date.now() - (this.deneme[ad] || 0) < 20000) return;
      this.suren.add(ad); this.deneme[ad] = Date.now();
      is().catch(() => {}).finally(() => this.suren.delete(ad));
    }
    async dakikalik() {
      const D = H.DILIM[this.d], sus = p => p.catch(() => null), q = { symbol: this.s };
      const [a, b, o] = await Promise.all([sus(f('/fapi/v1/ticker/24hr', q)), sus(f('/fapi/v1/premiumIndex', q)), sus(oiAl(this.s, '5m', 13))]);
      if (a) this.oz.a = +a.openPrice; if (b) this.oz.fon = +b.lastFundingRate || 0;
      if (o && o.length) { const s = o[o.length - 1].u; this.oz.oi = s; this.oz.oid = o.length >= 13 && o[0].u > 0 ? (s - o[0].u) / o[0].u * 100 : 0; }
      if (this.oi.length) {
        const l = await sus(oiAl(this.s, D.oi, 3));
        if (l) { for (const x of l) { const i = this.oi.findIndex(y => y.t === x.t); if (i >= 0) this.oi[i] = x; else if (x.t > this.oi[this.oi.length - 1].t) this.oi.push(x); } this.isi++; }
      }
      if (this.prim.size) { const p = await sus(primAl(this.d, 3)); if (p) for (const [k, v] of p) this.prim.set(k, v); }
      if (this.ust.length) { const l = await sus(mumlariAl(this.s, D.ust, 500)); if (l && l.length) this.ust = l; }
    }
  }
  const grafikler = new Map();
  function grafikBul(s, d) {
    const k = s + '-' + d; let g = grafikler.get(k);
    if (!g) {
      if (grafikler.size >= 3) { const [ek, e] = [...grafikler].sort((a, b) => a[1].sonSoru - b[1].sonSoru)[0]; e.kapat(); grafikler.delete(ek); }
      g = new Grafik(s, d); grafikler.set(k, g);
    }
    g.sonSoru = Date.now(); return g;
  }
  async function grafik(ad, q) {
    const g = grafikBul(q.s, q.t), acik = new Set((q.g || '').split(','));
    if (acik.has('liq')) likAc(q.s); else likKapat();
    await g.hazirla();
    if (!g.mum.length) throw new VeriHatasi('Bu paritenin verisi alınamadı');
    g.iste(acik);
    const ayar = Object.assign({}, H.AYAR, { heatModel: +q.m === 2 ? 2 : 1, heatWinH: +q.w || 0, ema: q.e ? q.e.split(',').map(Number) : [] });
    const son = g.mum[g.mum.length - 1].c;
    const c = { surum: g.surum, isi: g.isi, fiyat: son, degisim: degisim(son, g.oz.a), fonlama: g.oz.fon, oi: g.oz.oi, oiDegisim: g.oz.oid, bayat: Date.now() - g.sonF > 20000 };
    if (ad === 'isi') { c.katman = H.likKatmani(g.mum, g.oi, acik, ayar); return c; }
    const L = lik && lik[q.s];
    c.yuk = H.paket({ mumlar: g.mum, sembol: q.s, dilim: q.t, acik, ayar, oi: g.oi, prim: g.prim, ust: g.ust, basamak: borsa.b[q.s],
      lik: L && acik.has('liq') ? L.l.map(e => ({ t: e[0], long: !!e[1], u: e[2] })) : [], likBeri: L && L.beri, kuyruk: ad === 'canli' ? 3 : null });
    return c;
  }

  // ── Ekranın gördüğü yüz
  const GRUP = [
    ['Trend', [['ema', 'EMA', ''], ['emaRibbon', 'EMA Ribbon (Krypt)', '20 … 55'], ['maThree', 'EMA Three-Cross', '5 · 10 · 55 · HTF 9'], ['supertrend', 'Supertrend', '10 · 3'], ['ichimoku', 'Ichimoku', '9 · 26 · 52'], ['bollinger', 'Bollinger', '20 · 2'], ['breakout', 'Donchian / Kırılım', '20 bar · hacim ≥1']]],
    ['Osilatör', [['rsi', 'RSI', '14 · 70/30'], ['rsiCross', 'RSI Two-Cross', '14 × 50 kesişim'], ['stochRSI', 'StochRSI', '14 · 14 · 3 · 3'], ['macd', 'MACD', '12 · 26 · 9'], ['cci', 'CCI', '20 · ±100'], ['adx', 'ADX / DMI', '14 · eşik 25']]],
    ['Hacim ve pozisyon', [['volume', 'Hacim', 'mum hacmi'], ['obv', 'OBV', 'EMA 14'], ['oi', 'OI Mum (USDT)', 'USDT değeri, mum · son 30 gün'], ['oiBars', 'OI (Binance tarzı)', 'coin sütun + USDT çizgi · son 30 gün'], ['liq', 'Likidasyon', 'yalnız sayfa açıkken birikir'], ['liqHeat', 'Lik. Isı Haritası', 'tahmini · Binance OI · son 30 gün'], ['liqMap', 'Lik. Haritası', 'tahmini · açık seviyeler · ±%15'], ['cbPremium', 'CB Premium (BTC)', 'ham + USDT düzeltmeli · SMA 14']]]
  ];
  function ara(q, hepsi) {
    q = q.toLocaleUpperCase('en-US').replace(/[\s/]/g, ''); if (!q) return [];
    const b = hepsi.filter(s => s.startsWith(q));
    return b.concat(hepsi.filter(s => !s.startsWith(q) && s.slice(0, -4).includes(q))).slice(0, 40);
  }
  async function iste(ad, q) {
    yukle();
    switch (ad) {
      case 'durum': borsaTaze().catch(() => {}); return { liste: listeVer(), sembol: 'BTCUSDT', dilim: '4h', acik: ['ema', 'volume', 'rsi', 'macd'], model: 1, pencere: 0, dilimler: Object.keys(H.DILIM), gruplar: GRUP.map(([a, u]) => ({ ad: a, uyeler: u.map(([k, t, alt]) => ({ k, ad: t, alt })) })) };
      case 'liste': listeAc(); return { liste: listeVer() };
      case 'ara': await borsaTaze().catch(e => { if (!borsa.z) throw e; }); return { bulunan: ara(q.q || '', Object.keys(borsa.b).sort()) };
      case 'grafik': case 'canli': case 'isi': return grafik(ad, q);
    }
    throw new VeriHatasi('Bilinmeyen istek');
  }
  function favori(s) { yukle(); if (fav.has(s)) fav.delete(s); else { fav.add(s); if (!liste.includes(s)) liste.push(s); } yaz('favori', [...fav]); yaz('liste', liste); return listeVer(); }
  function listede(s) { yukle(); return liste.includes(s); }
  function ekleCikar(s) { yukle(); if (liste.includes(s)) { liste = liste.filter(x => x !== s); fav.delete(s); } else liste.push(s); yaz('liste', liste); yaz('favori', [...fav]); return listeVer(); }

  if (typeof document !== 'undefined') {
    setInterval(() => {
      const t = Date.now();
      for (const [k, g] of grafikler) if (t - g.sonSoru > 90000 && !document.hidden) { g.kapat(); grafikler.delete(k); }
      if (listeAkis && t - listeSoru > 8000) listeKapat();
      likYaz();
    }, 10000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { likYaz(); listeKapat(); return; }
      for (const g of grafikler.values()) g.uyan();
      if (likAkis) likAkis.tazele();
    });
    addEventListener('pagehide', likYaz);
  }
  const Veri = { iste, favori, listede, ekleCikar, _: { mumlariAl, oiGecmisi, primAl, primSayisi, ara } };
  if (typeof module !== 'undefined' && module.exports) module.exports = Veri; else kok.Veri = Veri;
})(typeof window !== 'undefined' ? window : globalThis);

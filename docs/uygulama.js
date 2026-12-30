'use strict';
// GHubManaliz — ekran. Veri `Veri.iste` ile bu cihazda hazırlanır; seçimler yalnız bu cihazda saklanır.
const kok=document.getElementById('kok');
const el=(e,s,m)=>{const d=document.createElement(e);if(s)d.className=s;if(m!=null)d.textContent=m;return d};
const dugme=(s,m,f)=>{const b=el('button',s,m);b.type='button';b.onclick=f;return b};
const SVG={asagi:'<path d="M5 9l7 7 7-7"/>',ayar:'<path d="M4 6h9M19 6h1M4 12h2M12 12h8M4 18h9M19 18h1"/><circle cx="16" cy="6" r="2.4"/><circle cx="9" cy="12" r="2.4"/><circle cx="16" cy="18" r="2.4"/>',yildiz:'<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.500 9.700l5.900-.8z"/>'};
const simge=a=>{const s=el('span');s.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+SVG[a]+'</svg>';return s.firstChild};
// ── Seçimler bu cihazda saklanır
let S=null,D=null;          // S: seçim, D: liste ve gösterge adları
try{S=JSON.parse(localStorage.getItem('secim')||'null')}catch(_){}
const sakla=()=>{try{localStorage.setItem('secim',JSON.stringify(S))}catch(_){}};
const genis=matchMedia('(min-width:900px)');

let U={},pencere=null,hazir=false,tur=0,surum='',isi=0,sonBasari=0,sonFiyat=0,enUzun=720,ciz=false,zaman=0,listeZaman=0,araSira=0,yalniz=false;

const iste=(ad,q)=>Veri.iste(ad,q||{});
const para=(v,b)=>v>0?v.toFixed(b):'—';
const yuzde=(v,n=2)=>(v>=0?'+':'')+v.toFixed(n)+'%';
const buyuk=v=>v>=1e9?(v/1e9).toFixed(2)+'B':v>=1e6?(v/1e6).toFixed(2)+'M':v>0?v.toFixed(0):'—';
const basamak=s=>{const p=D.liste.find(x=>x.s===s);return p?p.b:(U.bas&&U.bas[s])||4};

// ── Kurulum
function durdur(){clearTimeout(zaman);clearTimeout(listeZaman);tur++;hazir=false;pencere=null}
async function basla(){
  durdur();
  try{D=await iste('durum')}
  catch(e){kok.replaceChildren(bekleme(e.message,basla));return}
  const k=new Set(D.gruplar.flatMap(g=>g.uyeler.map(x=>x.k)));
  if(!S||!S.sembol||!Array.isArray(S.g))S={sembol:D.sembol,dilim:D.dilim,g:D.acik,model:D.model,pencere:D.pencere,panel:true};
  if(!Array.isArray(S.ema))S.ema=[20,50,200];
  S.g=S.g.filter(x=>k.has(x));if(!D.dilimler.includes(S.dilim))S.dilim=D.dilim;
  kur();
}
function bekleme(m,f){const d=el('div','bekle');d.append(el('p','',m));if(f)d.append(dugme('','Yeniden dene',f));return d}

function kur(){
  U={bas:{}};
  const d=U.duzen=el('div','duzen'+(S.panel?' sabit':'')),h=el('header'),m=el('main');
  U.ad=el('span');U.cift=dugme('cift','',()=>ac('p'));U.cift.append(U.ad,el('small','','USDT'),simge('asagi'));U.cift.setAttribute('aria-label','Parite seç');
  const f=el('div','fiyat rakam');U.fiyat=el('b','','—');U.deg=el('span');f.append(U.fiyat,U.deg);
  const t=el('div','dilimler');U.dilim=D.dilimler.map(x=>{const b=dugme('',x,()=>{S.dilim=x;secildi()});b.dataset.d=x;t.append(b);return b});
  const g=dugme('gdugme','',()=>ac('g'));g.append(simge('ayar'));U.gsay=el('span');g.append(U.gsay);
  U.bilgi=el('div','bilgi rakam');
  h.append(U.cift,f,t,U.bilgi,g);
  const c=el('iframe');c.src='grafik.html';c.title='Grafik';
  U.bekle=bekleme('Yükleniyor…');m.append(c,U.bekle);U.main=m;
  const p=dugme('perde','',kapat);p.setAttribute('aria-label','Kapat');
  d.append(h,m,p,panel());kok.replaceChildren(d);
  pencere=c.contentWindow;U.cerceve=c;
  basligiYaz();listeDongu();
}
addEventListener('message',e=>{
  if(e.origin!==location.origin||!U.cerceve||e.source!==U.cerceve.contentWindow)return;
  if(e.data.type==='ready'){pencere=U.cerceve.contentWindow;hazir=true;secildi()}
  else if(e.data.type==='error')uyar('Grafik hatası');
});

// ── Panel: pariteler + göstergeler
function ac(b){
  if(genis.matches){S.panel=!S.panel;U.duzen.classList.toggle('sabit',S.panel);sakla();if(S.panel)listeDongu();return}
  U.panel.dataset.bolum=b;sekmeYaz();U.duzen.classList.add('acik');U.icerik.scrollTop=0;listeDongu();
}
function kapat(){U.duzen.classList.remove('acik');if(document.activeElement)document.activeElement.blur()}
const listeAcik=()=>genis.matches?S.panel:U.duzen.classList.contains('acik')&&U.panel.dataset.bolum==='p';
function sekmeYaz(){U.sek.forEach(b=>b.classList.toggle('secili',b.dataset.b===U.panel.dataset.bolum))}
function panel(){
  const p=U.panel=el('div','panel');p.dataset.bolum='p';
  const b=el('div','pbas'),s=el('div','sekme');
  U.sek=[['p','Pariteler'],['g','Göstergeler']].map(([k,a])=>{const x=dugme('',a,()=>{p.dataset.bolum=k;sekmeYaz();U.icerik.scrollTop=0;listeDongu()});x.dataset.b=k;s.append(x);return x});
  b.append(s,dugme('tamam','Tamam',kapat));
  const i=U.icerik=el('div','icerik'),bp=el('section','bp'),bg=el('section','bg');
  const a=el('div','arama');U.ara=el('input');U.ara.type='search';U.ara.placeholder='Parite ara';U.ara.autocapitalize='characters';U.ara.autocomplete='off';U.ara.spellcheck=false;U.ara.setAttribute('aria-label','Parite ara');
  U.ara.oninput=ara;
  const y=dugme('yildiz','',()=>{yalniz=!yalniz;y.classList.toggle('secili',yalniz);y.setAttribute('aria-pressed',yalniz);U.satir=null;listeYaz()});y.append(simge('yildiz'));y.setAttribute('aria-label','Yalnız favoriler');
  a.append(U.ara,y);U.liste=el('div');bp.append(a,U.liste);
  U.gs=el('div');bg.append(U.gs);
  i.append(bp,bg);p.append(b,i);listeYaz();gostergeYaz();sekmeYaz();return p;
}
function satir(s,x){
  const k=el('div','sira'),b=dugme('satir'+(s===S.sembol?' secili':''),'',()=>{S.sembol=s;U.ara.value='';araSira++;U.satir=null;secildi();kapat()});
  b.append(el('span','ad',s.slice(0,-4)));b.firstChild.append(el('small','','USDT'));
  if(x){
    const f=el('span','f rakam'),d=el('span','d rakam');b.append(f,d);k._f=f;k._d=d;
    const y=dugme('yan'+(x.y?' secili':''),'',()=>{D.liste=Veri.favori(s);U.satir=null;listeYaz()});y.append(simge('yildiz'));y.setAttribute('aria-label',(x.y?'Favoriden çıkar: ':'Favori yap: ')+s.slice(0,-4));k.append(b,y);
  }else{
    const v=Veri.listede(s),y=dugme('yan metin'+(v?' var':''),v?'Çıkar':'Ekle',()=>{D.liste=Veri.ekleCikar(s);const n=satir(s,null);k.replaceWith(n)});y.setAttribute('aria-label',(v?'Listeden çıkar: ':'Listeye ekle: ')+s.slice(0,-4));k.append(b,y);
  }
  return k;
}
// Satırlar yalnız liste değişince kurulur; fiyatlar yerinde yazılır (dokunma sırasında satır kaybolmasın)
function listeYaz(){
  if(U.ara.value.trim())return;
  const l=D.liste.filter(x=>!yalniz||x.y),k=l.map(x=>x.s+x.y).join()+S.sembol;
  if(!U.satir||U.satirK!==k){
    U.satirK=k;U.satir=l.map(x=>satir(x.s,x));
    U.liste.replaceChildren(...(U.satir.length?U.satir:[el('div','bos',yalniz?'Favori yok. Paritenin yanındaki yıldıza dokun.':'Liste boş. Yukarıdan parite ara ve ekle.')]));
  }
  l.forEach((x,i)=>{
    const b=U.satir[i],e=b._son||0;
    b._f.textContent=para(x.f,x.b);b._f.className='f rakam '+(e&&x.f>e?'yk':e&&x.f<e?'as':'');b._son=x.f;
    b._d.textContent=x.f>0?yuzde(x.d):'—';b._d.className='d rakam '+(x.d>=0?'yk':'as');
  });
}
async function ara(){
  const n=++araSira,q=U.ara.value.trim();
  if(!q){U.satir=null;listeYaz();return}
  await new Promise(r=>setTimeout(r,180));if(n!==araSira)return;
  try{
    const r=await iste('ara',{q});if(n!==araSira)return;
    U.liste.replaceChildren(...(r.bulunan.length?r.bulunan.map(s=>satir(s,null)):[el('div','bos','Bu adla parite yok.')]));
  }catch(e){if(n===araSira)U.liste.replaceChildren(el('div','bos',e.message))}
}
async function listeDongu(){
  clearTimeout(listeZaman);
  const t=tur0;
  if(!document.hidden&&U.panel&&listeAcik()){
    try{D.liste=(await iste('liste')).liste;listeYaz()}catch(_){}
  }
  if(t===tur0){clearTimeout(listeZaman);listeZaman=setTimeout(listeDongu,1000)}
}
let tur0=0;
const PEN=[[0,'Oto'],[12,'12 saat'],[24,'24 saat'],[48,'48 saat'],[72,'3 gün'],[168,'1 hafta'],[336,'2 hafta'],[720,'1 ay']];
function gostergeYaz(){
  const c=[];
  D.gruplar.forEach(g=>{
    c.push(el('div','grup',{TREND:'Trend','OSİLATÖR':'Osilatör','HACİM & POZİSYON':'Hacim ve pozisyon'}[g.ad]||g.ad));
    g.uyeler.forEach(x=>{
      const v=S.g.includes(x.k),b=dugme('satir gs','',()=>{S.g=v?S.g.filter(y=>y!==x.k):S.g.concat(x.k);gostergeYaz();secildi(true)});
      b.setAttribute('role','switch');b.setAttribute('aria-checked',v);
      const m=el('span','m');m.append(el('b','',x.ad),el('span','',x.alt));b.append(m,el('span','anahtar'));c.push(b);
      if(x.k==='ema')m.lastChild.textContent=S.ema.length?S.ema.join(' · '):'çizgi seçilmedi';
    if(x.k==='ema'&&v){
      const o=el('div','secenek');
      [7,9,20,21,50,100,200].forEach(n=>{const s=S.ema.includes(n),y=dugme(s?'secili':'',String(n),()=>{S.ema=(s?S.ema.filter(z=>z!==n):S.ema.concat(n)).sort((a,b)=>a-b);gostergeYaz();secildi(true)});y.setAttribute('aria-pressed',s);o.append(y)});
      c.push(o);
    }
    if(x.k==='liqHeat'&&v){
        const o=el('div','secenek'),e=(a,s,f,k)=>{const y=dugme(s?'secili':'',a,f);y.disabled=!!k;o.append(y)};
        [1,2].forEach(n=>e('Model '+n,S.model===n,()=>{S.model=n;gostergeYaz();secildi(true)}));
        PEN.forEach(([w,a])=>e(a,S.pencere===w,()=>{S.pencere=w;gostergeYaz();secildi(true)},w>enUzun+1));
        c.push(o);
      }
    });
  });
  U.gs.replaceChildren(...c);
}

// ── Grafik
function basligiYaz(){
  U.ad.textContent=S.sembol.slice(0,-4);document.title=S.sembol.slice(0,-4)+' · GHubManaliz';
  U.dilim.forEach(b=>{const v=b.dataset.d===S.dilim;b.classList.toggle('secili',v);b.setAttribute('aria-pressed',v)});
  U.gsay.textContent=genis.matches?'Liste':'Göstergeler';
}
let onceki='';
function secildi(ayniGrafik){
  sakla();basligiYaz();listeYaz();
  if(!hazir)return;
  const k=S.sembol+S.dilim;if(k!==onceki){onceki=k;ayniGrafik=false;sonFiyat=0;U.fiyat.textContent='—';U.deg.textContent='';U.bilgi.replaceChildren();goster('Yükleniyor…')}
  clearTimeout(zaman);tur++;tam(!!ayniGrafik);
}
const sorgu=()=>({s:S.sembol,t:S.dilim,g:S.g.join(','),m:S.model,w:S.pencere,e:S.ema.join(',')});
function goster(m,f){U.bekle.replaceWith(U.bekle=bekleme(m,f))}
function uyar(m){U.bilgi.classList.add('onemli');U.bilgi.replaceChildren(el('span','uyari',m))}
function sonraki(ms){const t=tur;clearTimeout(zaman);zaman=setTimeout(()=>{if(t===tur)canli()},ms)}
async function tam(koru){
  const t=tur;
  try{
    const c=await iste('grafik',sorgu());if(t!==tur)return;
    pencere.Manaliz.render(c.yuk,koru);U.bekle.classList.add('gizli');
    surum=c.surum;isi=c.isi;yaz(c);
    if(c.yuk.liq&&c.yuk.liq.opt&&c.yuk.liq.opt.maxWin>0&&c.yuk.liq.opt.maxWin!==enUzun){enUzun=c.yuk.liq.opt.maxWin;gostergeYaz()}
    sonraki(1200);
  }catch(e){
    if(t!==tur)return;
    if(U.bekle.classList.contains('gizli')){uyar(e.message);sonraki(4000)}
    else{goster(e.message,()=>secildi());clearTimeout(zaman);zaman=setTimeout(()=>{if(t===tur)tam(koru)},6000)}
  }
}
async function canli(){
  if(document.hidden)return;
  const t=tur;
  if(Date.now()-sonBasari>60000){tam(true);return}      // uzun ara: aradaki mumlar kaçmıştır
  try{
    const c=await iste('canli',sorgu());if(t!==tur)return;
    if(c.surum!==surum){tam(true);return}
    pencere.Manaliz.live(c.yuk);yaz(c);
    if(c.isi!==isi){
      isi=c.isi;
      if(S.g.includes('liqHeat')||S.g.includes('liqMap')){const k=await iste('isi',sorgu());if(t!==tur)return;if(k.katman)pencere.Manaliz.liq(k.katman)}
    }
    sonraki(1200);
  }catch(e){if(t!==tur)return;uyar(e.message);sonraki(4000)}
}
function yaz(c){
  sonBasari=Date.now();const b=c.yuk?c.yuk.precision:basamak(S.sembol);
  U.fiyat.textContent=para(c.fiyat,b);U.fiyat.className=sonFiyat&&c.fiyat>sonFiyat?'yk':sonFiyat&&c.fiyat<sonFiyat?'as':'';sonFiyat=c.fiyat;
  U.deg.textContent=c.degisim?yuzde(c.degisim):'';U.deg.className=c.degisim>=0?'yk':'as';
  const l=[],e=(a,v,s)=>{const x=el('span','',a+' ');x.append(el('b',s,v));l.push(x);return x};
  if(c.bayat){U.bilgi.classList.add('onemli');l.push(el('span','uyari','Fiyat akmıyor, yeniden bağlanılıyor'))}else U.bilgi.classList.remove('onemli');
  if(c.fonlama)e('Fonlama/gün',yuzde(c.fonlama*300,3),c.fonlama>=0?'yk':'as');
  if(c.oi){const x=e('OI',buyuk(c.oi),'');if(c.oiDegisim)x.append(' ',el('b',c.oiDegisim>=0?'yk':'as',yuzde(c.oiDegisim)))}
  U.bilgi.replaceChildren(...l);
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&hazir){sonraki(0);listeDongu()}});
genis.addEventListener('change',()=>{if(U.duzen){U.duzen.classList.remove('acik');basligiYaz()}});
basla();

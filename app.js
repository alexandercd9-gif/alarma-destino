'use strict';
const VERSION = 51, BUILT = '18/12 08:50';
const $ = id => document.getElementById(id);
const LS = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} } };

// ---------- altura real de la pantalla (iPhone instalado: el área visible puede quedar corta) ----------
function fixViewport() {
  // iPhone instalado: iOS deja el área visible más corta que la pantalla y no dibuja en esa franja;
  // en ese caso se pega la barra al borde visible (la franja libre queda para la rayita de inicio)
  const gap = (navigator.standalone && innerHeight > innerWidth && screen.height > innerHeight) ? Math.round(screen.height - innerHeight) : 0;
  document.documentElement.style.setProperty('--dy', gap + 'px');
  document.documentElement.style.setProperty('--tbb', gap > 20 ? '4px' : '20px');
  document.documentElement.classList.toggle('gap', gap > 20);
  return gap;
}
function showVpInfo() {
  const el = document.getElementById('vpinfo'); if (!el) return;
  const std = navigator.standalone || (matchMedia && matchMedia('(display-mode: standalone)').matches);
  const mode = (window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) ? 'App Android' : std ? 'App instalada ✓' : 'Abierta en el navegador (no instalada)';
  el.textContent = `${mode} · ventana ${innerWidth}×${innerHeight} · pantalla ${screen.width}×${screen.height}`;
}
// reacomodar al abrir (igual que la PWA de AVIERIX): suelta el teclado y vuelve al origen
[0, 150, 400, 900].forEach(ms => setTimeout(() => { const a = document.activeElement; if (a && a !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && ms) return; window.scrollTo(0, 0); }, ms));
// si iOS dejó la ventana corta, volver al origen y medir otra vez (al volver a la app, al cambiar de pestaña y tras soltar el mapa)
// iOS a veces abre la app con la ventana 59 px corta; recargar una vez suele darle la altura completa
try { if (navigator.standalone && !window.Capacitor?.isNativePlatform?.() && fixViewport() > 20) { const n = +sessionStorage.getItem('vpretry') || 0; if (n < 2) { sessionStorage.setItem('vpretry', n + 1); setTimeout(() => location.reload(), 250); } } else sessionStorage.removeItem('vpretry'); } catch {}
// diagnóstico de la ventana corta: qué miden las distintas alturas justo tras abrir y unos segundos después
function vpProbe(tag) {
  const p = document.createElement('div'); p.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:100lvh;visibility:hidden;pointer-events:none';
  const q = document.createElement('div'); q.style.cssText = 'position:fixed;left:0;top:0;bottom:0;width:1px;visibility:hidden;pointer-events:none';
  document.body.append(p, q); const lv = p.offsetHeight, fx = q.offsetHeight; p.remove(); q.remove();
  const vv = window.visualViewport;
  log(`altura ${tag}: inner ${innerHeight} · visual ${vv ? Math.round(vv.height) : '?'} (arriba ${vv ? Math.round(vv.offsetTop) : '?'}) · fixed ${fx} · lvh ${lv} · documento ${document.documentElement.clientHeight} · scroll ${Math.round(scrollY)} · pantalla ${screen.height}`);
}
[300, 1500, 4000].forEach(ms => setTimeout(() => vpProbe(ms + 'ms'), ms));
window.reflow = () => { const a = document.activeElement; if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return; window.scrollTo(0, 0); fixViewport(); showVpInfo(); };
['pageshow', 'focus', 'visibilitychange', 'touchend'].forEach(ev => addEventListener(ev, () => { setTimeout(reflow, 60); setTimeout(reflow, 500); }, { passive: true }));
fixViewport(); addEventListener('resize', () => { fixViewport(); showVpInfo(); }); addEventListener('orientationchange', () => setTimeout(fixViewport, 300));

// ---------- audio (silencio para mantener viva la página + alarma) ----------
function wav(rate, samples) {
  const b = new ArrayBuffer(44 + samples.length * 2), v = new DataView(b);
  const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); v.setUint32(4, 36 + samples.length * 2, true); s(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  s(36, 'data'); v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, x, true));
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
}
const R = 22050;
const silent = wav(R, Int16Array.from({ length: R * 2 }, (_, i) => (i % 2 ? 1 : -1))); // ruido inaudible
const beep = wav(R, Int16Array.from({ length: R }, (_, i) => i < R * 0.5 ? Math.sign(Math.sin(2 * Math.PI * 880 * i / R)) * 26000 : 0));
const audio = new Audio(); audio.loop = true; audio.setAttribute('playsinline', '');
const alarmAudio = new Audio(beep); alarmAudio.loop = true; alarmAudio.setAttribute('playsinline', ''); // respaldo para la alarma
// Si otra app (música, llamada) o el sistema pausa nuestro audio, intentar recuperarlo al instante
audio.addEventListener('pause', () => {
  if (!active || ringing || audio.ended) return;
  log('audio pausado por el sistema · reintentando');
  audio.play().then(() => log('audio reanudado'), e => log('no pude reanudar: ' + e.name));
});
if ('mediaSession' in navigator) { try { navigator.mediaSession.setActionHandler('play', () => audio.play()); } catch {} }

// ---------- estado ----------
let view = 'home', map, dest = null, marker, circle, me, watchId = null, active = false, ringing = false,
  wakeLock = null, vibTimer = null, lastFix = 0, simTimer = null;

function renderLog() { $('log').textContent = LS.get('log', []).slice(-120).reverse().join('\n'); $('log').scrollTop = 0; }
function log(m) {
  const l = LS.get('log', []); l.push(new Date().toLocaleTimeString() + ' ' + m); while (l.length > 300) l.shift();
  LS.set('log', l); renderLog();
  try { sessionStorage.setItem('lastlog', String(Date.now())); } catch {}
}

// ---------- mapa ----------
map = L.map('map', { zoomControl: false }).setView(dest ? [dest.lat, dest.lng] : [-12.05, -77.04], dest ? 14 : 12);
const MAPTILER_KEY = 'sr4N1gZft0xFncpis95G'; // clave pública, restringida al dominio de la app
const MAP_STYLE = 'streets-v2'; // alternativas: 'streets-v2', 'dataviz-dark', 'basic-v2'
if (MAPTILER_KEY) {
  L.tileLayer(`https://api.maptiler.com/maps/${MAP_STYLE}/{z}/{x}/{y}{r}.png?key=${MAPTILER_KEY}`, { maxZoom: 20, tileSize: 512, zoomOffset: -1, detectRetina: false, attribution: '© MapTiler © OpenStreetMap' }).addTo(map);
} else {
  document.documentElement.classList.add('osm');
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(map);
}
const pinIcon = L.divIcon({ className: '', html: '<div class="pin"></div>', iconSize: [22, 22], iconAnchor: [11, 11] });
const meIcon = L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [16, 16], iconAnchor: [8, 8] });
let meMarker;
map.on('click', e => { if (view !== 'new' || dest || active) return; setDest(e.latlng.lat, e.latlng.lng); });
map.on('contextmenu', e => { if (view === 'new' && !active) setDest(e.latlng.lat, e.latlng.lng); });
let nameDirty = false;
function setDest(lat, lng, name, noFit) {
  if (active) return;
  dest = { lat, lng, name: name || null }; drawDest();
  $('hint').hidden = true; $('npanel').hidden = false; $('go').disabled = false; layoutNew();
  if (name && !nameDirty) $('aname').value = name;
  else if (!name && !nameDirty) { $('aname').value = ''; reverseName(lat, lng); }
  if (!noFit) fitBoth();
}
async function reverseName(lat, lng) {
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 5000);
  try {
    const r = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=17&lat=${lat}&lon=${lng}`, { signal: ctl.signal })).json();
    const a = r.address || {}, n = r.name || a.road || a.neighbourhood || a.suburb || (r.display_name || '').split(',')[0];
    if (n && dest && dest.lat === lat && dest.lng === lng && !nameDirty && !$('aname').value) { $('aname').value = n; dest.name = n; }
  } catch {} finally { clearTimeout(to); }
}
function fitBoth() {
  const h = view === 'new' ? $('npanel').offsetHeight : 130;
  const pts = me ? [me, dest] : [dest];
  if (pts.length === 1) return map.setView(dest, Math.max(map.getZoom(), 14));
  map.fitBounds(pts, { paddingTopLeft: [40, view === 'new' ? 140 : 90], paddingBottomRight: [40, h + 30], maxZoom: 16 });
}
function drawDest() {
  if (!dest) return;
  const r = +$('radius').value;
  if (marker) marker.setLatLng(dest);
  else {
    marker = L.marker(dest, { icon: pinIcon, draggable: true }).addTo(map);
    marker.on('dragend', () => { const l = marker.getLatLng(); setDest(l.lat, l.lng, null, true); });
  }
  circle ? circle.setLatLng(dest).setRadius(r) : (circle = L.circle(dest, { radius: r, color: '#ff7a1a', weight: 2, fillColor: '#ff7a1a', fillOpacity: .12 }).addTo(map));
  circle.setRadius(r); updateDist();
}
$('radius').value = LS.get('radius', '500');
function syncChips() { document.querySelectorAll('#chips button').forEach(b => b.classList.toggle('on', b.dataset.r === $('radius').value)); }
document.querySelectorAll('#chips button').forEach(b => b.onclick = () => { $('radius').value = b.dataset.r; $('radius').onchange(); });
$('radius').onchange = () => { LS.set('radius', $('radius').value); syncChips(); drawDest(); };
syncChips();

function hav(a, b) {
  const t = x => x * Math.PI / 180, dLa = t(b.lat - a.lat), dLo = t(b.lng - a.lng);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(t(a.lat)) * Math.cos(t(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
const fmt = m => m >= 1000 ? (m / 1000).toFixed(1) + ' km' : Math.round(m) + ' m';
const fmtHtml = m => m >= 1000 ? (m / 1000).toFixed(1) + '<small>km</small>' : Math.round(m) + '<small>m</small>';
function updateDist() {
  if (!dest) { $('dist').innerHTML = '<small class="hint">—</small>'; $('ndist').textContent = ''; $('mdist').textContent = ''; return; }
  if (!me) { $('dist').innerHTML = '<small class="hint">Buscando GPS…</small>'; $('ndist').textContent = 'Buscando tu ubicación…'; $('mdist').textContent = '…'; return; }
  const d = hav(me, dest);
  $('dist').innerHTML = fmtHtml(d); $('ndist').textContent = 'A ' + fmt(d) + ' de ti'; $('mdist').textContent = fmt(d);
  updateBlack();
}

// ---------- pantalla negra (reposo con GPS activo) ----------
function updateBlack() { if (!$('blackout').hidden) $('bdist').textContent = dest && me ? fmt(hav(me, dest)) : '…'; }
$('dark').onclick = () => { $('blackout').hidden = false; getWake(); updateBlack(); log('pantalla negra activada'); };
let lastTap = 0;
$('blackout').addEventListener('pointerup', () => { const n = Date.now(); if (n - lastTap < 450) { $('blackout').hidden = true; log('pantalla negra desactivada'); } lastTap = n; });
document.addEventListener('visibilitychange', () => { if (!document.hidden && active) getWake(); });

// ---------- GPS ----------
let firstFix = true;
function cancelFalseAlarm(d) {
  log(`falsa alarma: el GPS real dice ${Math.round(d)} m · sigo vigilando`);
  ringing = false; inside = 0; stopRing(); $('alarm').hidden = true;
  audio.src = silent; audio.loop = true; audio.play().catch(() => {});
  lastGood = { t: Date.now(), d, v: lastGood ? lastGood.v : 0 }; fixes = [];
  $('status').textContent = `Falsa alarma: sigues a ${fmt(d)} · seguimos vigilando`;
}
let mode = LS.get('mode', 'veh');
const floorV = () => mode === 'veh' ? 5 : 1.2;   // velocidad mínima que se supone según el transporte (m/s)
// Si la ruta es mucho más larga que la línea recta (calles de sentido único, retornos lejanos…),
// no es fiable para una alarma: mejor avisar antes que no avisar.
const routeSuspicious = r => r.dist > 1.6 * r.line + 150;
const routeBase = r => routeSuspicious(r) ? 1.3 * r.line : r.dist;
let route = null, routeBusy = false, lastRouteTry = 0, speedEMA = 0;
async function fetchRoute() {
  if (!$('route').checked || routeBusy || !me || !dest) return;
  const now = Date.now(); if (now - lastRouteTry < 20000) return; lastRouteTry = now; routeBusy = true;
  const from = { ...me }, ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 6000);
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lng},${from.lat};${dest.lng},${dest.lat}?overview=false`, { signal: ctl.signal });
    const jr = await r.json(), rt = jr.routes && jr.routes[0];
    if (!rt) throw new Error(jr.code || 'sin ruta');
    const line = hav(from, dest);
    route = { fixT: now, dist: rt.distance, dur: rt.duration, line };
    log(`ruta OSRM: ${fmt(rt.distance)} por calles · ${Math.max(1, Math.round(rt.duration / 60))} min`);
    if (routeSuspicious(route)) log(`ruta sospechosa: ${fmt(rt.distance)} por calles vs ${fmt(line)} en línea recta · la descarto y uso la línea recta ×1.3 (${fmt(1.3 * line)})`);
  } catch (e) { log('ruta no disponible: ' + (e.name === 'AbortError' ? 'tiempo agotado' : e.message) + ' · uso línea recta'); }
  finally { clearTimeout(to); routeBusy = false; }
}
let inside = 0, fixes = [], lastGood = null, lastPoll = 0, lastEstLog = 0;
function recordFix(d, speed) {
  const now = Date.now(); fixes.push({ t: now, d }); fixes = fixes.filter(f => now - f.t < 60000);
  const f0 = fixes[0], dt = (now - f0.t) / 1000;
  let v = lastGood ? lastGood.v : 0;
  if (dt >= 4) v = Math.max(0, (f0.d - d) / dt);          // velocidad de acercamiento medida
  else if (!v && speed > 0.5) v = speed;                    // provisional: velocidad del GPS
  lastGood = { t: now, d, v };
  if (active && !ringing && !simTimer) {
    $('status').textContent = 'Listo ✓ ya puedes bloquear el celular · ' + (mode === 'veh' ? 'vehículo' : 'caminando');
  }
}
let lastBeat = 0;
setInterval(() => {
  if (!active || ringing) return;
  const now = Date.now(); if (now - lastBeat < 30000) return; lastBeat = now;
  log(`latido · audio ${audio.paused ? 'PAUSADO' : 'activo'} · GPS hace ${lastFix ? Math.round((now - lastFix) / 1000) : '—'} s · ${dest && me ? Math.round(hav(me, dest)) + ' m' : ''}`);
}, 5000);
addEventListener('pagehide', () => log('pagehide (la página se descarga)'));
addEventListener('pageshow', e => log('pageshow' + (e.persisted ? ' (restaurada)' : '')));
// Sin GPS (iPhone bloqueado): estima la llegada con la velocidad de acercamiento y reintenta pedir el GPS
setInterval(() => {
  const now = Date.now();
  if (active && !ringing && now - lastEstLog > 30000 && (!lastGood || (now - lastGood.t) / 1000 > 15 || lastGood.v <= 0.5)) {
    lastEstLog = now;
    log(!lastGood ? 'sin lecturas GPS válidas aún' : `sin GPS ${Math.round((now - lastGood.t) / 1000)} s · v ${lastGood.v.toFixed(1)} m/s${lastGood.v <= 0.5 ? ' (sin velocidad: no puedo estimar)' : ''} · audio ${audio.paused ? 'PAUSADO' : 'activo'}`);
  }
  if (!active || ringing || !lastGood || !dest) return;
  if ((now - lastFix) / 1000 > 10 && now - lastPoll > 6000) {
    lastPoll = now;
    navigator.geolocation.getCurrentPosition(p => onFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy, 'poll', p.timestamp, p.coords.speed), () => {}, { enableHighAccuracy: true, maximumAge: 0, timeout: 5000 });
  }
  const el = (now - lastGood.t) / 1000;
  if (el > 15) {
    let est = null, how = 'línea recta', vUse = lastGood.v, limit = +$('radius').value;
    if (route && now - route.fixT < 900000) {              // distancia real por calles (OSRM)
      vUse = Math.max(speedEMA > 0.5 ? speedEMA : lastGood.v, floorV());
      est = routeBase(route) - 1.1 * vUse * ((now - route.fixT) / 1000); how = routeSuspicious(route) ? 'línea recta (ruta dudosa)' : 'ruta'; limit = limit * 1.25; // la ruta es más larga que la línea recta
    }
    if (est === null) { vUse = Math.max(lastGood.v, floorV()); est = lastGood.d - 1.1 * vUse * el; } // respaldo: línea recta
    if (est !== null) {
      if (now - lastEstLog > 30000) { lastEstLog = now; log(`sin GPS ${Math.round(el)} s · estimado ${Math.max(0, Math.round(est))} m por ${how} (v ${vUse.toFixed(1)} m/s) · audio ${audio.paused ? 'PAUSADO' : 'activo'}`); }
      if (est <= limit) { log(`¡ALARMA estimada! (sin GPS, por ${how})`); ring('est'); }
    }
  }
}, 2000);
function onFix(lat, lng, acc, src, ts, speed) {
  if ((src === 'gps' || src === 'poll') && simTimer) return;
  me = { lat, lng }; lastFix = Date.now();
  meMarker ? meMarker.setLatLng(me) : (meMarker = L.marker(me, { icon: meIcon, interactive: false }).addTo(map));
  updateDist();
  if (firstFix && src === 'gps') { firstFix = false; dest ? fitBoth() : map.setView(me, 16); }
  if (!dest) return;
  const d = hav(me, dest);
  const age = ts ? Math.round((Date.now() - ts) / 1000) : 0;
  if (age <= 20 && (acc || 0) <= 150) {
    recordFix(d, speed);
    if (speed != null && speed >= 0) speedEMA = speedEMA ? 0.6 * speedEMA + 0.4 * speed : speed;
    if (active && !ringing && src !== 'sim') fetchRoute();
  }
  if (active) log(`${src} ${d.toFixed(0)}m ±${Math.round(acc || 0)}m edad ${age}s`);
  if (active && ringing && ringSource === 'est' && src !== 'sim' && age <= 20 && (acc || 0) <= 100 && d > +$('radius').value * 1.5) { cancelFalseAlarm(d); return; }
  if (!active || ringing) return;
  if (d <= +$('radius').value) {
    if (age > 20 || (acc || 0) > 150) { log('ignorada (lectura ' + (age > 20 ? 'antigua' : 'imprecisa') + ')'); inside = 0; return; }
    if (++inside >= 2) ring(); else log('dentro del radio, confirmando…');
  } else inside = 0;
}
// ---------- versión nativa (APK): GPS en segundo plano con servicio en primer plano ----------
const NATIVE = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
let nativeId = null, nativeBg = false;
const BG = NATIVE ? Capacitor.registerPlugin('BackgroundGeolocation') : null;
const SA = NATIVE ? Capacitor.registerPlugin('SystemAlarm') : null; // alarma del sistema (pantalla completa + sonido en bucle)
async function nativeWatch(bg) {
  if (nativeId != null && nativeBg === bg) return;
  if (nativeId != null) { try { await BG.removeWatcher({ id: nativeId }); } catch {} nativeId = null; }
  nativeBg = bg;
  const opts = { requestPermissions: true, stale: false, distanceFilter: 0 };
  if (bg) { opts.backgroundTitle = 'Alarma de destino activa'; opts.backgroundMessage = 'Vigilando tu ubicación para avisarte al llegar'; }
  nativeId = await BG.addWatcher(opts, (l, err) => {
    if (err) {
      log('error GPS: ' + (err.message || err.code));
      if (err.code === 'NOT_AUTHORIZED') { $('status').textContent = 'Permite la ubicación (todo el tiempo) para esta app'; if (confirm('Esta app necesita tu ubicación. ¿Abrir ajustes?')) BG.openSettings(); }
      return;
    }
    onFix(l.latitude, l.longitude, l.accuracy, 'gps', l.time || Date.now(), l.speed);
  });
  log('GPS nativo ' + (bg ? 'en segundo plano' : 'en primer plano'));
}
function startWatch() {
  if (NATIVE) { nativeWatch(active).catch(e => log('GPS nativo falló: ' + (e.message || e))); return true; }
  if (watchId != null) return true;
  if (!navigator.geolocation) { $('status').textContent = 'Este navegador no tiene GPS.'; return false }
  watchId = navigator.geolocation.watchPosition(
    p => onFix(p.coords.latitude, p.coords.longitude, p.coords.accuracy, 'gps', p.timestamp, p.coords.speed),
    e => { log('error GPS: ' + e.message); $('status').textContent = e.code === 1 ? 'Permite la ubicación para este sitio (Ajustes → Safari → Ubicación)' : 'No pude obtener el GPS: ' + e.message; },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
  return true;
}
document.querySelectorAll('.locbtn').forEach(b => b.onclick = () => { if (me) map.setView(me, Math.max(map.getZoom(), 16)); else { firstFix = true; startWatch(); } });

// ---------- activar / detener ----------
async function getWake() { try { wakeLock = await navigator.wakeLock?.request('screen'); if (wakeLock) log('pantalla mantenida encendida'); else log('wake lock no disponible'); } catch (e) { log('wake lock falló: ' + e.name); } }
document.addEventListener('visibilitychange', () => {
  log((document.hidden ? 'pantalla oculta/apagada' : 'pantalla visible') + ' · audio ' + (audio.paused ? 'PAUSADO' : 'activo') + (lastGood ? ` · v ${lastGood.v.toFixed(1)} m/s` : ' · sin velocidad'));
  if (!document.hidden && active) getWake();
});

async function startEngine() {
  if (!dest) return;
  unlockWebAudio();
  // desbloquear el reproductor de respaldo durante el toque del usuario (iOS lo exige)
  try { alarmAudio.muted = true; alarmAudio.play().then(() => { alarmAudio.pause(); alarmAudio.currentTime = 0; alarmAudio.muted = false; }).catch(() => { alarmAudio.muted = false; }); } catch {}
  log(`──── nueva alarma · v${VERSION} · ${$('mix').checked ? 'mezcla con música' : 'audio normal'} · ${$('route').checked ? 'con ruta OSRM' : 'sin ruta'} · ${mode === 'veh' ? 'vehículo' : 'caminando'} · radio ${$('radius').value} m ────`);
  active = true; ringing = false; inside = 0; fixes = []; lastGood = null; route = null; lastRouteTry = 0; speedEMA = 0;
  marker?.dragging.disable();
  setActiveUI(true);
  $('status').textContent = 'Alarma activa · ya puedes bloquear el celular';
  if ($('keep').checked) {
    try { if (navigator.audioSession) { navigator.audioSession.type = $('mix').checked ? 'ambient' : 'playback'; log('modo de audio: ' + navigator.audioSession.type); } } catch {}
    audio.src = silent;
    try { await Promise.race([audio.play(), new Promise((_, rj) => setTimeout(() => rj(new Error('sin respuesta en 2 s')), 2000))]); log('audio silencioso activo') } catch (e) { log('audio silencioso: ' + e.message) }
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: 'Alarma de destino activa', artist: 'Vigilando tu ubicación' });
      navigator.mediaSession.setActionHandler('stop', stopAll);
    }
  }
  getWake();
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission();
  if (NATIVE) SA.prepare().catch(e => log('prepare falló: ' + (e.message || e)));
  if (NATIVE) nativeWatch(true).catch(e => log('GPS nativo falló: ' + (e.message || e)));
  startWatch(); log('alarma activada, radio ' + $('radius').value + ' m');
}
function stopAll() {
  active = false; ringing = false; stopRing();
  clearInterval(simTimer); simTimer = null;
  audio.pause(); wakeLock?.release?.().catch(() => {}); wakeLock = null;
  $('alarm').hidden = true; $('blackout').hidden = true;
  clearDest(); setActiveUI(false);
  $('status').textContent = 'Alarma detenida.'; log('detenida');
  if (NATIVE) nativeWatch(false).catch(() => {});
  if (pendingReload) location.reload();
}
$('stop').onclick = stopAll;
setInterval(() => tickAge(), 1000);
function tickAge() { $('age').textContent = lastFix ? 'Último GPS hace ' + Math.round((Date.now() - lastFix) / 1000) + ' s' : 'Sin señal GPS aún'; }

// ---------- sonar ----------
let ringSource = 'gps';
function ring(source = 'gps') {
  ringSource = source;
  ringing = true; log('¡ALARMA!'); $('alarm').hidden = false; $('blackout').hidden = true;
  if (NATIVE) SA.ring({ title: '¡Estás llegando!', body: 'Destino a menos de ' + fmt(+$('radius').value) }).then(() => log('alarma del sistema lanzada')).catch(e => log('alarma del sistema falló: ' + (e.message || e)));
  playBeep();
  ringTimer = setInterval(() => { if (ringing && audio.paused) playBeep(); }, 1500);
  const vib = () => navigator.vibrate?.([600, 300, 600, 300, 600]);
  vib(); vibTimer = setInterval(vib, 3000);
  try { new Notification('¡Estás llegando!', { body: 'Destino a menos de ' + fmt(+$('radius').value), tag: 'alarma-destino', renotify: true, requireInteraction: true, vibrate: [500, 200, 500] }) } catch {}
}
let ringTimer, beepWatch;
let actx = null, webOsc = null;
function unlockWebAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume && actx.resume(); } catch {} }
function startWebBeep() {
  if (!actx || webOsc) return;
  try {
    actx.resume && actx.resume();
    const o = actx.createOscillator(), g = actx.createGain();
    o.type = 'square'; o.frequency.value = 880; g.gain.value = 0; o.connect(g); g.connect(actx.destination);
    const t = actx.currentTime + 0.05;
    for (let i = 0; i < 600; i++) { g.gain.setValueAtTime(0.9, t + i); g.gain.setValueAtTime(0, t + i + 0.5); }
    o.start(t); webOsc = o; log('pitido web iniciado (estado ' + actx.state + ')');
  } catch (e) { log('pitido web falló: ' + e.message); }
}
function stopWebBeep() { try { webOsc && webOsc.stop(); } catch {} webOsc = null; }
function playBeep() {
  try { navigator.audioSession && (navigator.audioSession.type = 'playback'); } catch {}
  startWebBeep();                                   // vía 1: oscilador Web Audio (no carga nada)
  audio.loop = true; audio.muted = false;           // vía 2: el mismo reproductor, cambiando a la pista del pitido
  if (!audio.src.endsWith(beep.split('/').pop())) audio.src = beep;
  audio.play().then(() => log('sonando'), e => log('no pude sonar: ' + e.name + ' ' + e.message));
  alarmAudio.play().then(() => log('sonando (reproductor 2)'), e => log('reproductor 2 falló: ' + e.name)); // vía 3
  try { navigator.mediaSession.playbackState = 'playing'; } catch {}
}
function stopRing() { if (NATIVE) SA.stop().catch(() => {}); clearInterval(vibTimer); clearInterval(ringTimer); clearTimeout(beepWatch); alarmAudio.pause(); stopWebBeep(); navigator.vibrate?.(0); }
$('delay').onclick = async () => {
  if (!(await useLastAlarm())) return;
  log('prueba: la alarma sonará en 15 s (bloquea el celular)');
  setTimeout(() => { if (active && !ringing) { log('prueba: disparando alarma'); ring('test'); } }, 15000);
};
$('test').onclick = () => { unlockWebAudio(); playBeep(); setTimeout(() => { if (ringing) return; stopWebBeep(); alarmAudio.pause(); if (active) { audio.src = silent; audio.play().catch(() => {}); } else audio.pause(); }, 2500); };
$('off').onclick = stopAll;

// ---------- extras ----------
async function doSearch() {
  const q = $('q').value.trim(); if (!q) return; $('q').blur();
  try {
    const r = await (await fetch('https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(q))).json();
    if (!r[0]) return toast('No encontré ese lugar.');
    const lat = +r[0].lat, lng = +r[0].lon; map.setView([lat, lng], 15); if (!dest) setDest(lat, lng, r[0].display_name.split(',')[0], true); else { dest = { lat, lng, name: null }; drawDest(); if (!nameDirty) $('aname').value = r[0].display_name.split(',')[0]; }
  } catch { toast('Sin conexión para buscar. Toca el mapa.') }
}
$('search').onclick = doSearch;
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') doSearch(); });
$('diagbtn').onclick = () => { $('diagbox').hidden = !$('diagbox').hidden; };
$('copy').onclick = async () => {
  const txt = LS.get('log', []).join('\n');
  try { await navigator.clipboard.writeText(txt); $('copy').textContent = 'Copiado ✓'; }
  catch { const ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); $('copy').textContent = 'Copiado ✓'; } catch { $('copy').textContent = 'No se pudo copiar'; } ta.remove(); }
  setTimeout(() => $('copy').textContent = 'Copiar registro', 2000);
};
$('clr').onclick = () => { LS.set('log', []); $('log').textContent = ''; };

// Simulador: recorre una línea recta hacia el destino sin moverte (prueba el sonido/vibración)
$('sim').onclick = async () => {
  if (!(await useLastAlarm())) return;
  const start = me || { lat: dest.lat + 0.02, lng: dest.lng + 0.02 }; let k = 0; clearInterval(simTimer);
  simTimer = setInterval(() => {
    k++; const f = Math.min(k / 20, 1);
    onFix(start.lat + (dest.lat - start.lat) * f, start.lng + (dest.lng - start.lng) * f, 5, 'sim');
    if (f >= 1) clearInterval(simTimer);
  }, 1000);
};


function syncMode() { document.querySelectorAll('.modes button').forEach(b => b.classList.toggle('on', b.dataset.m === mode)); }
document.querySelectorAll('.modes button').forEach(b => b.onclick = () => { mode = b.dataset.m; LS.set('mode', mode); syncMode(); });
syncMode();
$('route').checked = LS.get('route', true); $('route').onchange = () => LS.set('route', $('route').checked);
$('mix').checked = LS.get('mix', false); $('mix').onchange = () => LS.set('mix', $('mix').checked);


// ---------- pantallas, alarmas guardadas y tarjetas ----------
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
let alarms = LS.get('alarms', null);
if (!alarms) { alarms = LS.get('favs', []).map(f => ({ id: uid(), name: f.name, lat: f.lat, lng: f.lng, radius: 500, mode: 'veh', fav: true, ts: Date.now() })); LS.set('alarms', alarms); }
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 2800); }
function showView(v) {
  setTimeout(() => window.reflow && reflow(), 120);
  view = v;
  document.body.className = 'v-' + v + (active ? ' act' : '');
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
  if (v === 'home') renderHome();
  if (v === 'new') layoutNew();
  if (v === 'map' || v === 'new') setTimeout(() => { map.invalidateSize(); if (v === 'map') { if (dest && active) fitBoth(); else if (me) map.setView(me, Math.max(map.getZoom(), 15)); } }, 60);
}
function layoutNew() { requestAnimationFrame(() => document.documentElement.style.setProperty('--locb', ($('npanel').hidden ? 120 : $('npanel').offsetHeight + 16) + 'px')); }
function clearDest() {
  dest = null;
  if (marker) { map.removeLayer(marker); marker = null; } if (circle) { map.removeLayer(circle); circle = null; }
  updateDist();
}
function setActiveUI(on) {
  document.body.classList.toggle('act', on);
  $('live').hidden = !on;
  const n = (dest && dest.name) || 'Destino';
  $('livename').textContent = n; $('mname').textContent = n;
  if (marker) on ? marker.dragging.disable() : marker.dragging.enable();
  renderHome();
}
function saveCurrent() {
  const name = ($('aname').value.trim() || dest.name || 'Mi destino').slice(0, 40);
  dest.name = name;
  const radius = +$('radius').value;
  let a = alarms.find(x => hav(x, dest) < 40);
  if (a) Object.assign(a, { name, radius, mode, lat: dest.lat, lng: dest.lng, ts: Date.now() });
  else { a = { id: uid(), name, lat: dest.lat, lng: dest.lng, radius, mode, fav: false, ts: Date.now() }; alarms.unshift(a); }
  const keep = alarms.filter(x => x.fav).concat(alarms.filter(x => !x.fav).sort((p, q) => q.ts - p.ts).slice(0, 12));
  alarms = alarms.filter(x => keep.includes(x)); LS.set('alarms', alarms);
  return a;
}
async function startAlarm(a) {
  if (active) { toast('Ya hay una alarma activa.'); return; }
  nameDirty = false; $('radius').value = String(a.radius); syncChips();
  mode = a.mode || mode; syncMode();
  clearDest(); dest = { lat: a.lat, lng: a.lng, name: a.name }; drawDest();
  a.ts = Date.now(); LS.set('alarms', alarms);
  const p = startEngine(); showView('home'); await p;
}
async function useLastAlarm() {
  if (active) return true;
  const a = alarms.slice().sort((p, q) => q.ts - p.ts)[0];
  if (!a) { toast('Crea una alarma primero (botón +).'); return false; }
  await startAlarm(a); return true;
}
function openNew() {
  if (active) return toast('Ya hay una alarma activa. Detenla para crear otra.');
  clearDest(); nameDirty = false; $('aname').value = ''; $('q').value = '';
  $('npanel').hidden = true; $('go').disabled = true; $('hint').hidden = false;
  showView('new'); if (me) map.setView(me, 15);
}
const zoomFor = r => r <= 200 ? 16 : r <= 500 ? 15 : r <= 1000 ? 14 : r <= 2000 ? 13 : 12;
function card(a) {
  const el = document.createElement('section'); el.className = 'card alarm';
  const prev = document.createElement('div'); prev.className = 'prev';
  if (MAPTILER_KEY) {
    const img = new Image(); img.alt = ''; img.loading = 'lazy'; img.onerror = () => img.remove();
    img.src = `https://api.maptiler.com/maps/${MAP_STYLE}/static/${a.lng},${a.lat},${zoomFor(a.radius)}/640x300.png?key=${MAPTILER_KEY}`; prev.appendChild(img);
  }
  const pin = document.createElement('div'); pin.className = 'ppin'; prev.appendChild(pin);
  const more = document.createElement('button'); more.className = 'more'; more.textContent = '•••'; more.setAttribute('aria-label', 'Más opciones'); more.onclick = () => openMenu(a); prev.appendChild(more);
  const body = document.createElement('div'); body.className = 'abody';
  const row = document.createElement('div'); row.className = 'arow';
  const t = document.createElement('div'); t.className = 'title'; t.textContent = a.name;
  const st = document.createElement('button'); st.className = 'star' + (a.fav ? ' on' : ''); st.setAttribute('aria-label', 'Favorita');
  st.innerHTML = '<svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z"/></svg>';
  st.onclick = () => { a.fav = !a.fav; LS.set('alarms', alarms); renderHome(); };
  row.append(t, st);
  const sub = document.createElement('div'); sub.className = 'asub'; sub.textContent = '🔔 Avisa a ' + fmt(a.radius) + (me ? ' · a ' + fmt(hav(me, a)) + ' de ti' : '');
  body.append(row, sub);
  if (!active) { const go = document.createElement('button'); go.className = 'btn go'; go.textContent = '▶  Iniciar alarma'; go.onclick = () => startAlarm(a); body.appendChild(go); }
  el.append(prev, body); return el;
}
function renderHome() {
  const list = $('list'); list.innerHTML = '';
  const sorted = alarms.slice().sort((p, q) => (q.fav ? 1 : 0) - (p.fav ? 1 : 0) || q.ts - p.ts);
  sorted.forEach(a => list.appendChild(card(a)));
  $('empty').hidden = sorted.length > 0 || active;
}
let menuId = null;
function openMenu(a) { menuId = a.id; $('mtitle').textContent = a.name; $('menu').hidden = false; }
function initUI() {
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => showView(b.dataset.v));
  $('plus').onclick = openNew;
  $('ncancel').onclick = () => { clearDest(); showView('home'); };
  $('hintx').onclick = () => { $('hint').hidden = true; layoutNew(); };
  $('aname').oninput = () => { nameDirty = $('aname').value.trim().length > 0; };
  $('go').onclick = () => { if (!dest || active) return; saveCurrent(); const p = startEngine(); showView('home'); return p; };
  $('menu').onclick = e => { if (e.target === $('menu') || e.target.id === 'm-x') $('menu').hidden = true; };
  $('m-ren').onclick = () => { const a = alarms.find(x => x.id === menuId); $('menu').hidden = true; if (!a) return; const n = prompt('Nombre de la alarma', a.name); if (n && n.trim()) { a.name = n.trim().slice(0, 40); LS.set('alarms', alarms); renderHome(); } };
  $('m-del').onclick = () => { const a = alarms.find(x => x.id === menuId); $('menu').hidden = true; if (!a) return; if (confirm('¿Eliminar "' + a.name + '"?')) { alarms = alarms.filter(x => x !== a); LS.set('alarms', alarms); renderHome(); } };
  showView('home');
}

let pendingReload = false;
if ('serviceWorker' in navigator && !NATIVE) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(reg => {
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    setInterval(check, 60000);
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    if (active) { pendingReload = true; return; }
    reloaded = true; location.reload();
  });
}
initUI(); startWatch(); renderLog(); showVpInfo();
$('ver').textContent = 'v' + VERSION + ' · ' + BUILT; log('versión ' + VERSION + ' (' + BUILT + ')');
log(`pantalla: ventana ${innerWidth}x${innerHeight} · pantalla ${screen.width}x${screen.height} · instalada ${!!navigator.standalone} · ajuste ${fixViewport()} px`);
window.__test = { onFix, get ringing() { return ringing }, get alarms() { return alarms }, setView: v => showView(v) };

// Acta de torneo: un partido abierto cada vez, guardado solo en este dispositivo (historial y copias en copias.js).
// Todo el partido es una lista de eventos; deshacer = anular el último.
// Los eventos apuntan al id interno del jugador, así que nombre y dorsal se pueden corregir en cualquier momento.
'use strict';

const KEY = 'acta_torneo:partido', KEY_TAB = 'acta_torneo:tab';
const MIN_J = 5, MAX_J = 12;
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => 'j' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hoy = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };

const nuevoJugador = (start = true) => ({ id: uid(), n: '', name: '', start });
const nuevoEquipo = color => ({ name: '', color, coach: '', players: Array.from({ length: MIN_J }, () => nuevoJugador()) });
const DEMO = 'DEMO · Partido de práctica'; // sale como nombre del torneo en el acta, el PDF y el historial
const nuevoPartido = (prev = {}) => ({
  id: uid(), creado: Date.now(), guardado: 0,
  torneo: prev.torneo && prev.torneo != DEMO ? prev.torneo : '', fase: '', fecha: hoy(), pista: prev.pista || '', arbitros: '', mesa: '',
  qMin: prev.qMin || 10, otMin: prev.otMin || 5,
  teams: [nuevoEquipo('#b21e2b'), nuevoEquipo('#1f5fbf')],
  dcha: prev.dcha ?? 0, gira: true, // equipo que ataca la canasta derecha en la primera parte, y si cambian en el descanso
  v: 2, period: 1, clock: (prev.qMin || 10) * 60000, arrow: null,
  started: false, locked: false, obs: '', events: [],
});

let origen = 'ok'; // cómo estaba el guardado al abrir: ok, vacio o roto
function cargar() {
  let txt = null; origen = 'vacio';
  try { txt = localStorage.getItem(KEY); if (txt) { const s = normalizar(JSON.parse(txt)); origen = 'ok'; return s; } } catch (e) { console.error(e); origen = 'roto'; apartarRoto(txt); }
  return nuevoPartido();
}
function apartarRoto(txt) { try { if (txt) localStorage.setItem(KEY + ':roto', txt); } catch {} }
function normalizar(s) {
  if (!s || !Array.isArray(s.teams) || !Array.isArray(s.events)) throw Error('partido dañado');
  if (s.v != 2) migrar(s);
  s.id = s.id || uid(); s.creado = s.creado || Date.now();
  return s;
}
// Partidos guardados con la primera versión (sin pista, titulares ni tiros por falta)
function migrar(s) {
  s.teams.forEach(tm => { let k = 0; tm.players.forEach(p => p.start = (s.started ? p.n !== '' : true) && k++ < 5); });
  s.events.forEach(e => { e.id = uid(); if (e.type == 'FOUL') e.v = { T1: 'T', T2: 'T', C: 'T', B: 'T', F: 'U' }[e.v] || e.v; });
  delete s.shot; delete s.shotEnabled; s.v = 2;
  return s;
}
let S = cargar(), tab = localStorage.getItem(KEY_TAB) || 'prep';
let timer = null, last = 0, avisoGuardado = false;
// Acción en curso en la pista: {k:'tiro',x,y,v,t,p} · {k:'falta',t,p} · {k:'tl',g,n,rival,t,p} (los cambios van en su propia ventana)
let modo = null;

function save() {
  S.guardado = Date.now();
  try { localStorage.setItem(KEY, JSON.stringify(S)); localStorage.setItem(KEY_TAB, tab); }
  catch { if (!avisoGuardado) { avisoGuardado = true; toast('⚠️ El navegador no deja guardar: no cierres esta página'); } }
}

// ===== Utilidades =====
const perName = p => p > 4 ? 'PR' + (p - 4) : 'Q' + p;
const perMs = p => (p <= 4 ? S.qMin : S.otMin) * 60000;
const tname = t => S.teams[t].name.trim() || (t ? 'Visitante' : 'Local');
const pname = p => p.name.trim() || 'Jugador ' + p.n;
const roster = t => S.teams[t].players.filter(p => p.n !== '');
const ink = hex => { const v = parseInt(hex.slice(1), 16); return ((v >> 16) * 299 + ((v >> 8) & 255) * 587 + (v & 255) * 114) / 1000 > 160 ? '#111827' : '#ffffff'; };
const vars = t => `--c:${S.teams[t].color};--tc:${S.teams[t].color};--ct:${ink(S.teams[t].color)}`;
const fmt = ms => { const s = ms / 1000; return ms < 60000 ? s.toFixed(1) : String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t.h); t.h = setTimeout(() => t.style.display = 'none', 2800); }
let audio;
function sonido() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state != 'running') audio.resume(); } catch {} }
function beep() { sonido(); try { const o = audio.createOscillator(); o.connect(audio.destination); o.frequency.value = 880; o.start(); o.stop(audio.currentTime + .25); } catch {} }
let alAceptar = null;
function preguntar(titulo, texto, ok, fn, peligro) {
  alAceptar = fn; $('#ask-t').textContent = titulo; $('#ask-p').textContent = texto;
  const b = $('#ask-ok'); b.textContent = ok; b.classList.toggle('peligro', !!peligro); abrir('#ask');
}
const abrir = id => { const d = $(id); if (!d.open) d.showModal(); };
const cerrar = id => { const d = $(id); if (d.open) d.close(); };

// ===== Motor de reglas =====
const nf = st => st.seq.length;
const cuenta = (st, v) => st.seq.filter(f => f.v == v).length;
const fouledOut = st => {
  if (nf(st) >= 5) return '5 faltas';
  if (cuenta(st, 'D')) return 'Descalificado';
  if (cuenta(st, 'T') + cuenta(st, 'U') >= 2) return 'Expulsado';
  return false;
};
// P personal, PA en ataque, T técnica, U antideportiva; el número son los tiros libres que concede
const codigo = f => f.v + (f.ataque ? 'A' : '') + (f.tiros || '');
const toUsed = (d, p) => p <= 2 ? (d.to[1] || 0) + (d.to[2] || 0) : p <= 4 ? (d.to[3] || 0) + (d.to[4] || 0) : d.to[p] || 0;
const toMax = p => p <= 2 ? 2 : p <= 4 ? 3 : 1; // 2 en la primera parte, 3 en la segunda, 1 por prórroga

function derive() {
  const D = [0, 1].map(t => {
    const d = { R: roster(t), score: 0, per: {}, tf: {}, fper: {}, coach: [], to: {}, toList: [], st: {} };
    d.R.forEach(p => d.st[p.id] = { pts: 0, p2: 0, p2a: 0, p3: 0, p3a: 0, ftm: 0, fta: 0, seq: [] });
    d.on = S.teams[t].players.filter(p => p.start).map(p => p.id);
    return d;
  });
  S.events.filter(e => !e.void).forEach(e => {
    const d = D[e.t], st = d.st[e.p];
    if (e.type == 'PT' || e.type == 'MISS') {
      const ok = e.type == 'PT';
      if (ok) { d.score += e.v; d.per[e.per] = (d.per[e.per] || 0) + e.v; }
      if (!st) return;
      if (ok) st.pts += e.v;
      if (e.v == 1) { st.fta++; if (ok) st.ftm++; }
      else { st[`p${e.v}a`]++; if (ok) st[`p${e.v}`]++; }
    } else if (e.type == 'FOUL') {
      if (e.p == 'coach') { d.coach.push(e); return; } // al banquillo: no suma falta de equipo
      if (st) st.seq.push(e);
      const q = Math.min(e.per, 4); // las faltas de la prórroga se acumulan a las del último cuarto (bonus)
      d.tf[q] = (d.tf[q] || 0) + 1; d.fper[e.per] = (d.fper[e.per] || 0) + 1;
    } else if (e.type == 'TO') { d.to[e.per] = (d.to[e.per] || 0) + 1; d.toList.push(perName(e.per) + ' ' + fmt(e.clk)); }
    else if (e.type == 'SUB') { const i = d.on.indexOf(e.v); if (i >= 0) d.on[i] = e.p; }
  });
  return D;
}
const vivos = () => S.events.filter(e => !e.void);
const tirosDe = g => vivos().filter(e => e.g == g);
// Última falta con tiros de este periodo que aún no se han lanzado todos
const pendiente = () => vivos().filter(e => e.type == 'FOUL' && e.tiros && e.per == S.period && tirosDe(e.id).length < e.tiros).pop();
function add(type, t, p, v, extra) { S.events.push({ id: uid(), type, t, p, v, per: S.period, clk: S.clock, ...extra }); save(); render(); }

function errores() {
  const e = [];
  [0, 1].forEach(t => {
    const N = S.teams[t].name.trim() || (t ? 'Equipo visitante' : 'Equipo local'), r = roster(t), ns = r.map(p => p.n);
    if (!S.teams[t].name.trim()) e.push(N + ': falta el nombre');
    S.teams[t].players.filter(p => p.n === '' && p.name.trim()).forEach(p => e.push(`${N}: falta el dorsal de ${p.name.trim()}`));
    const rep = [...new Set(ns.filter((n, i) => ns.indexOf(n) != i))];
    if (rep.length) e.push(`${N}: dorsal repetido (${rep.join(', ')})`);
    if (r.length < MIN_J || r.length > MAX_J) e.push(`${N}: entre ${MIN_J} y ${MAX_J} jugadores con dorsal (hay ${r.length})`);
    const ti = r.filter(p => p.start).length;
    if (!S.started && r.length >= MIN_J && ti != 5) e.push(`${N}: marca 5 titulares con ★ (hay ${ti})`);
  });
  return e;
}
function comprobarEquipos() {
  const e = errores(), box = $('#prep-err');
  if (box) box.innerHTML = e.map(x => '⚠️ ' + esc(x)).join('<br>');
  if (e.length) toast('⚠️ ' + e[0]);
  return !e.length;
}

function avisoFalta(t, p) {
  const d = derive()[t];
  if (p == 'coach') { if (d.coach.length >= 2) { beep(); toast('⛔ Banquillo de ' + tname(t) + ': ' + d.coach.length + ' técnicas'); } return; }
  const st = d.st[p], out = fouledOut(st), n = d.R.find(x => x.id == p).n;
  if (out) { beep(); toast(`⛔ Dorsal ${n}: ${out}. Haz el cambio`); }
  else if (d.tf[Math.min(S.period, 4)] == 5) { beep(); toast(`🏀 ${tname(t)}: 5ª falta de equipo, bonus para el rival`); }
  else if (nf(st) == 4) { beep(); toast(`⚠️ Dorsal ${n}: 4 faltas`); }
}

// ===== Reloj =====
function start() { if (S.clock <= 0) return toast('Periodo terminado: pasa al siguiente o ajusta el tiempo'); last = Date.now(); timer = setInterval(tick, 100); paintClock(); }
function stop() { clearInterval(timer); timer = null; save(); paintClock(); }
let ultimoGuardado = 0;
function tick() {
  const n = Date.now(), dt = n - last; last = n;
  S.clock = Math.max(0, S.clock - dt);
  if (!S.clock) { stop(); beep(); toast('Fin del periodo'); }
  paintClock();
  if (n - ultimoGuardado > 1000) { ultimoGuardado = n; save(); }
}
function paintClock() {
  const c = $('#clk'); if (!c) return;
  c.textContent = fmt(S.clock); c.classList.toggle('low', S.clock < 60000 && S.clock > 0);
  const b = $('#clkb'); b.textContent = timer ? '⏸ Pausar' : '▶ Iniciar'; b.classList.toggle('corre', !!timer); $('#sb-next').classList.toggle('toca', !S.clock);
}

// ===== Tiempo muerto (60 s) =====
let toTimer = null, toSec = 60, toRunning = false, toAviso = false, toLast = 0;
function abrirTiempoMuerto(t) {
  toSec = 60; toRunning = true; toAviso = false; toLast = Date.now();
  $('#to-team-name').textContent = tname(t);
  paintTimeout(); clearInterval(toTimer); toTimer = setInterval(tickTimeout, 200); abrir('#to-dialog');
}
function tickTimeout() {
  const n = Date.now(), dt = (n - toLast) / 1000; toLast = n;
  if (!toRunning) return;
  toSec = Math.max(0, toSec - dt);
  if (toSec <= 10 && !toAviso) { toAviso = true; beep(); }
  if (toSec <= 0) { toRunning = false; beep(); setTimeout(beep, 350); }
  paintTimeout();
}
function paintTimeout() {
  $('#to-num').textContent = Math.ceil(toSec);
  const r = $('#to-ring'); r.style.strokeDashoffset = 408.4 * (1 - Math.min(1, toSec / 60)); r.style.stroke = toSec <= 10 ? '#ef4444' : '#f97316';
  $('#to-alert-box').textContent = toSec <= 0 ? '¡Tiempo muerto finalizado!' : toSec <= 10 ? '⚠️ Regresar a pista' : 'Tiempo muerto en curso';
  $('#to-btn-pause').textContent = toRunning ? '⏸ Pausar' : '▶ Continuar';
}

// ===== Pista (medidas FIBA en cm: 2800 x 1500) =====
// Triple si está fuera del arco de 6,75 m del aro más cercano o en la esquina (a 90 cm de la banda)
// En la segunda parte (y en las prórrogas) los equipos cambian de canasta
const atacaDcha = (t, per) => (t == (S.dcha ?? 0)) == (per <= 2 || S.gira === false);
const alAro = (x, y, t, per) => [atacaDcha(t, per) ? 2800 - x : x, Math.abs(y - 750)];
// El valor sale siempre de la distancia a la canasta que ataca el equipo: no se elige a mano
function valorTiro(x, y, t, per) {
  const [dx, dy] = alAro(x, y, t, per);
  return (dx < 299 ? dy >= 660 : Math.hypot(dx - 157.5, dy) >= 675) ? 3 : 2;
}
function metros(x, y, t, per) { const [dx, dy] = alAro(x, y, t, per); return (Math.hypot(dx - 157.5, dy) / 100).toFixed(1).replace('.', ',') + ' m'; }
// La zona se pinta del color del equipo que ataca esa canasta
const MEDIA = color => `<path d="M0 505H580V995H0" class="zona" style="fill:${color}"/><circle cx="580" cy="750" r="180"/><path d="M0 90H299A675 675 0 0 1 299 1410H0"/>
  <path d="M157.5 625A125 125 0 0 1 157.5 875M120 660V840"/><circle cx="157.5" cy="750" r="23" class="aro"/>`;
// Los tiros ya anotados no se dibujan (están en Jugadas); solo se ve el punto del tiro que se está apuntando
function pistaSVG() {
  const punto = modo && modo.k == 'tiro' ? `<circle cx="${modo.x}" cy="${modo.y}" r="50" class="punto"/>` : '';
  return lienzo('pista', modo && modo.k != 'tiro' ? 'off' : '', punto, S.period);
}
function lienzo(id, clase, dentro, per) {
  const ataca = der => [0, 1].find(t => atacaDcha(t, per) == der);
  const rotulo = der => { const t = ataca(der), n = tname(t); return `<text class="ataca" x="${der ? 2770 : 30}" y="1470" style="fill:${S.teams[t].color};text-anchor:${der ? 'end' : 'start'}">${der ? '' : '◀ '}${esc(n.length > 18 ? n.slice(0, 17) + '…' : n)}${der ? ' ▶' : ''}</text>`; };
  return `<svg id="${id}" class="cancha ${clase}" viewBox="-30 -30 2860 1560" role="img" aria-label="Pista: toca desde dónde se tira">
    <rect x="-30" y="-30" width="2860" height="1560" class="suelo"/>
    <g class="lineas"><rect x="0" y="0" width="2800" height="1500"/><path d="M1400 0V1500"/><circle cx="1400" cy="750" r="180"/>${MEDIA(S.teams[ataca(false)].color)}<g transform="matrix(-1 0 0 1 2800 0)">${MEDIA(S.teams[ataca(true)].color)}</g></g>
    ${rotulo(false)}${rotulo(true)}${dentro}</svg>`;
}
function puntoEn(id, ev) {
  const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform($(id).getScreenCTM().inverse());
  return [Math.round(Math.max(0, Math.min(2800, q.x))), Math.round(Math.max(0, Math.min(1500, q.y)))];
}
function tocarPista(ev) {
  if (modo && modo.k != 'tiro') return;
  const [x, y] = puntoEn('#pista', ev);
  modo = { ...(modo || { k: 'tiro' }), x, y }; render();
}

// ===== Acciones =====
const entero = (sel, min, max, def) => { const v = parseInt($(sel).value, 10); return isNaN(v) ? def : Math.max(min, Math.min(max, v)); };
// ===== Demo para aprender a usar la aplicación, con equipos inventados. Para quitar el botón, poner PRUEBAS = false =====
const PRUEBAS = true;
const EQUIPOS_PRUEBA = [
  { name: 'Halcones', color: '#b91c1c', coach: 'Raúl Demo', players: [['4', 'Marcos Gil'], ['5', 'Dani Soler'], ['7', 'Hugo Navarro'], ['8', 'Iván Molina'], ['10', 'Pablo Rico'], ['11', 'Álex Torres'], ['13', 'Leo Campos'], ['15', 'Sergio Vidal'], ['21', 'Adrián Peña'], ['23', 'Nico Ferrer']] },
  { name: 'Titanes', color: '#1d4ed8', coach: 'Luis Demo', players: [['0', 'Bruno Sáez'], ['6', 'Mario Lozano'], ['9', 'Óscar Díaz'], ['12', 'Javi Núñez'], ['14', 'Rubén Cano'], ['17', 'Diego Mora'], ['20', 'Samuel Ortiz'], ['24', 'Toni Beltrán'], ['32', 'Joel Romero'], ['44', 'Izan Pastor']] },
];
function ponerEquiposPrueba() {
  EQUIPOS_PRUEBA.forEach((e, t) => Object.assign(S.teams[t], { name: e.name, color: e.color, coach: e.coach, players: e.players.map(([n, name], i) => ({ ...nuevoJugador(i < 5), n, name })) }));
  S.torneo = DEMO; save(); render(); toast('✓ Demo lista: pulsa Empezar partido');
}

// Con el acta cerrada solo se puede consultar, exportar o empezar otro partido
const CON_ACTA_CERRADA = new Set(['pdf', 'compartir', 'nuevo', 'ask-ok', 'ask-no', 'tab', 'hist-abrir', 'hist-pdf', 'hist-borrar', 'tema']);
const A = {
  tab(d) {
    cerrar('#menu');
    if (tab == 'prep' && d.v != 'prep' && S.started && !comprobarEquipos()) return;
    tab = d.v; modo = null; save(); render();
  },
  async nuevo() {
    const ok = await guardarCopia();
    preguntar('¿Empezar un partido nuevo?', ok ? (conDatos() ? 'El partido actual se queda guardado en el Historial.' : '') : '⚠️ No se puede guardar en el Historial: el partido actual se borrará. Guarda antes el PDF.', ok ? 'Empezar otro' : 'Borrar y empezar otro', async () => {
      if (timer) stop();
      if (ok && !await guardarCopia()) return toast('⚠️ No se ha podido guardar el partido actual, así que no se cambia');
      modo = null; S = nuevoPartido(S); tab = 'prep'; save(); render(); scrollTo(0, 0);
    }, !ok);
  },
  start() { if (!comprobarEquipos()) return; S.started = true; tab = 'match'; save(); render(); },
  prueba() {
    if (S.started) return;
    const hay = S.teams.some(tm => tm.name.trim() || tm.players.some(p => p.n !== '' || p.name.trim()));
    hay ? preguntar('¿Preparar la demo?', 'Se sustituirán los equipos que has escrito.', 'Sustituir', ponerEquiposPrueba, true) : ponerEquiposPrueba();
  },
  'add-player'(d) { addPlayer(+d.t); },
  'del-player'(d) {
    const pl = S.teams[d.t].players, p = pl.find(x => x.id == d.id);
    if (S.started && (p.start || vivos().some(e => e.p == d.id || e.v == d.id))) return toast('Ese jugador ya ha participado: no se puede quitar');
    const quitar = () => { S.teams[d.t].players = pl.filter(x => x != p); save(); renderPrep(); };
    p.n !== '' || p.name.trim() ? preguntar('¿Quitar a ' + pname(p) + '?', '', 'Quitar', quitar, true) : quitar();
  },
  clock() { timer ? stop() : start(); },
  titular(d) {
    const pl = S.teams[d.t].players, p = pl.find(x => x.id == d.id);
    if (!p.start && pl.filter(x => x.start).length >= 5) return toast('Ya hay 5 titulares: quita uno antes');
    p.start = !p.start; save(); renderPrep();
  },
  pista(d, ev) { tocarPista(ev); },
  cancelar() { modo = null; render(); },
  jugador(d) {
    const t = +d.t, p = d.p, st = derive()[t].st[p], out = st && fouledOut(st);
    if (!modo) { if (out) return abrirCambios(t, p); return toast('Toca antes la pista, Falta, Tiros libres o Cambio'); }
    if (p == 'coach' && modo.k != 'falta') return;
    if (out) return toast('⛔ Eliminado: haz el cambio');
    if (modo.k == 'tl' && modo.rival != null && t != modo.rival) return toast('Tira ' + tname(modo.rival));
    if (modo.k == 'tl' && tirosDe(modo.g).length) return;
    modo.t = t; modo.p = p; render();
  },
  tiro(d) { const m = modo; modo = null; add(d.r == '1' ? 'PT' : 'MISS', m.t, m.p, valorTiro(m.x, m.y, m.t, S.period), { x: m.x, y: m.y }); },
  falta() { modo = { k: 'falta' }; render(); },
  tipo(d) {
    const m = modo; modo = null;
    add('FOUL', m.t, m.p, d.v, { tiros: +d.n, ...(d.ataque ? { ataque: true } : {}) }); avisoFalta(m.t, m.p);
  },
  tl() {
    const f = pendiente(), ya = f && tirosDe(f.id)[0];
    modo = f ? { k: 'tl', g: f.id, n: f.tiros, rival: 1 - f.t, t: ya?.t, p: ya?.p } : { k: 'tl', g: uid(), n: 2, rival: null };
    render();
  },
  'tl-n'(d) { // si viene de una falta, se corrige también la falta
    modo.n = +d.n; const f = S.events.find(e => e.id == modo.g); if (f) f.tiros = modo.n; save(); render();
  },
  'tl-r'(d) {
    const m = modo, i = +d.i, type = d.r == '1' ? 'PT' : 'MISS', e = tirosDe(m.g).find(x => x.i == i);
    if (e) { e.type = type; save(); render(); }
    else {
      if (tirosDe(m.g).length == m.n - 1) modo = null;
      const f = S.events.find(x => x.id == m.g); // si la falta es de un cuarto anterior, sus tiros también
      add(type, m.t, m.p, 1, { g: m.g, i, ...(f && f.per != S.period ? { per: f.per, clk: f.clk } : {}) });
      if (!modo) toast(`Tiros libres: ${tirosDe(m.g).filter(x => x.type == 'PT').length} de ${m.n}`);
    }
  },
  cambio() { abrirCambios(); },
  'cb-j'(d) { const l = cb[d.l][+d.t], i = l.indexOf(d.p); i >= 0 ? l.splice(i, 1) : l.push(d.p); pintarCambios(); },
  'cb-no'() { cerrar('#cambios'); },
  'cb-ok'() {
    if ([0, 1].some(t => cb.sale[t].length != cb.entra[t].length)) return; // nunca menos de 5 en pista
    const lote = uid(), n = cb.sale[0].length + cb.sale[1].length;
    [0, 1].forEach(t => cb.sale[t].forEach((v, i) => S.events.push({ id: uid(), type: 'SUB', t, p: cb.entra[t][i], v, per: S.period, clk: S.clock, cb: lote })));
    cerrar('#cambios'); save(); render(); toast(`⇄ ${n} cambio${n > 1 ? 's' : ''} hecho${n > 1 ? 's' : ''}`);
  },
  to(d) {
    const t = +d.t;
    if (toUsed(derive()[t], S.period) >= toMax(S.period)) return toast('No le quedan tiempos muertos a ' + tname(t));
    if (timer) stop();
    add('TO', t, null, null); abrirTiempoMuerto(t);
  },
  'to-pause'() { toRunning = !toRunning && toSec > 0; paintTimeout(); },
  'to-adj'(d) { toSec = Math.max(0, Math.min(120, toSec + +d.v)); paintTimeout(); },
  'to-close'() { cerrar('#to-dialog'); },
  undo() {
    if (modo) return A.cancelar();
    const e = S.events.filter(x => !x.void).pop(); if (!e) return toast('No hay nada que deshacer');
    const lote = e.cb ? S.events.filter(x => !x.void && x.cb == e.cb) : [e]; // los cambios hechos a la vez se deshacen juntos
    lote.forEach(x => x.void = true); save(); render();
    if (lote.length > 1) return toast(`↶ Deshechos ${lote.length} cambios`);
    const quien = S.teams[e.t].players.find(p => p.id == e.p), libre = e.v == 1 ? 'tiro libre' : 'tiro de ' + e.v;
    toast('↶ Deshecho: ' + ({ PT: libre + ' anotado', MISS: libre + ' fallado', FOUL: 'falta', TO: 'tiempo muerto', SUB: 'cambio' })[e.type] + ' · ' + (quien ? '#' + quien.n + ' ' : '') + tname(e.t));
  },
  arrow() { // al empezar se pregunta quién gana el salto; después la flecha solo pasa de un equipo al otro
    if (S.arrow == null) { $('#salto-0').textContent = tname(0); $('#salto-1').textContent = tname(1); [0, 1].forEach(t => $('#salto-' + t).style.cssText = `background:${S.teams[t].color};color:${ink(S.teams[t].color)}`); return abrir('#salto'); }
    S.arrow = 1 - S.arrow; save(); render(); toast('Próximo saque: ' + tname(S.arrow));
  },
  salto(d) { cerrar('#salto'); S.arrow = 1 - d.t; save(); render(); toast(`Salto para ${tname(+d.t)}. Próximo saque: ${tname(S.arrow)}`); }, // el siguiente es del que pierde el salto
  'salto-no'() { cerrar('#salto'); },
  canastas() { // cambiar el lado de ataque en cualquier momento; la flecha del saque se gira con él
    cerrar('#menu');
    const todo = conLados({ dcha: 1 - (S.dcha ?? 0) }), ahora = derive().map(d => d.score).join(' - ');
    if (S.period >= 3 && vivos().some(e => e.x != null && e.v != 1 && e.per <= 2)) { // ¿mal desde el principio o solo desde el descanso?
      opLados = [todo, conLados({ gira: S.gira === false })];
      $('#lados-p').textContent = `Los tiros ya anotados se vuelven a calcular. Marcador actual: ${ahora}.`;
      opLados.forEach((o, i) => $('#lados-' + i).textContent = `${i ? 'Solo la segunda parte' : 'Todo el partido'}${o.marca != ahora ? ` (quedaría ${o.marca})` : ''}`);
      return abrir('#lados');
    }
    todo.marca == ahora ? ponerLados(todo) : preguntar('¿Cambiar el lado de ataque?', `Los tiros ya anotados se vuelven a calcular.\nEl marcador pasará de ${ahora} a ${todo.marca}.`, 'Cambiar', () => ponerLados(todo));
  },
  'lados-ok'(d) { cerrar('#lados'); ponerLados(opLados[d.i]); },
  'lados-no'() { cerrar('#lados'); },
  menu() { $('#menu-next').textContent = S.period < 4 ? '⏭ Siguiente cuarto' : empate() ? '⏭ Prórroga o final' : '⏭ Terminar el partido'; abrir('#menu'); },
  'menu-x'() { cerrar('#menu'); },
  tema() { ponerTema(!noche()); },
  'ask-ok'() { const f = alAceptar; alAceptar = null; cerrar('#ask'); if (f) f(); },
  'ask-no'() { cerrar('#ask'); },
  next() {
    cerrar('#menu');
    if (S.period >= 4) { // final del partido; la prórroga solo existe si hay empate
      const [a, b] = derive().map(d => d.score);
      $('#fin-t').textContent = a == b ? `Empate a ${a}` : 'Fin del partido';
      $('#fin-p').textContent = [`${tname(0)} ${a} - ${b} ${tname(1)}`, quedaPorHacer(), 'Al cerrar el acta ya no se podrá modificar nada.'].filter(Boolean).join('\n');
      $('#fin-pr').style.display = a == b ? '' : 'none'; $('#fin-pr').textContent = '⏭ Jugar la prórroga ' + (S.period - 3);
      return abrir('#fin');
    }
    preguntar(`¿Pasar a ${perName(S.period + 1)}?`, quedaPorHacer(), 'Pasar a ' + perName(S.period + 1), pasarPeriodo);
  },
  prorroga() { cerrar('#fin'); if (S.period >= 4 && empate()) pasarPeriodo(); },
  'fin-cerrar'() { cerrar('#fin'); cerrarActa(); },
  'fin-no'() { cerrar('#fin'); },
  adj() {
    cerrar('#menu');
    if (timer) stop(); const s = Math.round(S.clock / 1000);
    $('#clk-min').value = Math.floor(s / 60); $('#clk-sec').value = s % 60; $('#clk-qmin').value = S.qMin; $('#clk-otmin').value = S.otMin; abrir('#clk-dialog');
  },
  'clk-step'(d) { const n = Math.max(0, Math.min(5999, entero('#clk-min', 0, 99, 0) * 60 + entero('#clk-sec', 0, 59, 0) + +d.v)); $('#clk-min').value = Math.floor(n / 60); $('#clk-sec').value = n % 60; },
  'clk-preset'(d) { $('#clk-min').value = d.m; $('#clk-sec').value = d.s; },
  'clk-cancel'() { cerrar('#clk-dialog'); },
  'clk-confirm'() {
    S.clock = (entero('#clk-min', 0, 99, 0) * 60 + entero('#clk-sec', 0, 59, 0)) * 1000;
    S.qMin = entero('#clk-qmin', 1, 99, S.qMin); S.otMin = entero('#clk-otmin', 1, 60, S.otMin);
    cerrar('#clk-dialog'); save(); paintClock();
  },
  finish() { // primero se revisa el acta y se escriben las observaciones
    cerrar('#menu'); cerrar('#fin'); if (timer) stop(); modo = null; tab = 'acta'; save(); render(); scrollTo(0, 0);
  },
  cerrar() {
    if (!S.started) return;
    const [a, b] = derive().map(d => d.score);
    preguntar('¿Cerrar el acta?', `${tname(0)} ${a} - ${b} ${tname(1)}${a == b ? '\nAtención: el marcador está empatado.' : ''}\n\nDespués ya no se podrá modificar nada.`, '🔒 Cerrar y generar PDF', cerrarActa);
  },
  // En iPad/iPhone la web instalada no descarga bien: se usa el menú Compartir (Guardar en Archivos, WhatsApp, imprimir…)
  pdf() { IOS && puedeCompartir() ? A.compartir() : conPDF(f => { ActaPDF.guardar(f); toast('✓ Acta en PDF descargada'); }); },
  compartir() {
    conPDF(f => navigator.share({ files: [f], title: f.name }).catch(e => { if (e.name != 'AbortError') { console.error(e); ActaPDF.guardar(f); } }));
  },
};
let opLados = [];
function conLados(cfg) { // cómo quedarían los tiros y el marcador con otros lados, sin cambiar nada todavía
  const { dcha, gira, events } = S;
  Object.assign(S, cfg);
  S.events = events.map(e => e.x != null && e.v != 1 ? { ...e, v: valorTiro(e.x, e.y, e.t, e.per) } : e);
  const r = { cfg, events: S.events, marca: derive().map(d => d.score).join(' - ') };
  Object.assign(S, { dcha, gira, events });
  return r;
}
function ponerLados(r) {
  Object.assign(S, r.cfg, { events: r.events }); save(); render();
  toast(`⇄ ${tname(0)} ataca ahora hacia la ${atacaDcha(0, S.period) ? 'derecha' : 'izquierda'}`);
}
const empate = () => { const [a, b] = derive().map(d => d.score); return a == b; };
function quedaPorHacer() { // avisos antes de dar por terminado un cuarto
  const f = pendiente(), n = f ? f.tiros - tirosDe(f.id).length : 0;
  return [S.clock ? `Aún quedan ${fmt(S.clock)} de ${perName(S.period)}.` : '', n ? `⚠️ Falta${n > 1 ? 'n' : ''} por anotar ${n} tiro${n > 1 ? 's' : ''} libre${n > 1 ? 's' : ''}.` : ''].filter(Boolean).join('\n');
}
function pasarPeriodo() {
  stop(); modo = null; S.period++; S.clock = perMs(S.period); save(); render();
  if (S.period == 3) toast(`⇄ Cambio de canasta: ${tname(0)} ataca ahora hacia la ${atacaDcha(0, 3) ? 'derecha' : 'izquierda'}`);
}
function cerrarActa() { stop(); modo = null; S.locked = true; tab = 'acta'; save(); render(); scrollTo(0, 0); guardarCopia(); A.pdf(); }
const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform == 'MacIntel' && navigator.maxTouchPoints > 1);
function puedeCompartir() { try { return !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.pdf', { type: 'application/pdf' })] }); } catch { return false; } }
function conPDF(fn) { try { fn(ActaPDF.archivo(S, derive())); } catch (e) { console.error(e); toast('⚠️ No se pudo generar el PDF'); } }
function addPlayer(t) {
  if (S.teams[t].players.length >= MAX_J) return toast(`Máximo ${MAX_J} jugadores`);
  const p = nuevoJugador(!S.started && S.teams[t].players.filter(x => x.start).length < 5); S.teams[t].players.push(p); save(); renderPrep(); $(`[data-id="${p.id}"][data-k="n"]`).focus();
}

// ===== Vistas =====
let copiaPronto = null;
function render() {
  clearTimeout(copiaPronto); copiaPronto = setTimeout(guardarCopia, 300); // copia tras cada acción, además de la periódica
  if (S.locked && tab != 'hist') tab = 'acta';
  const enPartido = tab == 'match' && S.started;
  document.body.classList.toggle('cerrada', S.locked);
  document.body.classList.toggle('in-match', enPartido);
  $$('.tab').forEach(e => e.classList.toggle('on', e.id == 'v-' + tab));
  $$('.ah-tabs button').forEach(b => b.classList.toggle('act', b.dataset.v == tab));
  if (tab == 'hist') { renderHist(); pantallaEncendida(); return; }
  if (tab == 'prep') return renderPrep();
  if (!S.started) { $('#v-' + tab).innerHTML = '<div class="tp-card tp-empty"><p>Primero escribe los equipos y empieza el partido.</p><button class="lx-btn" data-a="tab" data-v="prep">Ir a Equipos</button></div>'; return; }
  tab == 'match' ? renderMatch() : renderActa();
  pantallaEncendida();
}

function renderPrep() {
  const campo = (k, l, x = '') => `<label class="tp-field">${l}<input data-g="${k}" value="${esc(S[k])}" ${x}></label>`;
  const equipo = t => {
    const tm = S.teams[t];
    return `<div class="col" style="${vars(t)}" id="eq${t}">
      <div class="tp-teamhead">
        <label class="tp-field">Equipo ${t ? 'visitante' : 'local'}<input data-tm="${t}" data-k="name" value="${esc(tm.name)}" placeholder="Nombre del equipo" autocomplete="off" maxlength="40"></label>
        <label class="tp-field">Color<input type="color" data-tm="${t}" data-k="color" value="${esc(tm.color)}"></label>
      </div>
      <label class="tp-field">Entrenador (opcional)<input data-tm="${t}" data-k="coach" value="${esc(tm.coach)}" autocomplete="off" maxlength="40"></label>
      <div class="tp-listhead"><span>Dorsal y nombre${S.started ? '' : ' · ★ titular'}</span><span id="cnt${t}">${roster(t).length} / ${MAX_J}</span></div>
      ${tm.players.map(p => `<div class="tp-row ${S.started ? '' : 'con-tit'}">
        <input class="tp-n" data-tm="${t}" data-id="${p.id}" data-k="n" value="${esc(p.n)}" inputmode="numeric" maxlength="3" placeholder="Nº" aria-label="Dorsal" autocomplete="off">
        <input data-tm="${t}" data-id="${p.id}" data-k="name" value="${esc(p.name)}" placeholder="Nombre" aria-label="Nombre del jugador" autocomplete="off" maxlength="50">
        ${S.started ? '' : `<button class="tp-tit ${p.start ? 'on' : ''}" data-a="titular" data-t="${t}" data-id="${p.id}" aria-pressed="${!!p.start}" aria-label="Titular">★</button>`}
        <button data-a="del-player" data-t="${t}" data-id="${p.id}" aria-label="Quitar jugador">✕</button></div>`).join('')}
      <button class="tp-add" data-a="add-player" data-t="${t}">+ Añadir jugador</button>
    </div>`;
  };
  $('#v-prep').innerHTML = `
    <div class="tp-card"><div class="tp-fields">
      ${campo('torneo', 'Torneo', 'maxlength="60"')}${campo('fase', 'Fase / nº de partido', 'maxlength="40"')}${campo('fecha', 'Fecha', 'type="date"')}${campo('pista', 'Pista', 'maxlength="60"')}
      ${campo('arbitros', 'Árbitros', 'maxlength="100"')}${campo('mesa', 'Mesa', 'maxlength="100"')}
      ${S.started ? '' : campo('qMin', 'Minutos por cuarto', 'type="number" inputmode="numeric" min="1" max="99"')}
    </div></div>
    ${PRUEBAS && !S.started ? '<button class="tp-prueba" data-a="prueba">🎓 Demo: partido de práctica</button>' : ''}
    <div class="tp-teams">${equipo(0)}${equipo(1)}</div>
    <div class="tp-err" id="prep-err"></div>
    <button class="prep-start-btn" data-a="${S.started ? 'tab' : 'start'}" data-v="match">${S.started ? '▶ Volver al partido' : '▶ Empezar partido'}</button>`;
}

function accionesHTML() {
  const f = pendiente(), k = modo && modo.k;
  return `<button class="ac falta ${k == 'falta' ? 'act' : ''}" data-a="falta"><i>🚩</i>Falta</button>
    <button class="ac tl ${f ? 'pend' : ''} ${k == 'tl' ? 'act' : ''}" data-a="tl"><i>🎯</i>Tiros libres${f ? `<em>${f.tiros - tirosDe(f.id).length}</em>` : ''}</button>
    <button class="ac" data-a="cambio"><i>⇄</i>Cambio</button>
    <button class="ac" data-a="undo"><i>↶</i>Deshacer</button>
    <button class="ac" data-a="log"><i>📋</i>Jugadas</button>`;
}
function pasoHTML(D) {
  const quien = () => modo.p == 'coach' ? 'Banquillo ' + esc(tname(modo.t)) : (p => `<b>#${esc(p.n)}</b> ${esc(pname(p))}`)(D[modo.t].R.find(x => x.id == modo.p));
  const cab = (txt, salir = 'Cancelar') => `<div class="pn-cab"><span>${txt}</span><button class="pn-x" data-a="cancelar">✕ ${salir}</button></div>`;
  if (modo.k == 'tiro') {
    if (!modo.p) return cab('¿Quién tira?');
    const v = valorTiro(modo.x, modo.y, modo.t, S.period);
    return cab(`${quien()} <span class="pn-v">Tiro de ${v} · ${metros(modo.x, modo.y, modo.t, S.period)}</span>`) + `<div class="pn-fila"><button class="pn-b dentro" data-a="tiro" data-r="1">✓ Dentro +${v}</button><button class="pn-b fuera" data-a="tiro" data-r="0">✕ Fuera</button></div>`;
  }
  if (modo.k == 'falta') {
    if (!modo.p) return cab('🚩 ¿Quién hace la falta?');
    const b = (txt, v, n, x = '') => `<button class="pn-b" data-a="tipo" data-v="${v}" data-n="${n}" ${x}>${txt}</button>`;
    const tec = `<div class="pn-g"><small>Técnica</small><div class="pn-fila">${b('1 tiro', 'T', 1)}</div></div>`;
    if (modo.p == 'coach') return cab('🚩 ' + quien()) + `<div class="pn-tipos">${tec}</div>`;
    const bonus = (D[modo.t].tf[Math.min(S.period, 4)] || 0) >= 4;
    return cab('🚩 ' + quien() + (bonus ? ' <span class="mx-bonus">BONUS: 2 tiros</span>' : '')) + `<div class="pn-tipos">
      <div class="pn-g g5"><small>Personal</small><div class="pn-fila">${b('Banda', 'P', 0)}${b('Ataque', 'P', 0, 'data-ataque="1"')}${b('1 tiro', 'P', 1)}${b('2 tiros', 'P', 2)}${b('3 tiros', 'P', 3)}</div></div>
      ${tec}<div class="pn-g g3"><small>Antideportiva</small><div class="pn-fila">${b('1 tiro', 'U', 1)}${b('2 tiros', 'U', 2)}${b('3 tiros', 'U', 3)}</div></div></div>`;
  }
  if (modo.k == 'tl') {
    const h = tirosDe(modo.g), max = Math.max(0, ...h.map(e => e.i + 1));
    const nums = `<span class="pn-nums">${[1, 2, 3].map(n => `<button class="${modo.n == n ? 'on' : ''}" data-a="tl-n" data-n="${n}" ${n <= max && n != modo.n ? 'disabled' : ''}>${n}</button>`).join('')} tiro${modo.n > 1 ? 's' : ''}</span>`;
    if (!modo.p) return cab(`🎯 ¿Quién tira? ${nums}`);
    return cab(`🎯 ${quien()} ${nums}`, h.length ? 'Cerrar' : 'Cancelar') + `<div class="pn-tls">${Array.from({ length: modo.n }, (_, i) => {
      const e = h.find(x => x.i == i), on = r => e && (e.type == 'PT') == r ? 'on' : e ? 'no' : '';
      return `<div class="pn-tl"><small>Tiro ${i + 1}</small><button class="pn-b dentro ${on(true)}" data-a="tl-r" data-i="${i}" data-r="1">✓ Dentro</button><button class="pn-b fuera ${on(false)}" data-a="tl-r" data-i="${i}" data-r="0">✕ Fuera</button></div>`;
    }).join('')}</div>`;
  }
  return '';
}

// ===== Cambios: ventana con los dos equipos. Se tocan los que salen y los que entran y se hacen todos a la vez.
// En cada equipo tienen que salir tantos como entran, para que nunca queden menos de 5 en pista.
let cb = null; // { sale: [ids equipo 0, ids equipo 1], entra: [...] } en el orden en que se tocan: el 1º que sale con el 1º que entra
function abrirCambios(t, p) {
  if (modo) { modo = null; render(); }
  cb = { sale: [[], []], entra: [[], []] };
  if (t != null) cb.sale[t].push(p); // jugador eliminado: ya marcado para salir
  pintarCambios(); abrir('#cambios');
}
function pintarCambios() {
  const D = derive(), s = t => cb.sale[t].length, e = t => cb.entra[t].length;
  const ficha = (t, p, lado) => {
    const st = D[t].st[p.id], out = fouledOut(st), on = cb[lado][t].includes(p.id), f = nf(st);
    return `<button class="cb-j ${on ? lado : ''}" data-a="cb-j" data-t="${t}" data-p="${p.id}" data-l="${lado}" aria-pressed="${on}" ${lado == 'entra' && out ? 'disabled' : ''}>
      <b class="dor">${esc(p.n)}</b><span>${esc(pname(p))}<small>${on ? `<em>${lado == 'sale' ? '↓ Sale' : '↑ Entra'}</em>` : ''}${out ? '⛔ ' + out : f + (f == 1 ? ' falta' : ' faltas')}</small></span></button>`;
  };
  const equipo = t => {
    const d = D[t], banq = d.R.filter(p => !d.on.includes(p.id));
    return `<section class="cb-eq" style="${vars(t)}"><h4>${esc(tname(t))}<span class="cb-cuenta ${s(t) != e(t) ? 'mal' : ''}">Salen ${s(t)} · Entran ${e(t)}</span></h4>
      <h5>En pista · toca los que salen</h5><div class="cb-lista">${d.on.map(id => d.R.find(x => x.id == id)).filter(Boolean).map(p => ficha(t, p, 'sale')).join('')}</div>
      <h5>Banquillo · toca los que entran</h5><div class="cb-lista">${banq.map(p => ficha(t, p, 'entra')).join('') || '<p class="cb-nada">No hay nadie en el banquillo</p>'}</div></section>`;
  };
  const mal = [0, 1].filter(t => s(t) != e(t)), n = s(0) + s(1);
  const falta = t => { const k = Math.abs(s(t) - e(t)), pl = k > 1; return `${esc(tname(t))}: falta${pl ? 'n' : ''} ${k} que ${s(t) > e(t) ? (pl ? 'entren' : 'entre') : (pl ? 'salgan' : 'salga')}`; };
  const aviso = mal.length ? mal.map(falta).join(' · ') + '. Siempre tiene que haber 5 en pista.' : n ? `${n} cambio${n > 1 ? 's' : ''} preparado${n > 1 ? 's' : ''}` : 'Toca los que salen y los que entran, de uno o de los dos equipos';
  $('#cambios').innerHTML = `<div class="cb-cab"><h3>⇄ Cambios</h3><button data-a="cb-no">✕ Cancelar</button></div>
    <div class="cb-eqs">${equipo(0)}${equipo(1)}</div>
    <div class="cb-pie"><p class="${mal.length ? 'mal' : ''}">${aviso}</p><button class="ok" data-a="cb-ok" ${mal.length || !n ? 'disabled' : ''}>✓ Hacer ${n > 1 ? 'los cambios' : 'el cambio'}</button></div>`;
}

function renderMatch() {
  const D = derive(), q = Math.min(S.period, 4);
  const bonus = t => (D[t].tf[q] || 0) >= 5 ? '<span class="mx-bonus" title="El rival lanza tiros libres">BONUS</span>' : '';
  const eq = t => `<div class="sb-eq sb${t}" style="${vars(t)}"><div class="sb-nom"><b>${esc(tname(t))}</b><small>Faltas ${D[t].tf[q] || 0}/5 ${bonus(t)}</small></div><span class="sb-p">${D[t].score}</span></div>`;
  const eligiendo = modo && !modo.p;
  const quinteto = t => {
    const d = D[t], max = toMax(S.period), rem = max - toUsed(d, S.period);
    const activo = eligiendo && !(modo.k == 'tl' && modo.rival != null && modo.rival != t);
    return `<section class="qt qt${t}" style="${vars(t)}">
      <div class="qt-j">${d.on.map(id => {
        const p = d.R.find(x => x.id == id); if (!p) return '';
        const s = d.st[id], out = fouledOut(s), n = nf(s);
        return `<button class="jg ${out ? 'out' : n == 4 ? 'warn' : ''} ${activo && !out ? 'elige' : ''} ${modo && modo.p == id ? 'sel' : ''}" data-a="jugador" data-t="${t}" data-p="${id}">
          <span class="jg-n"><b>${esc(p.n)}</b><span class="jg-f" aria-label="${n} faltas">${[0, 1, 2, 3, 4].map(i => `<i class="${s.seq[i] ? 'f' + s.seq[i].v : ''}">${s.seq[i] ? codigo(s.seq[i]) : ''}</i>`).join('')}</span></span>
          <span class="jg-nom">${esc(pname(p))}${out ? `<small>⛔ ${out}</small>` : ''}</span><span class="jg-p">${s.pts}</span></button>`;
      }).join('')}</div>
      <div class="qt-pie"><button data-a="to" data-t="${t}">Tiempo muerto <span class="mx-tm">${Array.from({ length: max }, (_, i) => `<i class="${i < rem ? 'on' : 'used'}"></i>`).join('')}</span></button>
        <button class="${activo && modo.k == 'falta' ? 'elige' : ''} ${modo && modo.p == 'coach' && modo.t == t ? 'sel' : ''}" data-a="jugador" data-t="${t}" data-p="coach">Banquillo${d.coach.length ? ` T×${d.coach.length}` : ''}</button></div>
    </section>`;
  };
  $('#v-match').innerHTML = `<div class="partido">
    <div class="sb">
      <button class="sb-b sb-menu" data-a="menu" aria-label="Menú">☰</button>${eq(0)}
      <div class="sb-reloj"><span class="sb-per">${perName(S.period)}</span><button id="clk" data-a="clock" aria-label="Reloj: iniciar o pausar"></button><button id="clkb" data-a="clock"></button></div>${eq(1)}
      <div class="sb-dcha"><button class="sb-b sb-lado" data-a="canastas" aria-label="Cambiar el lado de ataque"><small>Lados</small>⇄</button>${S.arrow == null ? '<button class="sb-b sb-saque" data-a="arrow" aria-label="Poner quién gana el salto"><small>Saque</small>–</button>'
        : `<button class="sb-b sb-saque" data-a="arrow" aria-label="Próximo saque: ${esc(tname(S.arrow))}" style="background:${S.teams[S.arrow].color};color:${ink(S.teams[S.arrow].color)}"><small>Saque</small>${atacaDcha(S.arrow, S.period) ? '▶' : '◀'}<small class="de">${esc(tname(S.arrow))}</small></button>`}
      <button class="sb-b" id="sb-next" data-a="next">${S.period < 4 ? `<small>Pasar a</small>${perName(S.period + 1)}` : D[0].score == D[1].score ? `<small>Final o</small>${perName(S.period + 1)}` : '<small>Partido</small>Final'}</button></div>
    </div>
    <div class="pz-pista"><div class="pz-svg" data-a="pista">${pistaSVG()}</div>${modo ? `<div class="paso ${modo.p ? 'carta' : 'aviso'}">${pasoHTML(D)}</div>` : ''}</div>
    <div class="acs">${accionesHTML()}</div>
    <div class="qs">${quinteto(0)}${quinteto(1)}</div></div>`;
  paintClock();
}

function renderActa() {
  const D = derive(), ps = Array.from({ length: Math.max(4, S.period) }, (_, i) => i + 1);
  const tl = d => { const r = Object.values(d.st); return r.reduce((a, s) => a + s.ftm, 0) + '/' + r.reduce((a, s) => a + s.fta, 0); };
  const badge = t => `<span class="lx-badge" style="${vars(t)};background:${S.teams[t].color}"><span class="lx-badge-txt" style="color:inherit">${esc(tname(t).split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase())}</span></span>`;
  const meta = [['📅 Fecha', ActaPDF.fecha(S.fecha)], ['📍 Pista', S.pista], ['⚖️ Árbitros', S.arbitros], ['✍️ Mesa', S.mesa]].filter(x => x[1]);
  const clase = v => ({ T: 'f-t', U: 'f-u', D: 'f-d' })[v] || 'f-p';
  const ficha = t => {
    const d = D[t], tm = S.teams[t];
    return `<div class="af-boxscore-card" style="${vars(t)}">
      <div class="af-box-head"><div class="af-box-team">${badge(t)}<h3>${esc(tname(t))}</h3></div><div class="af-box-score">${d.score}</div></div>
      <div class="af-table-wrap"><table class="af-player-table">
        <thead><tr><th>Nº</th><th class="th-name">Jugador</th><th>PTS</th><th>2P</th><th>3P</th><th>TL</th><th>Faltas</th></tr></thead>
        <tbody>${d.R.map(p => { const s = d.st[p.id]; return `<tr><td><span class="af-dorsal-pill">${esc(p.n)}</span></td><td class="td-name">${esc(pname(p))}</td><td><span class="af-pts-badge">${s.pts}</span></td><td>${s.p2}/${s.p2a}</td><td>${s.p3}/${s.p3a}</td><td>${s.ftm}/${s.fta}</td>
          <td><div class="af-fouls-seq">${[0, 1, 2, 3, 4].map(i => s.seq[i] ? `<span class="af-foul-dot ${clase(s.seq[i].v)}" title="${perName(s.seq[i].per)}">${codigo(s.seq[i])}</span>` : '<span class="af-foul-dot"></span>').join('')}</div></td></tr>`; }).join('')}</tbody></table></div>
      <div class="af-team-summary"><div>Entrenador: <b>${esc(tm.coach || '-')}</b></div><div>Técnicas al banquillo: <b>${d.coach.length}</b></div><div>Tiempos muertos: <b>${d.toList.join(', ') || 'Ninguno'}</b></div></div>
    </div>`;
  };
  $('#v-acta').innerHTML = `<div class="af-view">
    <div class="af-bar"><span class="af-status ${S.locked ? 'locked' : 'open'}">${S.locked ? '🔒 Acta cerrada' : '📝 Revisa antes de cerrar'}</span>
      <div class="af-actions">${S.locked ? '' : '<button class="lx-btn ghost" data-a="tab" data-v="match">◀ Volver al partido</button><button class="lx-btn ghost" data-a="log">📋 Corregir jugadas</button><button class="lx-btn cierre" data-a="cerrar">🔒 Cerrar acta y generar PDF</button>'}${S.locked ? `<button class="lx-btn" data-a="pdf">${IOS && puedeCompartir() ? '📤 Guardar o compartir PDF' : '⬇ Descargar PDF'}</button>${!IOS && puedeCompartir() ? '<button class="lx-btn ghost" data-a="compartir">📤 Compartir</button>' : ''}` : ''}</div></div>
    <div class="af-card af-head-banner"><div class="af-head-top"><h1 class="af-title">${esc(S.torneo || 'Acta de partido')}</h1>${S.fase ? `<div class="af-fase">${esc(S.fase)}</div>` : ''}</div>
      <div class="af-meta-grid">${meta.map(([k, v]) => `<div class="af-meta-item">${k}: <b>${esc(v)}</b></div>`).join('')}</div></div>
    <div class="af-card af-score-card">
      <div class="af-board"><div class="af-team">${badge(0)}<div class="af-team-info"><span class="side">Local</span><span class="name">${esc(tname(0))}</span></div></div>
        <div class="af-big-score">${D[0].score}</div><div class="af-mid-vs">${S.locked ? 'FINAL' : perName(S.period)}</div><div class="af-big-score">${D[1].score}</div>
        <div class="af-team away">${badge(1)}<div class="af-team-info"><span class="side">Visitante</span><span class="name">${esc(tname(1))}</span></div></div></div>
      <div class="af-table-wrap"><table class="af-prog-table"><thead><tr><th style="text-align:left">Equipo</th>${ps.map(p => `<th>${perName(p)}</th>`).join('')}<th>Total</th><th>Faltas</th><th>TL</th></tr></thead><tbody>
        ${[0, 1].map(t => `<tr><td class="team-cell">${esc(tname(t))}</td>${ps.map(p => `<td>${D[t].per[p] || 0}</td>`).join('')}<td><b>${D[t].score}</b></td><td>${Object.values(D[t].fper).reduce((a, b) => a + b, 0)}</td><td>${tl(D[t])}</td></tr>`).join('')}
        <tr class="af-fper"><td class="team-cell">Faltas por periodo</td>${ps.map(p => `<td>${D[0].fper[p] || 0} / ${D[1].fper[p] || 0}</td>`).join('')}<td></td><td></td><td></td></tr></tbody></table></div></div>
    <div class="af-grid-2cols">${ficha(0)}${ficha(1)}</div>
    <div class="af-card"><h3 class="af-obs-t">Observaciones</h3>
      ${S.locked ? `<p class="tp-obs">${esc(S.obs.trim()) || 'Sin observaciones.'}</p>` : `<textarea class="af-obs-area" data-g="obs" rows="3" placeholder="Incidencias, lesiones, protestas… (después de cerrar el acta no se podrá escribir)">${esc(S.obs)}</textarea>`}</div></div>`;
}

// ===== Eventos globales =====
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (!b) return;
  if (S.locked && !CON_ACTA_CERRADA.has(b.dataset.a)) return toast('🔒 El acta está cerrada y no se puede modificar');
  A[b.dataset.a](b.dataset, e);
});
document.addEventListener('input', e => {
  if (S.locked) return;
  const el = e.target, d = el.dataset;
  if (d.g) {
    if (d.g == 'qMin') { S.qMin = Math.max(1, Math.min(99, parseInt(el.value, 10) || 10)); S.clock = S.qMin * 60000; }
    else S[d.g] = el.value;
  } else if (d.tm) {
    const tm = S.teams[d.tm];
    if (d.id) {
      if (d.k == 'n') el.value = el.value.replace(/\D/g, '');
      tm.players.find(p => p.id == d.id)[d.k] = el.value;
      $('#cnt' + d.tm).textContent = `${roster(+d.tm).length} / ${MAX_J}`;
    } else { tm[d.k] = el.value; if (d.k == 'color') $('#eq' + d.tm).style.cssText = vars(+d.tm); }
    $('#prep-err').innerHTML = '';
  } else return;
  save();
});
document.addEventListener('keydown', e => {
  const el = e.target, d = el.dataset || {};
  if (e.key == 'Enter' && d.id && d.k) { // Intro: dorsal → nombre → dorsal siguiente
    e.preventDefault();
    if (d.k == 'n') return $(`[data-id="${d.id}"][data-k="name"]`).focus();
    const pl = S.teams[d.tm].players, sig = pl[pl.findIndex(p => p.id == d.id) + 1];
    return sig ? $(`[data-id="${sig.id}"][data-k="n"]`).focus() : addPlayer(+d.tm);
  }
  if (e.key == 'Enter' && el.closest && el.closest('#clk-dialog') && el.tagName == 'INPUT') { e.preventDefault(); return A['clk-confirm'](); }
  if (tab != 'match' || !S.started || /INPUT|TEXTAREA/.test(el.tagName) || $('dialog[open]')) return;
  if (e.key == 'Escape' && modo) return A.cancelar();
  if (e.code == 'Space') { e.preventDefault(); if (!e.repeat) A.clock(); }
  if (e.key == 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); A.undo(); }
});
$$('dialog').forEach(dl => dl.addEventListener('click', e => { if (e.target != dl) return; const r = dl.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dl.close(); }));
$('#to-dialog').addEventListener('close', () => { clearInterval(toTimer); toRunning = false; });
addEventListener('pagehide', save);
document.addEventListener('pointerdown', sonido, { once: true });
// Si el acta está abierta en dos pestañas, manda la última que guardó
let arrancado = false; // lo pone copias.js al terminar de cargar
addEventListener('storage', e => {
  if (e.key != KEY || !e.newValue) return;
  const limpio = t => t.replace(/"guardado":\d+/, '');
  if (limpio(e.newValue) == limpio(JSON.stringify(S))) return; // al recargar llega el último guardado de la página anterior
  if (!arrancado) { S = cargar(); return; }
  clearInterval(timer); timer = null; modo = null; ['#log', '#ask', '#fin', '#salto', '#lados', '#menu', '#cambios'].forEach(cerrar); S = cargar(); render(); });

// Modo noche: lo elige cada tablet; mientras no se elija, sigue al modo oscuro del sistema.
// La clase se pone ya en el <head> de index.html para que no haya destello al abrir.
const KEY_TEMA = 'acta_torneo:tema', oscuroSistema = matchMedia('(prefers-color-scheme: dark)');
const noche = () => document.documentElement.classList.contains('noche');
function pintarTema() {
  const n = noche();
  $$('.tema-b').forEach(b => b.textContent = n ? '☀️' : '🌙');
  $$('.tema-m').forEach(b => b.textContent = n ? '☀️ Modo día' : '🌙 Modo noche');
}
function ponerTema(n, elegido = true) {
  document.documentElement.classList.toggle('noche', n);
  if (elegido) try { localStorage.setItem(KEY_TEMA, n ? 'noche' : 'dia'); } catch {}
  pintarTema();
}
oscuroSistema.addEventListener('change', e => { let t = null; try { t = localStorage.getItem(KEY_TEMA); } catch {} if (!t) ponerTema(e.matches, false); });
pintarTema();

// Pantalla siempre encendida durante el partido
let bloqueo = null;
async function pantallaEncendida() {
  const quiero = tab == 'match' && S.started && !S.locked && document.visibilityState == 'visible';
  try {
    if (quiero && !bloqueo && navigator.wakeLock) { bloqueo = await navigator.wakeLock.request('screen'); bloqueo.addEventListener('release', () => bloqueo = null); }
    else if (!quiero && bloqueo) await bloqueo.release();
  } catch { bloqueo = null; }
}
document.addEventListener('visibilitychange', () => { document.visibilityState == 'hidden' ? save() : pantallaEncendida(); });

// Instalable y sin conexión (solo cuando se sirve por https o en local)
if ('serviceWorker' in navigator && location.protocol != 'file:') navigator.serviceWorker.register('sw.js').catch(e => console.error(e));
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// La aplicación arranca en copias.js, el último archivo

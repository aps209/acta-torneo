// Historial y copia de seguridad en el propio dispositivo (IndexedDB), aparte del guardado normal (localStorage).
// Cada partido se copia tras cada acción y cada pocos segundos si ha cambiado; nada sale de la tablet.
'use strict';

const CADA = 5000;
let bd = null, copiado = '', ultimaCopia = 0, copiaMal = false;

function abrirBD() {
  return bd = bd || new Promise((ok, no) => {
    const r = indexedDB.open('acta_torneo', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('partidos', { keyPath: 'id' });
    r.onsuccess = () => { r.result.onclose = r.result.onversionchange = () => { r.result.close(); bd = null; }; ok(r.result); };
    r.onerror = () => no(r.error); r.onblocked = () => no(Error('bloqueada'));
    setTimeout(() => no(Error('sin respuesta')), 5000);
  }).catch(e => { bd = null; throw e; });
}
async function enBD(tipo, fn) {
  const db = await abrirBD();
  return new Promise((ok, no) => {
    const tx = db.transaction('partidos', tipo), r = fn(tx.objectStore('partidos'));
    tx.oncomplete = () => ok(r.result); tx.onerror = tx.onabort = () => no(tx.error || Error('abortada'));
  });
}
const leerPartidos = () => enBD('readonly', a => a.getAll());
const leerPartido = id => enBD('readonly', a => a.get(id));

const conDatos = () => S.started || S.teams.some(t => t.name.trim() || t.players.some(p => p.n !== '' || p.name.trim()));
// Devuelve false solo si había algo que copiar y no se ha podido
async function guardarCopia() {
  if (!conDatos()) return true;
  const json = JSON.stringify(S), clave = json.replace(/"guardado":\d+/, '');
  if (clave == copiado) return true;
  const D = derive(), ficha = {
    id: S.id, json, guardado: S.guardado || Date.now(), creado: S.creado, fecha: S.fecha, torneo: S.torneo, fase: S.fase,
    equipos: [0, 1].map(t => ({ n: tname(t), c: S.teams[t].color })), marca: D.map(d => d.score),
    per: S.period, clock: S.clock, empezado: S.started, cerrado: S.locked,
  };
  try {
    await enBD('readwrite', a => a.put(ficha));
    copiado = clave; ultimaCopia = Date.now(); copiaMal = false; pintarUltima();
    return true;
  } catch (e) {
    console.warn('Copia de seguridad:', e);
    if (!copiaMal) { copiaMal = true; toast('⚠️ No se puede hacer la copia de seguridad en este dispositivo'); }
    pintarUltima(); return false;
  }
}
setInterval(guardarCopia, CADA);
document.addEventListener('visibilitychange', () => { if (document.visibilityState == 'hidden') guardarCopia(); });
addEventListener('pagehide', guardarCopia);

// ===== Historial =====
const horaDe = ms => new Date(ms).toLocaleTimeString('es-ES');
function pintarUltima() {
  const el = $('#hist-ultima'); if (!el) return;
  el.textContent = copiaMal ? '⚠️ No se puede hacer la copia automática en este dispositivo: guarda siempre el PDF.' : `Copia automática tras cada jugada y cada ${CADA / 1000} segundos, solo en este dispositivo.${ultimaCopia ? ' Última: ' + horaDe(ultimaCopia) + '.' : ''}`;
  el.classList.toggle('mal', copiaMal);
}
const estadoDe = p => p.cerrado ? '🔒 Acta cerrada' : p.empezado ? `▶ Sin terminar · ${perName(p.per)} ${reloj(p.clock)}` : '✎ Sin empezar';
async function renderHist() {
  let lista = [];
  await guardarCopia();
  try { lista = await leerPartidos(); } catch (e) { copiaMal = true; }
  if (tab != 'hist') return;
  lista.sort((a, b) => b.creado - a.creado);
  $('#v-hist').innerHTML = `<div class="tp-card hist"><h2>Historial de partidos</h2><p id="hist-ultima"></p>
    ${lista.map(p => { const aqui = p.id == S.id; return `<div class="hi ${aqui ? 'aqui' : ''}" data-partido="${esc(p.id)}">
      <div class="hi-t"><b><i style="background:${esc(p.equipos[0].c)}"></i>${esc(p.equipos[0].n)} <span class="hi-m">${p.marca[0]} - ${p.marca[1]}</span> ${esc(p.equipos[1].n)}<i style="background:${esc(p.equipos[1].c)}"></i></b>
        <small>${[ActaPDF.fecha(p.fecha), new Date(p.creado).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }), p.torneo, p.fase].filter(Boolean).map(esc).join(' · ')}</small>
        <small class="${p.cerrado ? 'cer' : p.empezado ? 'viv' : ''}">${estadoDe(p)}${aqui ? ' · abierto ahora' : ''}</small></div>
      <div class="hi-b">${aqui ? `<button data-a="tab" data-v="${p.cerrado ? 'acta' : p.empezado ? 'match' : 'prep'}">${p.cerrado ? 'Ver acta' : 'Volver'}</button>` : `<button class="${p.cerrado ? '' : 'ok'}" data-a="hist-abrir" data-id="${esc(p.id)}">${p.cerrado ? 'Ver acta' : 'Continuar'}</button>`}
        ${p.cerrado ? `<button data-a="hist-pdf" data-id="${esc(p.id)}">PDF</button>` : ''}${aqui ? '' : `<button class="borra" data-a="hist-borrar" data-id="${esc(p.id)}">Borrar</button>`}</div></div>`; }).join('') || '<p>Todavía no hay partidos guardados.</p>'}</div>`;
  pintarUltima();
}
function usarPartido(json) {
  clearInterval(timer); timer = null; modo = null; S = normalizar(JSON.parse(json)); copiado = '';
  tab = S.locked ? 'acta' : S.started ? 'match' : 'prep'; save(); render(); scrollTo(0, 0);
}
const fallo = e => { console.error(e); toast('⚠️ No se ha podido leer ese partido'); };

Object.assign(A, {
  async 'hist-abrir'(d) {
    const abrirlo = async () => {
      if (timer) stop();
      if (!await guardarCopia()) return toast('⚠️ No se ha podido guardar el partido actual, así que no se cambia');
      try { usarPartido((await leerPartido(d.id)).json); } catch (e) { fallo(e); }
    };
    S.started && !S.locked ? preguntar('¿Cambiar de partido?', `${tname(0)} - ${tname(1)} se queda guardado en el historial y podrás continuarlo después.`, 'Cambiar', abrirlo) : abrirlo();
  },
  async 'hist-pdf'(d) {
    let ficha; try { ficha = await leerPartido(d.id); } catch (e) { return fallo(e); }
    const actual = S;
    try { S = normalizar(JSON.parse(ficha.json)); A.pdf(); } finally { S = actual; }
  },
  async 'hist-borrar'(d) {
    let p; try { p = await leerPartido(d.id); } catch (e) { return fallo(e); }
    preguntar('¿Borrar este partido?', `${p.equipos[0].n} ${p.marca[0]} - ${p.marca[1]} ${p.equipos[1].n}\n${p.cerrado ? 'Comprueba antes que tienes su PDF.' : 'Está sin terminar.'} No se puede recuperar.`, 'Borrar', async () => {
      try { await enBD('readwrite', a => a.delete(d.id)); toast('Partido borrado'); } catch (e) { fallo(e); }
      renderHist();
    }, true);
  },
});

// ===== Arranque y recuperación =====
addEventListener('error', e => { if (e.error) toast('⚠️ Ha habido un error. El partido está guardado: si algo no responde, cierra la aplicación y vuelve a abrirla'); });
(async () => {
  arrancado = true;
  let perdido = origen != 'ok';
  try { render(); } catch (e) { // guardado dañado: se aparta sin borrarlo y se busca la copia
    console.error(e); perdido = true; apartarRoto(localStorage.getItem(KEY)); S = nuevoPartido(); tab = 'prep'; render();
  }
  try {
    if (!perdido) { // si el guardado normal se quedó atrás, manda la copia más reciente del mismo partido
      const c = await leerPartido(S.id);
      if (c && c.guardado > (S.guardado || 0) + 1500 && !timer) { usarPartido(c.json); toast('✓ Partido recuperado de la copia de seguridad'); }
      return;
    }
    const c = (await leerPartidos()).filter(p => p.empezado && !p.cerrado).sort((a, b) => b.guardado - a.guardado)[0];
    if (c && !conDatos()) preguntar('Hay un partido sin terminar', `${c.equipos[0].n} ${c.marca[0]} - ${c.marca[1]} ${c.equipos[1].n}\n${perName(c.per)} ${reloj(c.clock)} · copia de las ${horaDe(c.guardado)}\n\nSi ahora no lo recuperas, seguirá en el Historial.`, 'Recuperar partido', () => { try { usarPartido(c.json); toast('✓ Partido recuperado'); } catch (e) { fallo(e); } });
  } catch (e) { console.warn('Copia de seguridad:', e); }
})();

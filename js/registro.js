// Registro de jugadas: ver, corregir y borrar eventos ya anotados (mientras el acta no esté cerrada).
// Todo cambio se prueba antes en una copia: si dejaría el partido imposible, no se guarda y se explica por qué.
'use strict';

let filtroPer = 0, filtroEq = -1;   // 0 = todos los cuartos, -1 = los dos equipos
let ed = null;                      // evento que se está corrigiendo: {id, d: copia, min, seg, min0, seg0}
let logAviso = null;                // {txt, mal}

const jug = (t, id) => S.teams[t].players.find(p => p.id == id);
const corto = (t, id) => { const p = jug(t, id); return p ? `<b class="dor">${esc(p.n)}</b> ${esc(pname(p))}` : ''; };
const num = (t, id) => '#' + (jug(t, id)?.n ?? '?');
const reloj = ms => String(Math.floor(ms / 60000)).padStart(2, '0') + ':' + String(Math.floor(ms / 1000) % 60).padStart(2, '0');
const faltaDe = e => e.g != null && vivos().find(f => f.type == 'FOUL' && f.id == e.g);
const lanzados = f => Math.max(0, ...tirosDe(f.id).map(e => e.i + 1));
const esLibre = e => (e.type == 'PT' || e.type == 'MISS') && e.v == 1;
// Una falta y sus tiros libres van siempre juntos
const grupoDe = (lista, e) => e.type == 'FOUL' ? lista.filter(x => x == e || x.g == e.id) : esLibre(e) && e.g != null ? lista.filter(x => x.g == e.g) : [e];

function nombreFalta(e) {
  const n = e.tiros ? ` · ${e.tiros} tiro${e.tiros > 1 ? 's' : ''}` : '';
  return e.v == 'T' ? 'Técnica' + n : e.v == 'U' ? 'Antideportiva' + n : e.v == 'D' ? 'Descalificante' + n : e.ataque ? 'Falta en ataque' : 'Falta personal' + (n || ' · banda');
}
function describir(e) { // [icono, texto, clase]
  if (e.type == 'PT') return ['✓', e.v == 1 ? 'Tiro libre anotado' : e.v == 3 ? 'Triple anotado' : 'Tiro de 2 anotado', 'bien'];
  if (e.type == 'MISS') return ['✕', e.v == 1 ? 'Tiro libre fallado' : e.v == 3 ? 'Triple fallado' : 'Tiro de 2 fallado', 'mal'];
  if (e.type == 'FOUL') return ['🚩', nombreFalta(e), 'fal'];
  if (e.type == 'SUB') return ['⇄', 'Cambio', ''];
  return ['⏱', 'Tiempo muerto', ''];
}

// ===== Comprobaciones =====
function problemas(lista) {
  const out = [], v = lista.filter(e => !e.void);
  [0, 1].forEach(t => {
    const on = S.teams[t].players.filter(p => p.start).map(p => p.id), faltas = {}, to = {};
    v.filter(e => e.t == t).forEach(e => {
      if (e.type == 'SUB') {
        const i = on.indexOf(e.v);
        if (i < 0 || on.includes(e.p)) out.push(`No cuadra el cambio de ${perName(e.per)} ${reloj(e.clk)} (${tname(t)}: entra ${num(t, e.p)}, sale ${num(t, e.v)}): ${i < 0 ? num(t, e.v) + ' no estaría en pista' : num(t, e.p) + ' ya estaría en pista'}. Corrige o borra antes ese cambio.`);
        else on[i] = e.p;
      } else if (e.type == 'FOUL' && e.p != 'coach') faltas[e.p] = (faltas[e.p] || 0) + 1;
      else if (e.type == 'TO') { const k = e.per <= 2 ? 1 : e.per <= 4 ? 3 : e.per; to[k] = (to[k] || 0) + 1; }
    });
    Object.entries(faltas).forEach(([p, n]) => { if (n > 5) out.push(`${num(t, p)} de ${tname(t)} tendría ${n} faltas y el máximo es 5.`); });
    Object.entries(to).forEach(([k, n]) => { if (n > toMax(+k)) out.push(`${tname(t)} tendría ${n} tiempos muertos en ${k == 1 ? 'la primera parte' : k == 3 ? 'la segunda parte' : perName(+k)} y el máximo es ${toMax(+k)}.`); });
  });
  return out;
}
function intentar(fn) { // devuelve el motivo si no se puede
  const antes = problemas(S.events), copia = S.events.map(e => ({ ...e })), lista = fn(copia) || copia;
  const mal = problemas(lista).find(p => !antes.includes(p));
  if (mal) return mal;
  S.events = lista; modo = null; save(); render();
  return null;
}
function recolocar(lista, grupo, per, clk) { // al cambiar la hora, la jugada pasa a su sitio
  grupo.forEach(e => { e.per = per; e.clk = clk; });
  const resto = lista.filter(e => !grupo.includes(e));
  const i = resto.findIndex(e => !e.void && (e.per > per || (e.per == per && e.clk < clk)));
  resto.splice(i < 0 ? resto.length : i, 0, ...grupo);
  return resto;
}
function enPistaAntesDe(t, id) {
  const on = S.teams[t].players.filter(p => p.start).map(p => p.id);
  for (const e of vivos()) { if (e.id == id) break; if (e.type == 'SUB' && e.t == t) { const i = on.indexOf(e.v); if (i >= 0) on[i] = e.p; } }
  return on;
}

// ===== Lista =====
const avisoHTML = () => logAviso ? `<div class="log-aviso ${logAviso.mal ? 'mal' : ''}" role="alert">${esc(logAviso.txt)}</div>` : '';
function listaHTML() {
  const m = [0, 0];
  const filas = vivos().sort((a, b) => a.per - b.per).map(e => { if (e.type == 'PT') m[e.t] += e.v; return [e, m.join(' - ')]; })
    .filter(([e]) => (!filtroPer || e.per == filtroPer) && (filtroEq < 0 || e.t == filtroEq)).reverse();
  const chip = (txt, on, a, v) => `<button class="${on ? 'on' : ''}" data-a="${a}" data-v="${v}" aria-pressed="${on}">${txt}</button>`;
  return `<div class="log-cab"><h3>📋 Jugadas</h3><button data-a="log-x">✕ Cerrar</button></div>
    <div class="log-filtros">${chip('Todo', !filtroPer, 'log-per', 0)}${Array.from({ length: S.period }, (_, i) => chip(perName(i + 1), filtroPer == i + 1, 'log-per', i + 1)).join('')}
      <span></span>${[0, 1].map(t => chip(esc(tname(t)), filtroEq == t, 'log-eq', t)).join('')}</div>
    ${avisoHTML()}
    <div class="log-lista">${filas.map(([e, marca]) => {
      const [ico, txt, cl] = describir(e), faltan = e.type == 'FOUL' && e.tiros ? e.tiros - tirosDe(e.id).length : 0;
      const quien = e.type == 'SUB' ? `Entra ${corto(e.t, e.p)} · sale ${corto(e.t, e.v)}` : e.type == 'TO' ? esc(tname(e.t)) : e.p == 'coach' ? 'Banquillo ' + esc(tname(e.t)) : corto(e.t, e.p);
      return `<div class="log-f" style="${vars(e.t)}" data-ev="${e.id}">
        <span class="log-h"><b>${perName(e.per)}</b>${reloj(e.clk)}</span><i class="${cl}">${ico}</i>
        <span class="log-t"><b>${txt}</b><span>${quien}</span></span>${e.type == 'PT' ? `<span class="log-m">${marca}</span>` : ''}
        <span class="log-b">${faltan > 0 ? `<button class="tiros" data-a="log-tl" data-id="${e.id}">🎯 Falta${faltan > 1 ? 'n' : ''} ${faltan}</button>` : ''}<button data-a="log-ed" data-id="${e.id}">Editar</button><button class="borra" data-a="log-del" data-id="${e.id}">Borrar</button></span></div>`;
    }).join('') || '<p class="log-nada">Todavía no hay jugadas aquí.</p>'}</div>`;
}

// ===== Edición =====
const valorEd = d => d.x != null && d.v != 1 ? valorTiro(d.x, d.y, d.t, d.per) : d.v; // según lugar, equipo y parte
function edicionHTML() {
  const e = S.events.find(x => x.id == ed.id), d = ed.d, falta = esLibre(e) && faltaDe(e);
  const b = (txt, on, a, x = '', cl = '') => `<button class="${cl} ${on ? 'on' : ''}" data-a="${a}" ${x} aria-pressed="${!!on}">${txt}</button>`;
  const bloque = (tit, dentro, nota = '') => `<section><h4>${tit}</h4>${nota ? `<small>${nota}</small>` : ''}<div class="ed-op">${dentro}</div></section>`;
  const jugs = (t, filtro, sel, a) => roster(t).filter(filtro).map(p => b(`<b class="dor">${esc(p.n)}</b><span>${esc(pname(p))}</span>`, sel == p.id && d.t == t, a, `data-t="${t}" data-p="${p.id}" style="${vars(t)}"`, 'ed-j')).join('');
  const porEquipos = (equipos, coach) => equipos.map(t => `<div class="ed-eq"><h5 style="${vars(t)}">${esc(tname(t))}</h5><div class="ed-js">${jugs(t, () => true, d.p, 'ed-p')}${coach ? b('Banquillo', d.p == 'coach' && d.t == t, 'ed-p', `data-t="${t}" data-p="coach" style="${vars(t)}"`, 'ed-j') : ''}</div></div>`).join('');
  let h = '';
  if (e.type == 'PT' || e.type == 'MISS') {
    h += bloque('Resultado', b('✓ Dentro', d.type == 'PT', 'ed-r', 'data-v="PT"', 'dentro') + b('✕ Fuera', d.type == 'MISS', 'ed-r', 'data-v="MISS"', 'fuera'));
    if (e.v != 1) {
      const c = S.teams[d.t].color;
      h += `<section><h4>Lugar del tiro</h4><small>${d.x != null ? `<b>Vale ${valorEd(d)}</b>: a ${metros(d.x, d.y, d.t, d.per)} de la canasta que ataca ${esc(tname(d.t))}. ` : ''}Toca la pista para cambiarlo</small><div class="ed-pista" data-a="ed-pista">${lienzo('ed-lienzo', '', d.x != null ? `<circle cx="${d.x}" cy="${d.y}" r="50" class="mk" style="fill:${c}"/>` : '', d.per)}</div></section>`;
    }
    const n = grupoDe(vivos(), e).length;
    h += bloque('Jugador', porEquipos(falta ? [1 - falta.t] : [0, 1]), esLibre(e) && n > 1 ? `Se cambia en los ${n} tiros libres de esta tanda` : '');
  } else if (e.type == 'FOUL') {
    const min = lanzados(e), tipo = (txt, v, n, at) => b(txt, d.v == v && (d.tiros || 0) == n && !!d.ataque == !!at, 'ed-tipo', `data-v="${v}" data-n="${n}" ${at ? 'data-ataque="1"' : ''} ${n < min ? 'disabled' : ''}`);
    const nota = min ? `Ya se ${min > 1 ? `han lanzado ${min} tiros libres` : 'ha lanzado 1 tiro libre'} de esta falta` : '';
    if (d.p != 'coach') h += bloque('Personal', tipo('Banda', 'P', 0) + tipo('Ataque', 'P', 0, 1) + tipo('1 tiro', 'P', 1) + tipo('2 tiros', 'P', 2) + tipo('3 tiros', 'P', 3), nota);
    h += `<div class="ed-dos">${bloque('Técnica', tipo('1 tiro', 'T', 1))}${d.p != 'coach' ? bloque('Antideportiva', tipo('1 tiro', 'U', 1) + tipo('2 tiros', 'U', 2) + tipo('3 tiros', 'U', 3)) : ''}</div>`;
    h += bloque('Quién la hace', porEquipos(min ? [e.t] : [0, 1], true), min ? 'Para pasarla al otro equipo, borra antes sus tiros libres' : '');
  } else if (e.type == 'SUB') {
    const on = enPistaAntesDe(e.t, e.id);
    h += bloque('Sale', `<div class="ed-js">${jugs(e.t, p => on.includes(p.id), d.v, 'ed-sale')}</div>`) + bloque('Entra', `<div class="ed-js">${jugs(e.t, p => !on.includes(p.id), d.p, 'ed-entra')}</div>`);
  } else h += bloque('Equipo', [0, 1].map(t => b(esc(tname(t)), d.t == t, 'ed-t', `data-t="${t}"`)).join(''));
  h += falta ? '<section><h4>Momento</h4><small>Es el de su falta: para cambiarlo, edita la falta</small></section>'
    : `<section><h4>Momento</h4><div class="ed-op ed-mom">${Array.from({ length: S.period }, (_, i) => b(perName(i + 1), d.per == i + 1, 'ed-per', `data-v="${i + 1}"`)).join('')}
      <label>Quedaban <input data-ed="min" value="${esc(ed.min)}" inputmode="numeric" maxlength="2" aria-label="Minutos"> : <input data-ed="seg" value="${esc(ed.seg)}" inputmode="numeric" maxlength="2" aria-label="Segundos"></label></div></section>`;
  const [ico, txt] = describir(e);
  return `<div class="log-cab"><h3>${ico} ${txt} <small>${perName(e.per)} ${reloj(e.clk)}</small></h3><button data-a="ed-no">◀ Volver</button></div>
    <div class="log-lista ed">${h}</div>${avisoHTML()}
    <div class="ed-pie"><button class="borra" data-a="log-del" data-id="${e.id}">Borrar</button><button data-a="ed-no">Cancelar</button><button class="ok" data-a="ed-ok">✓ Guardar cambios</button></div>`;
}
function pintarLog(arriba) {
  const c = $('#log .log-lista'), y = c && !arriba ? c.scrollTop : 0;
  $('#log').innerHTML = ed ? edicionHTML() : listaHTML();
  $('#log .log-lista').scrollTop = y;
}
let yLista = 0;
function volverALista(txt) { ed = null; logAviso = txt ? { txt } : null; pintarLog(true); $('#log .log-lista').scrollTop = yLista; }

Object.assign(A, {
  log() { cerrar('#menu'); if (modo) { modo = null; render(); } ed = null; logAviso = null; filtroPer = 0; filtroEq = -1; pintarLog(true); abrir('#log'); },
  'log-x'() { cerrar('#log'); },
  'log-per'(d) { filtroPer = +d.v; logAviso = null; pintarLog(true); },
  'log-eq'(d) { filtroEq = filtroEq == +d.v ? -1 : +d.v; logAviso = null; pintarLog(true); },
  'log-ed'(d) {
    const e = S.events.find(x => x.id == d.id), [min, seg] = reloj(e.clk).split(':');
    yLista = $('#log .log-lista').scrollTop; ed = { id: e.id, d: { ...e }, min, seg, min0: min, seg0: seg }; logAviso = null; pintarLog(true);
  },
  'log-del'(d) {
    const e = S.events.find(x => x.id == d.id), n = e.type == 'FOUL' ? tirosDe(e.id).length : 0, [, txt] = describir(e);
    const quien = e.type == 'SUB' ? `entra ${num(e.t, e.p)}, sale ${num(e.t, e.v)}` : e.type == 'TO' ? '' : e.p == 'coach' ? 'banquillo' : `${num(e.t, e.p)} ${pname(jug(e.t, e.p))}`;
    if (!ed) yLista = $('#log .log-lista').scrollTop;
    preguntar('¿Borrar esta jugada?', `${txt}${quien ? ' · ' + quien : ''}\n${tname(e.t)} · ${perName(e.per)} ${reloj(e.clk)}${n ? `\n\nTambién se ${n > 1 ? `borrarán sus ${n} tiros libres` : 'borrará su tiro libre'}.` : ''}`, 'Borrar', () => {
      const mal = intentar(l => { const x = l.find(y => y.id == e.id); (x.type == 'FOUL' ? grupoDe(l, x) : [x]).forEach(y => y.void = true); });
      if (mal) { logAviso = { txt: 'No se puede borrar. ' + mal, mal: true }; return pintarLog(); }
      volverALista('✓ Jugada borrada');
    }, true);
  },
  'log-tl'(d) { // lanzar los tiros libres que quedaron sin anotar
    const f = S.events.find(x => x.id == d.id), ya = tirosDe(f.id)[0];
    cerrar('#log'); tab = 'match'; modo = { k: 'tl', g: f.id, n: f.tiros, rival: 1 - f.t, t: ya?.t, p: ya?.p }; save(); render();
  },
  'ed-no'() { volverALista(); },
  'ed-r'(d) { ed.d.type = d.v; pintarLog(); },
  'ed-p'(d) { ed.d.t = +d.t; ed.d.p = d.p; if (d.p == 'coach') { ed.d.v = 'T'; ed.d.tiros = 1; delete ed.d.ataque; } pintarLog(); },
  'ed-tipo'(d) { ed.d.v = d.v; ed.d.tiros = +d.n; if (d.ataque) ed.d.ataque = true; else delete ed.d.ataque; pintarLog(); },
  'ed-sale'(d) { ed.d.v = d.p; pintarLog(); },
  'ed-entra'(d) { ed.d.p = d.p; pintarLog(); },
  'ed-t'(d) { ed.d.t = +d.t; pintarLog(); },
  'ed-per'(d) { ed.d.per = +d.v; pintarLog(); },
  'ed-pista'(d, ev) { const [x, y] = puntoEn('#ed-lienzo', ev); Object.assign(ed.d, { x, y }); pintarLog(); },
  'ed-ok'() {
    const d = ed.d, e0 = S.events.find(x => x.id == ed.id), no = txt => { logAviso = { txt, mal: true }; pintarLog(); };
    let clk = e0.clk;
    if (+ed.min != +ed.min0 || +ed.seg != +ed.seg0) {
      if (ed.min === '' || ed.seg === '' || +ed.seg > 59) return no('Escribe bien el tiempo: minutos y segundos (de 0 a 59).');
      clk = (+ed.min * 60 + +ed.seg) * 1000;
    }
    if ((clk != e0.clk || d.per != e0.per) && clk > perMs(d.per)) return no(`En ${perName(d.per)} no pueden quedar más de ${reloj(perMs(d.per))}.`);
    if (d.type == 'PT' || d.type == 'MISS') d.v = valorEd(d);
    const mal = intentar(l => {
      const e = l.find(x => x.id == ed.id), g = grupoDe(l, e);
      if (esLibre(e)) g.forEach(x => { x.t = d.t; x.p = d.p; }); // toda la tanda la tira el mismo
      ['type', 't', 'p', 'v', 'x', 'y', 'tiros'].forEach(k => { if (d[k] !== undefined) e[k] = d[k]; });
      if (d.ataque) e.ataque = true; else delete e.ataque;
      return clk != e0.clk || d.per != e0.per ? recolocar(l, g, d.per, clk) : l;
    });
    if (mal) return no('No se ha guardado. ' + mal);
    const st = e0.type == 'FOUL' && d.p != 'coach' && derive()[d.t].st[d.p], out = st && fouledOut(st);
    volverALista('✓ Jugada corregida' + (out ? `. ⛔ ${num(d.t, d.p)} de ${tname(d.t)}: ${out}` : ''));
  },
});
document.addEventListener('input', e => { const k = e.target.dataset.ed; if (k && ed) ed[k] = e.target.value = e.target.value.replace(/\D/g, ''); });

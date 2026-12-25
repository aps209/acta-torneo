// Genera el acta en PDF (A4 vertical) con jsPDF + autotable, sin conexión.
'use strict';
const ActaPDF = (() => {
  // Las fuentes estándar del PDF solo cubren Latin-1: se simplifica lo demás (ș → s, comillas, emojis…).
  const EXTRA = { 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i', 'œ': 'oe', 'Œ': 'OE', '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '€': 'EUR', '•': '·' };
  const tx = s => [...String(s ?? '').normalize('NFC')].map(c => {
    if (c === '\n' || (c >= ' ' && c <= 'ÿ' && !(c >= '\x7f' && c < '\xa0'))) return c;
    if (EXTRA[c]) return EXTRA[c];
    const b = c.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return b && [...b].every(x => x >= ' ' && x <= 'ÿ') ? b : /\p{L}/u.test(c) ? '?' : '';
  }).join('');
  const fecha = f => /^\d{4}-\d\d-\d\d$/.test(f) ? f.split('-').reverse().join('/') : f || '';
  const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '') || 'equipo';
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const MARCA = [100, 27, 36], GRIS = [100, 116, 139], NEGRO = [15, 23, 42], LINEA = [203, 213, 225];

  function crear(S, D) {
    const doc = new jspdf.jsPDF({ unit: 'mm', format: 'a4' }), W = 210, H = 297, M = 12, CW = W - 2 * M;
    const letra = (size, bold, color = NEGRO) => doc.setFont('helvetica', bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...color);
    const ajustar = (s, w, size, min) => { // reduce la letra y, si aún no cabe, recorta
      s = tx(s); doc.setFontSize(size);
      while (doc.getTextWidth(s) > w && size > min) doc.setFontSize(size -= .5);
      if (doc.getTextWidth(s) > w) { while (s && doc.getTextWidth(s + '...') > w) s = s.slice(0, -1); s += '...'; }
      return s;
    };
    const nombre = n => { doc.setFont('helvetica', 'normal'); const content = ajustar(n, 51, 8, 6); return { content, styles: { fontSize: doc.getFontSize() } }; }; // siempre en una línea
    const base = { theme: 'grid', margin: { left: M, right: M, top: M, bottom: 14 }, styles: { font: 'helvetica', fontSize: 8, cellPadding: { top: .95, bottom: .95, left: 1.5, right: 1.5 }, lineColor: LINEA, lineWidth: .15, textColor: NEGRO, halign: 'center', valign: 'middle' } };
    const ps = Array.from({ length: Math.max(4, S.period) }, (_, i) => i + 1);

    // Cabecera
    doc.setFillColor(...MARCA).rect(0, 0, W, 19, 'F');
    letra(15, true, [255, 255, 255]);
    const fase = tx(S.fase);
    doc.text(ajustar(S.torneo || 'Acta de partido', fase ? CW * .62 : CW, 15, 9), M, 9);
    if (fase) { letra(11, true, [255, 255, 255]); doc.text(ajustar(fase, CW * .35, 11, 7), W - M, 9, { align: 'right' }); }
    letra(8, false, [235, 215, 220]);
    doc.text('ACTA DE BALONCESTO' + (S.locked ? '' : ' - PROVISIONAL (partido sin finalizar)'), M, 14.5);
    let y = 24;
    const meta = [['Fecha', fecha(S.fecha)], ['Pista', S.pista], ['Árbitros', S.arbitros], ['Mesa', S.mesa]].filter(x => x[1]).map(x => x[0] + ': ' + tx(x[1])).join('   ·   ');
    if (meta) { letra(8.5, false, GRIS); const l = doc.splitTextToSize(meta, CW); doc.text(l, M, y); y += l.length * 3.8; }

    // Marcador
    y += 7;
    const mitad = W / 2;
    [0, 1].forEach(t => {
      const n = S.teams[t].name, x = t ? W - M : M, al = t ? 'right' : 'left';
      doc.setFillColor(...rgb(S.teams[t].color)).setDrawColor(...LINEA).setLineWidth(.2).rect(t ? W - M - 2.5 : M, y - 7, 2.5, 11, 'FD');
      letra(14, true); doc.text(ajustar(n, 56, 14, 8), x + (t ? -5 : 5), y - 1, { align: al });
      letra(7.5, false, GRIS); doc.text(t ? 'VISITANTE' : 'LOCAL', x + (t ? -5 : 5), y + 3.5, { align: al });
      letra(26, true, MARCA); doc.text(String(D[t].score), mitad + (t ? 6 : -6), y + 2, { align: t ? 'left' : 'right' });
    });
    letra(16, true, GRIS); doc.text('-', mitad, y + .5, { align: 'center' });
    y += 8;

    // Parciales
    const suma = o => Object.values(o).reduce((a, b) => a + b, 0), fila = t => Object.values(D[t].st), pn = p => p > 4 ? 'PR' + (p - 4) : 'Q' + p;
    const par = (t, a, b) => fila(t).reduce((x, s) => x + s[a], 0) + '/' + fila(t).reduce((x, s) => x + s[b], 0), tls = t => par(t, 'ftm', 'fta');
    doc.autoTable({ ...base, startY: y,
      head: [['Parciales', ...ps.map(pn), 'Total', 'Faltas', 'TL']],
      body: [...[0, 1].map(t => [tx(S.teams[t].name), ...ps.map(p => D[t].per[p] || 0), { content: D[t].score, styles: { fontStyle: 'bold' } }, suma(D[t].fper), tls(t)]),
        [{ content: 'Faltas por periodo (local / visitante)', styles: { textColor: GRIS } }, ...ps.map(p => ({ content: `${D[0].fper[p] || 0} / ${D[1].fper[p] || 0}`, styles: { textColor: GRIS } })), '', '', '']],
      headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' }, columnStyles: { 0: { halign: 'left', cellWidth: 58 } } });
    y = doc.lastAutoTable.finalY + 5;

    // Equipos
    [0, 1].forEach(t => {
      const d = D[t], tm = S.teams[t], alto = 6 + (d.R.length + 2) * 5.1 + 6;
      if (y + alto > H - 14) { doc.addPage(); y = M + 2; }
      const color = rgb(tm.color), tinta = (color[0] * 299 + color[1] * 587 + color[2] * 114) / 1000 > 160 ? NEGRO : [255, 255, 255];
      doc.autoTable({ ...base, startY: y, showFoot: 'lastPage',
        head: [[{ content: 'Nº' }, { content: tx(tm.name), styles: { halign: 'left' } }, 'PTS', '2P', '3P', 'TL', { content: 'Faltas', colSpan: 5 }]],
        body: d.R.map(p => { const s = d.st[p.id]; return [{ content: p.n, styles: { fontStyle: 'bold' } }, nombre(p.name.trim() || 'Jugador ' + p.n), { content: s.pts, styles: { fontStyle: 'bold' } }, `${s.p2}/${s.p2a}`, `${s.p3}/${s.p3a}`, `${s.ftm}/${s.fta}`, ...[0, 1, 2, 3, 4].map(i => s.seq[i] ? `${codigo(s.seq[i])} ${pn(s.seq[i].per)}` : '')]; }),
        foot: [['', 'Total', d.score, par(t, 'p2', 'p2a'), par(t, 'p3', 'p3a'), tls(t), { content: suma(d.fper) + (suma(d.fper) == 1 ? ' falta' : ' faltas'), colSpan: 5 }]],
        headStyles: { fillColor: color, textColor: tinta, fontStyle: 'bold' }, footStyles: { fillColor: [241, 245, 249], textColor: NEGRO, fontStyle: 'bold' },
        columnStyles: { 0: { cellWidth: 11 }, 1: { halign: 'left' }, 2: { cellWidth: 12 }, 3: { cellWidth: 14 }, 4: { cellWidth: 14 }, 5: { cellWidth: 14 }, ...Object.fromEntries([6, 7, 8, 9, 10].map(i => [i, { cellWidth: 13, fontSize: 7 }])) },
        didParseCell: c => { if (c.section == 'foot' && c.column.index == 1) c.cell.styles.halign = 'left'; } });
      y = doc.lastAutoTable.finalY + 4;
      letra(8, false, GRIS);
      const l = doc.splitTextToSize([`Entrenador: ${tx(tm.coach) || '-'}`, `Técnicas al banquillo: ${d.coach.map(e => pn(e.per)).join(', ') || 'ninguna'}`, `Tiempos muertos: ${d.toList.join(', ') || 'ninguno'}`].join('   ·   '), CW);
      doc.text(l, M, y); y += l.length * 3.6 + 4;
    });

    // Observaciones
    if (S.obs.trim()) {
      doc.autoTable({ ...base, startY: y, head: [['Observaciones']], body: [[tx(S.obs.trim())]], styles: { ...base.styles, halign: 'left' }, headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85] } });
      y = doc.lastAutoTable.finalY + 5;
    }

    // Leyenda y pie
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i); letra(6.5, false, GRIS);
      doc.text('P personal · PA en ataque · T técnica · U antideportiva (el número son los tiros concedidos) · 2P, 3P y TL: anotados/intentados · Q cuarto · PR prórroga', M, H - 7);
      doc.text(`${i} / ${n}`, W - M, H - 7, { align: 'right' });
    }
    return doc;
  }

  function archivo(S, D) {
    const nombre = `acta_${slug(S.teams[0].name)}_vs_${slug(S.teams[1].name)}_${S.fecha || 'sin-fecha'}.pdf`;
    return new File([crear(S, D).output('blob')], nombre, { type: 'application/pdf' });
  }
  function guardar(f) {
    const a = document.createElement('a'), u = URL.createObjectURL(f);
    a.href = u; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  return { archivo, guardar, fecha };
})();

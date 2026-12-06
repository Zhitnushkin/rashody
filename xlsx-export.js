/* Fills the report template (Отчёт / Сводка) with one project's data.
   Works in the browser (window.buildReport) and in Node (module.exports). */
(function (root) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const serial = iso => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d) / 864e5 + 25569; };
  const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;

  // value: {n:number} | {s:string} | {b:bool} | {e:true} (empty / formula returning "")
  function setCell(rowXml, ref, val) {
    const re = new RegExp('<c r="' + ref + '"((?: s="\\d+")?)[^>]*?(?:/>|>([\\s\\S]*?)</c>)');
    return rowXml.replace(re, (m, s, inner) => {
      const f = ((inner || '').match(/<f>[\s\S]*?<\/f>/) || [''])[0];
      const open = '<c r="' + ref + '"' + s;
      if (val.n != null) return open + '>' + f + '<v>' + val.n + '</v></c>';
      if (val.b != null) return open + ' t="b">' + f + '<v>' + (val.b ? 1 : 0) + '</v></c>';
      if (val.s != null && val.s !== '') {
        return f ? open + ' t="str">' + f + '<v>' + esc(val.s) + '</v></c>'
                 : open + ' t="inlineStr"><is><t xml:space="preserve">' + esc(val.s) + '</t></is></c>';
      }
      return f ? open + ' t="str">' + f + '<v></v></c>' : open + '></c>';
    });
  }
  function editSheet(xml, edits) {
    return xml.replace(/<row r="(\d+)"[\s\S]*?<\/row>/g, (row, r) => {
      const e = edits[r]; if (!e) return row;
      for (const col in e) row = setCell(row, col + r, e[col]);
      return row;
    });
  }

  async function buildReport(parts, p, JSZip, today) {
    const R = {}, S = {};
    const put = (map, r, c, v) => ((map[r] = map[r] || {})[c] = v);
    const T = v => (v ? { s: v } : { e: true });
    const N = v => (v == null ? { e: true } : { n: v });
    const tax = 0.12;

    put(R, 2, 'C', T(p.name)); put(R, 2, 'F', { n: serial(today) }); put(R, 2, 'I', T(p.resp || ''));

    const ex = [...(p.expenses || [])].sort((a, b) => (a.date + (a.t || 0)).localeCompare(b.date + (b.t || 0)) || (a.t || 0) - (b.t || 0));
    let sumF = 0, sumI = 0, sumJ = 0, withRc = 0, noRc = 0;
    const cats = (p.cats || []).filter(Boolean).slice(0, 20);
    const byCat = {}, byCatRc = {}, byDay = {};
    ex.slice(0, 989).forEach((x, i) => {
      const r = 12 + i, q = num(x.qty), pr = num(x.price), h = num(x.hours), hr = num(x.rate);
      const k = q == null ? 1 : q;
      const F = pr != null ? k * pr : null, I = (h != null && hr != null) ? k * h * hr : null;
      const J = (pr != null || hr != null) ? (F || 0) + (I || 0) : null;
      const comment = [x.comment, x.party ? 'Контрагент: ' + x.party : ''].filter(Boolean).join('; ');
      Object.assign((R[r] = {}), {
        B: T(x.title), C: x.date ? { n: serial(x.date) } : { e: true }, D: N(q), E: N(pr),
        F: N(F), G: N(h), H: N(hr), I: N(I), J: N(J), K: { b: !!x.receipt }, L: T(x.cat), M: T(comment)
      });
      sumF += F || 0; sumI += I || 0; sumJ += J || 0;
      if (x.receipt) withRc += J || 0; else if (x.title || pr != null) noRc++;
      if (x.cat && cats.includes(x.cat)) { byCat[x.cat] = (byCat[x.cat] || 0) + (J || 0); if (x.receipt) byCatRc[x.cat] = (byCatRc[x.cat] || 0) + (J || 0); }
      if (x.date) byDay[x.date] = (byDay[x.date] || 0) + (J || 0);
    });
    const inc = [...(p.incomes || [])].sort((a, b) => a.date.localeCompare(b.date));
    let sumP = 0;
    inc.slice(0, 989).forEach((x, i) => {
      const r = 12 + i; R[r] = R[r] || {};
      Object.assign(R[r], { O: x.date ? { n: serial(x.date) } : { e: true }, P: N(num(x.amount)), Q: T(x.comment) });
      sumP += num(x.amount) || 0;
    });
    put(R, 11, 'F', { n: sumF }); put(R, 11, 'I', { n: sumI }); put(R, 11, 'J', { n: sumJ }); put(R, 11, 'P', { n: sumP });
    const rest = sumP - sumJ;
    Object.assign(R[5] = {}, { B: { n: sumP }, C: { n: sumJ }, D: { n: rest }, E: { n: sumP ? sumJ / sumP : 0 },
      F: { n: withRc }, G: { n: sumJ - withRc }, H: { n: rest / (1 - tax) }, I: { n: noRc } });

    // Сводка: categories B4:B23, sums, by-day H4:I73
    let cSum = 0, eSum = 0, dSum = 0;
    for (let i = 0; i < 20; i++) {
      const r = 4 + i, c = cats[i];
      if (c) {
        const C = byCat[c] || 0, E = byCatRc[c] || 0;
        cSum += C; eSum += E;
        Object.assign(S[r] = {}, { B: { s: c }, C: { n: C }, D: sumJ ? { n: C / sumJ } : { e: true }, E: { n: E }, F: { n: C - E } });
        dSum += sumJ ? C / sumJ : 0;
      } else Object.assign(S[r] = {}, { B: { e: true }, C: { e: true }, D: { e: true }, E: { e: true }, F: { e: true } });
    }
    const C24 = sumJ - cSum, E24 = withRc - eSum;
    Object.assign(S[24] = {}, { C: { n: C24 }, D: { n: sumJ ? C24 / sumJ : 0 }, E: { n: E24 }, F: { n: C24 - E24 } });
    Object.assign(S[25] = {}, { C: { n: sumJ }, D: { n: dSum + (sumJ ? C24 / sumJ : 0) }, E: { n: withRc }, F: { n: sumJ - withRc } });
    const days = Object.keys(byDay).sort();
    for (let i = 0; i < 70; i++) {
      const r = 4 + i, d = days[i]; S[r] = S[r] || {};
      S[r].H = d ? { n: serial(d) } : { e: true }; S[r].I = d ? { n: byDay[d] } : { e: true };
    }

    const zip = new JSZip();
    for (const path in parts) {
      let x = parts[path];
      if (path === 'xl/worksheets/sheet1.xml') x = editSheet(x, R);
      if (path === 'xl/worksheets/sheet4.xml') x = editSheet(x, S);
      zip.file(path, x);
    }
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 },
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  root.buildReport = buildReport;
  if (typeof module !== 'undefined') module.exports = { buildReport };
})(typeof window !== 'undefined' ? window : globalThis);

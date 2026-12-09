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

  const TAXES = ['СЗ 6%', 'ИП 9%', 'ИП 10%', 'ИП 11%', 'ИП 12%', 'ИП 9% + НДС 5%', 'ИП 10% + НДС 5%', 'ИП 11% + НДС 5%', 'ИП 12% + НДС 5%', 'ООО 22%'];
  const taxRate = t => { const m = /(\d+)%/.exec(t || ''); return m ? +m[1] / 100 : null; };
  const grossOf = (net, t) => /ООО/.test(t || '') ? net * (1 + (taxRate(t) || 0)) : net / (1 - (taxRate(t) || 0)) * (/НДС/.test(t || '') ? 1.05 : 1);
  const AHCH = [['Стол складной Big (183x76)',1,350],['Рейл',1,600],['Скатерть черная',1,100],['Стул пластик',1,100],['Стул мягкий',1,300],['Рация',1,200],['Пилот',1,100],['Катушка 25 м',1,300],['Отпариватель MIE Deluxe',1,1500],['Колонка Bluetooth + Aux',1,1000],['Тепловая пушка 3 кВт',1,350],['Свет в палатку',1,250],['Рейл',1,600],['Холодильник',1,2000],['Микроволновая печь',1,500]];
  root.AHCH = AHCH; root.TAXES = TAXES; root.taxRate = taxRate; root.grossOf = grossOf;

  async function buildReport(parts, p, JSZip, today) {
    const R = {}, S = {};
    const put = (map, r, c, v) => ((map[r] = map[r] || {})[c] = v);
    const T = v => (v ? { s: v } : { e: true });
    const N = v => (v == null ? { e: true } : { n: v });
    const tax = 0.12;

    put(R, 2, 'C', T(p.name)); put(R, 2, 'F', { n: serial(today) }); put(R, 2, 'I', T(p.resp || ''));

    // АХЧ: items to sheet АХЧ rows 5+, total goes to Отчёт as one line «Аренда АХЧ»
    const A = {}; let aQty = 0, aSum = 0;
    const items = (p.ahch || []).filter(x => x.name);
    const lastRow = Math.max(19, 4 + items.length);
    for (let r = 5; r <= Math.min(lastRow, 1000); r++) {
      const x = items[r - 5];
      if (x) {
        const c = num(x.periods), d = num(x.price), e = num(x.qty), f = (c || 0) * (d || 0) * (e || 0);
        A[r] = { B: { s: x.name }, C: N(c), D: N(d), E: N(e), F: { n: f } }; aQty += e || 0; aSum += f;
      } else A[r] = { B: { e: true }, C: { e: true }, D: { e: true }, E: { e: true }, F: { e: true } };
    }
    A[4] = { E: { n: aQty }, F: { n: aSum } };
    const ahchLine = aSum > 0 ? [{ title: 'Аренда АХЧ', date: today, qty: 1, price: aSum, cat: 'Аренда АХЧ', receipt: false, t: Infinity }] : [];
    const ex = [...(p.expenses || [])].sort((a, b) => (a.date + (a.t || 0)).localeCompare(b.date + (b.t || 0)) || (a.t || 0) - (b.t || 0)).concat(ahchLine);
    let sumF = 0, sumI = 0, sumJ = 0, withRc = 0, noRc = 0;
    let cats = (p.cats || []).filter(Boolean).slice(0, 20);
    if (ahchLine.length && !cats.includes('Аренда АХЧ') && cats.length < 20) cats = cats.concat('Аренда АХЧ');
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

    // Безнал: rows from 5; Сводка K4:N25 by department, K29:N40 by tax type (row 38 ООО, 39 not chosen, 40 total)
    const B = {}, TAXES = root.TAXES;
    const cl = [...(p.cashless || [])].sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.t || 0) - (b.t || 0));
    let bNet = 0, bGross = 0; const dep = [], depNet = {}, depGross = {}, txNet = {}, txGross = {};
    cl.slice(0, 996).forEach((x, i) => {
      const r = 5 + i, net = num(x.net), rate = taxRate(x.tax), gross = net == null ? null : grossOf(net, x.tax);
      B[r] = { B: T(x.dept), C: N(net), D: rate == null ? { e: true } : { n: rate }, E: N(gross), F: T(x.tax), G: T(x.link), H: T(x.phone), I: T(x.note) };
      bNet += net || 0; bGross += gross || 0;
      if (x.dept) { if (!(x.dept in depNet)) { dep.push(x.dept); depNet[x.dept] = 0; depGross[x.dept] = 0 } depNet[x.dept] += net || 0; depGross[x.dept] += gross || 0 }
      if (x.tax) { txNet[x.tax] = (txNet[x.tax] || 0) + (net || 0); txGross[x.tax] = (txGross[x.tax] || 0) + (gross || 0) }
    });
    B[4] = { C: { n: bNet }, E: { n: bGross } };
    let dN = 0, dG = 0, share = 0;
    for (let i = 0; i < 20; i++) {
      const r = 4 + i, d = dep[i]; S[r] = S[r] || {};
      if (d) { dN += depNet[d]; dG += depGross[d]; const sh = bGross ? depGross[d] / bGross : null; share += sh || 0;
        Object.assign(S[r], { K: { s: d }, L: { n: depNet[d] }, M: { n: depGross[d] }, N: sh == null ? { e: true } : { n: sh } }) }
      else Object.assign(S[r], { K: { e: true }, L: { e: true }, M: { e: true }, N: { e: true } });
    }
    const n24 = bGross ? (bGross - dG) / bGross : 0;
    Object.assign(S[24], { L: { n: bNet - dN }, M: { n: bGross - dG }, N: { n: n24 } });
    Object.assign(S[25], { L: { n: bNet }, M: { n: bGross }, N: { n: share + n24 } });
    let tN = 0, tG = 0;
    TAXES.forEach((t, i) => { const r = 29 + i, a = txNet[t] || 0, g = txGross[t] || 0; tN += a; tG += g;
      S[r] = Object.assign(S[r] || {}, { L: { n: a }, M: { n: g }, N: { n: g - a } }) });
    S[39] = Object.assign(S[39] || {}, { L: { n: bNet - tN }, M: { n: bGross - tG }, N: { n: (bGross - tG) - (bNet - tN) } });
    S[40] = Object.assign(S[40] || {}, { L: { n: bNet }, M: { n: bGross }, N: { n: bGross - bNet } });

    const zip = new JSZip();
    for (const path in parts) {
      let x = parts[path];
      if (path === 'xl/worksheets/sheet1.xml') x = editSheet(x, R);
      if (path === 'xl/worksheets/sheet4.xml') x = editSheet(x, S);
      if (path === 'xl/worksheets/sheet3.xml') x = editSheet(x, B);
      if (path === 'xl/worksheets/sheet2.xml') x = editSheet(x, A);
      zip.file(path, x);
    }
    return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 6 },
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  root.buildReport = buildReport;
  if (typeof module !== 'undefined') module.exports = { buildReport, TAXES, grossOf };
})(typeof window !== 'undefined' ? window : globalThis);

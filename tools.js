/* HomeWatt tools — quiz, compare, generation chart, savings tracker, panels visualizer, share card.
   Plain JS, no libraries. Every figure is an estimate and is labelled as one on the page.
   Sources: PVGIS 5.3 (EU JRC) monthly profile; Ofgem price cap Oct-Dec 2026; DESNZ/MCS medians. */
(function () {
'use strict';
function $(s, r) { return (r || document).querySelector(s); }
function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
function money(n) { return '\u00A3' + Math.round(n).toLocaleString('en-GB'); }
function fmt(n) { return Math.round(n).toLocaleString('en-GB'); }
function on(el, ev, fn) { if (el) el.addEventListener(ev, fn); }

var REGION_YIELD = { south: 1000, southwest: 1020, midlands: 920, north: 850, scotland: 780 };
var REGION_LABEL = { south: 'London & South East', southwest: 'South West', midlands: 'Midlands & Wales', north: 'North of England', scotland: 'Scotland' };
var REGION_COST = { south: 1.12, southwest: 1.00, midlands: 0.97, north: 0.95, scotland: 0.98 };
/* Monthly generation per kWp (kWh), PVGIS 5.3, south-facing, 35 deg tilt, 14% system losses,
   central England. Total 982 kWh/kWp/year. July makes ~3.5x December. */
var MONTHLY_KWP = [38, 53, 87, 111, 121, 121, 122, 108, 84, 57, 45, 35];
var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var MONTHLY_TOTAL = 0; MONTHLY_KWP.forEach(function (v) { MONTHLY_TOTAL += v; });
var PANEL_W = 0.44; /* kW per panel — same as the homepage calculator */

/* ---------- monthly generation bar chart (SVG, no library) ---------- */
function genChartSVG(kwp, annualKwh) {
  var W = 720, H = 250, padL = 8, padB = 28, padT = 14, padR = 8;
  var vals = MONTHLY_KWP.map(function (v) { return annualKwh * v / MONTHLY_TOTAL; });
  var max = Math.max.apply(null, vals);
  var bw = (W - padL - padR) / 12, out = '';
  vals.forEach(function (v, i) {
    var h = (H - padB - padT) * (v / max), x = padL + i * bw + 3, y = H - padB - h;
    out += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw - 6).toFixed(1) +
      '" height="' + Math.max(h, 2).toFixed(1) + '" rx="3" fill="' + (i >= 4 && i <= 7 ? '#ffb400' : '#0e7a4d') + '">' +
      '<title>' + MONTHS[i] + ': ' + Math.round(v) + ' kWh</title></rect>';
    out += '<text x="' + (x + bw / 2 - 3).toFixed(1) + '" y="' + (H - 8) + '" font-size="11" fill="#5c6d64" text-anchor="middle">' + MONTHS[i] + '</text>';
    if (i === 6 || i === 11) {
      out += '<text x="' + (x + bw / 2 - 3).toFixed(1) + '" y="' + (y - 6).toFixed(1) + '" font-size="11" font-weight="700" fill="#0a1f17" text-anchor="middle">' + Math.round(v) + ' kWh</text>';
    }
  });
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" style="width:100%;height:auto;display:block" aria-label="Monthly solar generation: July about ' +
    Math.round(vals[6]) + ' kWh, December about ' + Math.round(vals[11]) + ' kWh, for a ' + kwp.toFixed(1) + ' kWp system">' + out + '</svg>';
}
function renderGenInto(box, kwp, regionKey) {
  if (!box) return;
  var annual = kwp * REGION_YIELD[regionKey || 'midlands'];
  box.innerHTML = genChartSVG(kwp, annual) +
    '<p class="gen-total">A ' + kwp.toFixed(1) + ' kWp system in the ' + REGION_LABEL[regionKey || 'midlands'] +
    ' makes about <strong>' + fmt(annual) + ' kWh a year</strong> — July about ' + fmt(annual * MONTHLY_KWP[6] / MONTHLY_TOTAL) +
    ' kWh, December about ' + fmt(annual * MONTHLY_KWP[11] / MONTHLY_TOTAL) + ' kWh. Estimates only.</p>';
}

/* ---------- homepage: share card + mini generation chart after a calculator result ---------- */
function shareCardHTML(d) {
  var place = d.postcode ? d.postcode.toUpperCase() : d.region;
  var text = 'My HomeWatt estimate: ' + d.kw.toFixed(1) + 'kW solar (' + d.panels + ' panels) in ' + place +
    ' \u2014 ' + money(d.costMid * 0.88) + '\u2013' + money(d.costMid * 1.12) + ' installed, saving about ' + money(d.saving) +
    '/year, payback ~' + d.payback.toFixed(1) + ' years. homewatt.tech';
  var url = 'https://homewatt.tech/';
  return '<div class="share-card" id="shareCard"><p class="share-label">Share my estimate</p>' +
    '<div class="share-nums"><div><b>' + d.kw.toFixed(1) + ' kW</b><span>' + d.panels + ' panels</span></div>' +
    '<div><b>' + money(d.costMid * 0.88) + '\u2013' + money(d.costMid * 1.12) + '</b><span>estimated cost</span></div>' +
    '<div><b>' + money(d.saving) + ' / yr</b><span>estimated saving</span></div>' +
    '<div><b>~' + d.payback.toFixed(1) + ' yrs</b><span>payback (typical 10\u201313)</span></div></div>' +
    '<p class="share-place">' + place + ' \u00B7 homewatt.tech</p>' +
    '<div class="share-btns"><button type="button" class="btn" data-share="native">Share\u2026</button>' +
    '<a class="btn copy" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(text) + '">WhatsApp</a>' +
    '<a class="btn copy" target="_blank" rel="noopener" href="https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url) + '&quote=' + encodeURIComponent(text) + '">Facebook</a>' +
    '<button type="button" class="btn copy" data-share="copy">Copy link</button></div>' +
    '<p class="form-msg" role="status"></p>' +
    '<p class="small">Only your own calculator numbers \u2014 nothing invented, nothing tracked.</p></div>';
}
function initHomepageExtras() {
  var resultEl = $('#result');
  if (!resultEl) return;
  var box = document.createElement('div');
  box.id = 'estimateExtras';
  resultEl.parentNode.insertBefore(box, resultEl.nextSibling);
  document.addEventListener('hw:estimate', function (e) {
    var d = e.detail;
    box.innerHTML = shareCardHTML(d) +
      '<div class="gen-mini"><p class="gen-label">Your generation through the year</p><div class="gen-chart"></div>' +
      '<p class="small">Monthly shape from PVGIS (EU Joint Research Centre), south-facing, 35\u00B0 tilt. Estimates only \u2014 ' +
      '<a href="/tools/generation/">see the full monthly chart</a>.</p></div>';
    renderGenInto($('.gen-chart', box), d.kw, regionKeyOf(d.region));
    var msg = $('.form-msg', box);
    on($('[data-share="native"]', box), 'click', function () {
      var txt = 'My HomeWatt estimate: ' + d.kw.toFixed(1) + 'kW solar in ' + (d.postcode ? d.postcode.toUpperCase() : d.region) +
        ' \u2014 saving about ' + money(d.saving) + '/year. homewatt.tech';
      if (navigator.share) { navigator.share({ title: 'My HomeWatt estimate', text: txt, url: 'https://homewatt.tech/' }).catch(function () {}); }
      else if (navigator.clipboard) { navigator.clipboard.writeText(txt + ' https://homewatt.tech/').then(function () { msg.textContent = 'Copied \u2014 paste it anywhere.'; }); }
      else { msg.textContent = 'Copy this: ' + txt; }
    });
    on($('[data-share="copy"]', box), 'click', function () {
      var link = 'https://homewatt.tech/';
      if (navigator.clipboard) { navigator.clipboard.writeText(link).then(function () { msg.textContent = 'Link copied.'; }); }
      else { msg.textContent = 'Link: ' + link; }
    });
  });
  /* quiz prefill: the quiz saves answers, the homepage calculator picks them up */
  try {
    var raw = sessionStorage.getItem('hw-quiz');
    if (raw) {
      sessionStorage.removeItem('hw-quiz');
      var q = JSON.parse(raw);
      var bill = $('#bill'), region = $('#region'), roof = $('#roof'), pc = $('#postcode');
      if (bill && q.bill) { bill.value = q.bill; }
      if (region && q.region) { region.value = q.region; }
      if (roof && q.roof) { roof.value = q.roof; }
      if (pc && q.postcode) { pc.value = q.postcode; }
      if (typeof window.calculate === 'function') { window.calculate(); }
      var calc = $('.calc');
      if (calc) { setTimeout(function () { calc.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 150); }
      var note = $('#result');
      if (note) {
        var n = document.createElement('p');
        n.className = 'quiz-note';
        n.textContent = 'Prefilled from your quiz answers \u2014 change anything and the numbers update.';
        note.parentNode.insertBefore(n, note);
      }
    }
  } catch (err) {}
  /* First load: the calculator already ran once before this listener existed,
     so re-run it now — the share card + mini chart render on first view. */
  if (typeof window.calculate === 'function') { window.calculate(); }
}
function regionKeyOf(label) {
  var k; for (k in REGION_LABEL) { if (REGION_LABEL[k] === label) return k; }
  return 'midlands';
}

/* ---------- quiz: "Is solar worth it for my roof?" ---------- */
function initQuiz() {
  var root = $('#quiz');
  if (!root) return;
  var steps = $all('.quiz-step', root), idx = 0;
  var answers = {};
  var verdictBox = $('#quizVerdict');
  function show(i) {
    idx = i;
    steps.forEach(function (s, n) { s.hidden = n !== i; });
    var prog = $('#quizProgress');
    if (prog) prog.textContent = 'Question ' + (i + 1) + ' of ' + steps.length;
    var bar = $('#quizBarFill');
    if (bar) bar.style.width = Math.round(((i) / steps.length) * 100) + '%';
    var first = steps[i].querySelector('input,select,button');
    if (first) first.focus();
  }
  $all('.quiz-next', root).forEach(function (btn) {
    on(btn, 'click', function () {
      var step = steps[idx];
      var picked = step.querySelector('input:checked') || step.querySelector('select');
      if (!picked) return;
      answers[step.dataset.q] = picked.value;
      if (step.dataset.q === 'postcode') { answers.postcode = ($('#quizPostcode') || {}).value || ''; }
      if (idx < steps.length - 1) show(idx + 1); else finish();
    });
  });
  $all('.quiz-back', root).forEach(function (btn) {
    on(btn, 'click', function () { if (idx > 0) show(idx - 1); });
  });
  function finish() {
    var dir = parseFloat(answers.direction || '1');
    var shade = answers.shading || 'none';
    var bill = parseInt(answers.bill || '80', 10);
    var score = (dir === 1 ? 2 : dir === 0.95 ? 1 : dir === 0.85 ? 0 : -2) +
      (shade === 'none' ? 2 : shade === 'some' ? 0 : -2) +
      (bill >= 150 ? 2 : bill >= 100 ? 1 : bill >= 60 ? 0 : -1);
    var verdict, reason;
    if (score >= 3) {
      verdict = 'Yes \u2014 solar looks good for your roof';
      reason = 'A ' + (dir === 1 ? 'south-facing' : dir === 0.95 ? 'south-east or south-west' : 'east or west') +
        ' roof with ' + (shade === 'none' ? 'no shade' : 'only some shade') + ' and a \u00A3' + bill +
        ' monthly bill means there is plenty of sunshine to catch and plenty of bill to cut.';
    } else if (score >= 0) {
      verdict = 'Maybe \u2014 worth a closer look';
      if (dir === 0.6) reason = 'A north-facing roof makes about 40% less than a south-facing one, so the numbers are tighter \u2014 but panels on an east or west slope, or a bigger system, can still pay.';
      else if (shade === 'heavy') reason = 'Heavy shading is the main problem: shaded panels produce far less, and it is the one thing a quote cannot fix \u2014 an installer survey will tell you how much of the roof is actually usable.';
      else if (bill < 60) reason = 'Your bill is low, so the yearly saving is smaller and payback is longer \u2014 solar still works, it just takes more years to pay for itself.';
      else reason = 'Nothing rules solar out, but one factor holds the numbers back \u2014 run them through the calculator to see exactly where you stand.';
    } else {
      verdict = 'Probably not yet';
      if (dir === 0.6 && shade === 'heavy') reason = 'A north-facing roof plus heavy shade is the hardest combination \u2014 generation would be low and payback very long. A survey could still find a usable slope, but do not buy on a cold call.';
      else if (shade === 'heavy') reason = 'Heavy shade cuts generation sharply, and no panel or battery fixes shade. Get a survey before spending anything.';
      else reason = 'With a north-facing roof and a low bill, the saving would be small and the payback long \u2014 better to check the numbers than to guess.';
    }
    var roofVal = (dir === 1 ? '1' : dir === 0.95 ? '0.95' : dir === 0.85 ? '0.85' : '0.6');
    var payload = { bill: bill, region: answers.region || 'midlands', roof: roofVal, postcode: answers.postcode || '' };
    steps.forEach(function (s) { s.hidden = true; });
    var prog = $('#quizProgress'); if (prog) prog.textContent = 'Your verdict';
    var bar = $('#quizBarFill'); if (bar) bar.style.width = '100%';
    verdictBox.hidden = false;
    verdictBox.innerHTML = '<p class="verdict-label">Your verdict</p><h3>' + verdict + '</h3><p>' + reason + '</p>' +
      '<p class="small">This is a rough guide from four answers, not a survey. A real installer checks the roof in person.</p>' +
      '<div class="verdict-btns"><button type="button" class="btn" id="quizToCalc">See my numbers in the calculator \u2192</button>' +
      '<button type="button" class="btn copy" id="quizToQuote">Get exact quotes \u2192</button></div>' +
      '<p><button type="button" class="linklike" id="quizRetake">Retake the quiz</button></p>';
    function go(target) {
      try { sessionStorage.setItem('hw-quiz', JSON.stringify(payload)); sessionStorage.setItem('hw-quiz-type', 'quiz'); } catch (err) {}
      window.location.href = target;
    }
    on($('#quizToCalc'), 'click', function () { go('/#calculator'); });
    on($('#quizToQuote'), 'click', function () { go('/#quote'); });
    on($('#quizRetake'), 'click', function () { verdictBox.hidden = true; answers = {}; show(0); });
  }
  show(0);
}

/* ---------- compare tool: three tabs ---------- */
var SEG_RATES = [
  { name: 'Octopus SEG', rate: 4.1, kind: 'Open \u2014 any supplier for import', note: 'Fixed export rate, no tie-in.' },
  { name: 'E.ON Next Flex', rate: 6, kind: 'Open \u2014 any supplier for import', note: 'Variable export rate.' },
  { name: 'Fuse Energy Export', rate: 13, kind: 'Open \u2014 any supplier for import', note: 'Variable, reviewed quarterly. No import switch needed.' },
  { name: 'Outgoing Octopus', rate: 12, kind: 'Tied \u2014 Octopus import tariff', note: 'Fixed 12p, requires an Octopus import tariff.' },
  { name: 'E.ON Next Export Exclusive', rate: 13, kind: 'Tied \u2014 E.ON Next import tariff', note: 'Fixed 13p, requires an E.ON Next import tariff.' },
  { name: 'EDF Export', rate: 13, kind: 'Tied \u2014 EDF import tariff', note: 'Fixed 13p, requires an EDF import tariff.' },
  { name: 'Octopus Prime Outgoing', rate: 16, kind: 'Tied \u2014 time-varying', note: '16p 4\u20137pm, 9p at other times. Shown at the 4\u20137pm rate.' },
  { name: 'E.ON Premium Export', rate: 17.5, kind: 'Install-linked', note: 'Only if E.ON installed your system.' },
  { name: 'Good Energy Solar Savings Exclusive', rate: 25, kind: 'Install-linked', note: 'Only if Good Energy fitted your solar + battery, 12 months, then rolls to 12p.' }
];
function initCompare() {
  var root = $('#compareTool');
  if (!root) return;
  $all('.cmp-tab', root).forEach(function (tab) {
    on(tab, 'click', function () {
      $all('.cmp-tab', root).forEach(function (t) { t.setAttribute('aria-selected', t === tab ? 'true' : 'false'); });
      $all('.cmp-panel', root).forEach(function (p) { p.hidden = p.id !== 'cmp-' + tab.dataset.tab; });
    });
  });
  /* heat pump vs boiler */
  var hpDemand = $('#hpDemand'), hpScop = $('#hpScop'), hpEff = $('#hpEff'), hpOut = $('#hpOut');
  function hpCalc() {
    if (!hpDemand || !hpOut) return;
    var demand = Math.max(1000, parseInt(hpDemand.value, 10) || 9500);
    var scop = parseFloat(hpScop.value), eff = parseFloat(hpEff.value) / 100;
    var boilerCost = demand / eff * 0.0797, hpCost = demand / scop * 0.2632;
    hpOut.innerHTML = '<table class="cmp-table"><tr><th></th><th>Gas boiler</th><th>Heat pump</th></tr>' +
      '<tr><td>Electricity / gas used</td><td>' + fmt(demand / eff) + ' kWh gas</td><td>' + fmt(demand / scop) + ' kWh electricity</td></tr>' +
      '<tr><td>Running cost / year</td><td><strong>' + money(boilerCost) + '</strong></td><td><strong>' + money(hpCost) + '</strong></td></tr>' +
      '<tr><td>Difference</td><td colspan="2">' + (hpCost < boilerCost ? 'Heat pump saves about <strong>' + money(boilerCost - hpCost) + ' a year</strong> on running costs.' :
        'Gas boiler is about <strong>' + money(hpCost - boilerCost) + ' a year cheaper</strong> to run at these rates \u2014 the heat pump only wins if electricity gets cheaper or gas dearer.') + '</td></tr></table>' +
      '<p class="small">Rates: Ofgem price cap, Oct\u2013Dec 2026 \u2014 electricity 26.32p/kWh, gas 7.97p/kWh. ' +
      'From 1 Jan 2027 the cap rises to 32.69p / 10.96p, which moves the comparison towards the heat pump. ' +
      'Installation costs are not in this table \u2014 the \u00A37,500 Boiler Upgrade Scheme grant cuts the heat-pump install cost. ' +
      '<a href="/guides/heat-pump-cost-uk/">Heat pump costs after the grant</a>.</p>';
  }
  [hpDemand, hpScop, hpEff].forEach(function (el) { on(el, 'input', hpCalc); on(el, 'change', hpCalc); });
  hpCalc();
  /* battery sizes */
  var batUse = $('#batEvening'), batOut = $('#batOut');
  var BATTERIES = [
    { size: 5, usable: 4.5, cost: '\u00A35,500\u2013\u00A37,000', best: 'Small home, low evening use' },
    { size: 10, usable: 9, cost: '\u00A38,000\u2013\u00A310,000', best: 'Typical 3-bed home' },
    { size: 13.5, usable: 12.2, cost: '\u00A311,000\u2013\u00A313,500', best: 'Large home, or with an EV' }
  ];
  function batCalc() {
    if (!batOut) return;
    var use = parseFloat((batUse && batUse.value) || '6');
    var rows = BATTERIES.map(function (b) {
      var covers = use <= b.usable;
      return '<tr' + (covers ? ' class="bat-pick"' : '') + '><td><strong>' + b.size + ' kWh</strong>' + (covers ? ' <span class="bat-tag">covers your evening</span>' : '') + '</td>' +
        '<td>' + b.usable + ' kWh usable</td><td>' + b.cost + '</td><td>' + b.best + '</td></tr>';
    }).join('');
    batOut.innerHTML = '<table class="cmp-table"><tr><th>Battery</th><th>Usable</th><th>Typical installed cost</th><th>Best for</th></tr>' + rows + '</table>' +
      '<p class="small">Usable capacity is about 90% of the headline size. Costs are estimates from the DESNZ median ' +
      '(\u00A31,300/kWh under 6 kWh, \u00A3890/kWh for 6\u201311 kWh, 2025/26) \u2014 get a written quote for your home. ' +
      '<a href="/guides/solar-battery-worth-it/">Is a battery worth it?</a></p>';
  }
  on(batUse, 'input', batCalc); on(batUse, 'change', batCalc);
  batCalc();
  /* export tariffs */
  var expKwh = $('#expKwh'), expOut = $('#expOut');
  function expCalc() {
    if (!expOut) return;
    var kwh = Math.max(0, parseInt(expKwh.value, 10) || 1500);
    var rows = SEG_RATES.map(function (r) {
      return '<tr><td><strong>' + r.name + '</strong><br><span class="small">' + r.kind + '. ' + r.note + '</span></td>' +
        '<td>' + r.rate + 'p/kWh</td><td><strong>' + money(kwh * r.rate / 100) + ' / yr</strong></td></tr>';
    }).join('');
    expOut.innerHTML = '<table class="cmp-table"><tr><th>Export tariff</th><th>Rate</th><th>You earn (at ' + fmt(kwh) + ' kWh exported)</th></tr>' + rows +
      '<tr><td><strong>Other suppliers</strong><br><span class="small">Rates change often.</span></td><td>Check supplier</td><td>\u2014</td></tr></table>' +
      '<p class="small">Rates as published by the suppliers, checked December 2026. SEG rates change \u2014 check the supplier\u2019s own SEG page before deciding. ' +
      '<a href="/guides/best-export-tariffs-uk-2027/">Best export tariffs, explained</a>.</p>';
  }
  on(expKwh, 'input', expCalc); on(expKwh, 'change', expCalc);
  expCalc();
}

/* ---------- generation page: kWp slider + region ---------- */
function initGeneration() {
  var root = $('#generationTool');
  if (!root) return;
  var kwp = $('#genKwp'), region = $('#genRegion'), box = $('#genChartBox'), note = $('#genNote');
  function draw() {
    var k = parseFloat(kwp.value), r = region.value;
    renderGenInto(box, k, r);
    if (note) {
      note.textContent = 'A ' + k.toFixed(1) + ' kWp system in the ' + REGION_LABEL[r] + ' makes about ' +
        fmt(k * REGION_YIELD[r]) + ' kWh a year. July makes about ' +
        (MONTHLY_KWP[6] / MONTHLY_KWP[11]).toFixed(1) + 'x what December makes \u2014 no battery carries you through winter.';
    }
    var out = $('#genKwpOut');
    if (out) out.textContent = k.toFixed(1) + ' kWp';
  }
  on(kwp, 'input', draw); on(region, 'change', draw);
  draw();
}

/* ---------- savings tracker: 25-year cumulative chart ---------- */
function initSavings() {
  var root = $('#savingsTool');
  if (!root) return;
  var bill = $('#svBill'), kwp = $('#svKwp'), region = $('#svRegion'), battery = $('#svBattery'),
    price = $('#svPrice'), out = $('#svOut'), tableBox = $('#svTable');
  function calc() {
    var b = parseFloat(bill.value) || 90;
    var k = parseFloat(kwp.value) || 4;
    var r = region.value, yld = REGION_YIELD[r], cf = REGION_COST[r];
    var hasBat = battery && battery.checked;
    var p = (parseFloat(price.value) || 26.32) / 100;
    var cost = (2800 + 1100 * k) * cf + (hasBat ? 4200 : 0);
    var annualUse = b * 12 / 0.2632;
    var gen = k * yld;
    var selfUse = hasBat ? 0.70 : 0.50;
    var rows = [], cum = -cost, breakeven = null, prev = -cost;
    for (var y = 1; y <= 25; y++) {
      var g = gen * Math.pow(0.995, y - 1);
      var saving = g * selfUse * p * Math.pow(1.03, y - 1) + g * (1 - selfUse) * 0.12;
      saving = Math.min(saving, b * 12 * 0.95 + g * 0.05);
      cum += saving;
      if (breakeven === null && prev < 0 && cum >= 0) breakeven = y - 1 + (-prev) / (cum - prev);
      prev = cum;
      rows.push({ y: y, save: saving, cum: cum });
    }
    var net25 = rows[24].cum;
    out.innerHTML = '<div class="sv-chart">' + svChartSVG(rows, cost, breakeven) + '</div>' +
      '<div class="stats"><div class="stat"><b>' + money(cost * 0.88) + '\u2013' + money(cost * 1.12) + '</b><span>estimated install cost</span></div>' +
      '<div class="stat"><b>' + (breakeven === null ? '25+ yrs' : breakeven.toFixed(1) + ' <i>years</i>') + '</b><span>break-even</span></div>' +
      '<div class="stat"><b>' + money(net25) + '</b><span>net over 25 years, est.</span></div>' +
      '<div class="stat"><b>' + fmt(gen) + ' <i>kWh</i></b><span>generated in year 1</span></div></div>' +
      '<p class="small">Assumptions: electricity ' + (p * 100).toFixed(2) + 'p/kWh rising 3% a year, export 12p/kWh, ' +
      (hasBat ? '70' : '50') + '% self-use' + (hasBat ? ' with battery' : '') + ', panels lose 0.5% output a year. ' +
      'Estimates only \u2014 get three written quotes before deciding.</p>';
    var pick = [1, 5, 10, 15, 20, 25].map(function (y) {
      var row = rows[y - 1];
      return '<tr><td>Year ' + y + '</td><td>' + money(row.save) + '</td><td>' + money(row.cum) + '</td></tr>';
    }).join('');
    tableBox.innerHTML = '<table class="cmp-table"><tr><th></th><th>Saved that year</th><th>Cumulative net</th></tr>' + pick + '</table>';
  }
  function svChartSVG(rows, cost, breakeven) {
    var W = 720, H = 280, padL = 52, padB = 28, padT = 16, padR = 12;
    var vals = rows.map(function (r) { return r.cum; });
    var min = Math.min(-cost, Math.min.apply(null, vals)), max = Math.max.apply(null, vals);
    function X(i) { return padL + i * (W - padL - padR) / 24; }
    function Y(v) { return padT + (max - v) / (max - min) * (H - padT - padB); }
    var pts = rows.map(function (r, i) { return X(i).toFixed(1) + ',' + Y(r.cum).toFixed(1); }).join(' ');
    var area = padL + ',' + Y(0).toFixed(1) + ' ' + pts + ' ' + X(24).toFixed(1) + ',' + Y(0).toFixed(1);
    var bx = breakeven === null ? null : X(breakeven - 1);
    return '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" style="width:100%;height:auto;display:block" aria-label="Cumulative savings over 25 years, breaking even at about ' +
      (breakeven === null ? 'more than 25' : breakeven.toFixed(1)) + ' years"><polygon points="' + area + '" fill="#ffb400" opacity="0.13"/>' +
      '<line x1="' + padL + '" y1="' + Y(0) + '" x2="' + (W - padR) + '" y2="' + Y(0) + '" stroke="#33524a" stroke-width="1.5" stroke-dasharray="2 5"/>' +
      '<polyline points="' + pts + '" fill="none" stroke="#ffb400" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>' +
      (bx !== null ? '<circle cx="' + bx.toFixed(1) + '" cy="' + Y(0) + '" r="5.5" fill="#0a1f17" stroke="#ffb400" stroke-width="2.5"/>' : '') +
      '<text x="' + padL + '" y="14" fill="#5c6d64" font-size="12">Cumulative net saving (after install cost)</text>' +
      '<text x="' + padL + '" y="' + (H - 6) + '" fill="#5c6d64" font-size="12">Year 0</text>' +
      '<text x="' + (W - padR - 34) + '" y="' + (H - 6) + '" fill="#5c6d64" font-size="12">Year 25</text></svg>';
  }
  [bill, kwp, region, price].forEach(function (el) { on(el, 'input', calc); on(el, 'change', calc); });
  on(battery, 'change', calc);
  calc();
}

/* ---------- panels visualizer: roof diagram with the right number of panels ---------- */
function initPanels() {
  var root = $('#panelsTool');
  if (!root) return;
  var bill = $('#pnBill'), region = $('#pnRegion'), roof = $('#pnRoof'), out = $('#pnOut'), diag = $('#pnDiagram');
  function draw() {
    var b = parseFloat(bill.value) || 90;
    var r = region.value, rf = parseFloat(roof.value);
    var annualUse = b * 12 / 0.2632;
    var kw = Math.max(2, Math.min(8, Math.round((annualUse / (REGION_YIELD[r] * rf)) * 2) / 2));
    var panels = Math.round(kw / PANEL_W);
    var gen = kw * REGION_YIELD[r] * rf;
    var cost = (2800 + 1100 * kw) * REGION_COST[r];
    out.innerHTML = '<div class="stats"><div class="stat"><b>' + panels + ' <i>panels</i></b><span>' + kw.toFixed(1) + ' kW system</span></div>' +
      '<div class="stat"><b>' + money(cost * 0.88) + '\u2013' + money(cost * 1.12) + '</b><span>estimated install cost</span></div>' +
      '<div class="stat"><b>' + fmt(gen) + ' <i>kWh</i></b><span>generated per year, est.</span></div></div>' +
      '<p class="small">Panels are typical 440W panels \u2014 the same size the homepage calculator uses. ' +
      'A survey confirms the real layout: chimneys, dormers and shading all change it.</p>';
    diag.innerHTML = roofSVG(panels) +
      '<p class="small">Illustration, not your roof \u2014 a schematic showing roughly how ' + panels + ' panels fit on a pitched roof.</p>';
  }
  function roofSVG(panels) {
    var drawn = Math.min(panels, 16), extra = panels - drawn;
    function slopePanels(n, left) {
      var s = '';
      for (var i = 0; i < n; i++) {
        var col = i % 4, row = Math.floor(i / 4);
        var x = left ? 6 + col * 50 : -50 - col * 50;
        var y = -36 - row * 36;
        s += '<rect x="' + x + '" y="' + y + '" width="44" height="30" rx="2" fill="#123527" stroke="#ffb400" stroke-width="1.5"/>';
      }
      return s;
    }
    var leftN = Math.min(drawn, 8), rightN = drawn - leftN;
    return '<svg viewBox="0 0 520 320" role="img" style="width:100%;height:auto;display:block" aria-label="Roof diagram showing ' + panels + ' solar panels">' +
      '<polygon points="80,180 260,70 440,180" fill="#0d2a1e"/>' +
      '<g transform="translate(100,172) rotate(-33)">' + slopePanels(leftN, true) + '</g>' +
      '<g transform="translate(420,172) rotate(33)">' + slopePanels(rightN, false) + '</g>' +
      '<polyline points="80,180 260,70 440,180" fill="none" stroke="#cfe0d4" stroke-width="3" stroke-linejoin="round"/>' +
      '<rect x="110" y="180" width="300" height="110" fill="#0d2a1e" stroke="#cfe0d4" stroke-width="3"/>' +
      '<line x1="40" y1="290" x2="480" y2="290" stroke="#24443a" stroke-width="2"/>' +
      (extra > 0 ? '<text x="260" y="315" font-size="13" fill="#b9cec2" text-anchor="middle">+' + extra + ' more panels on the roof</text>' : '') +
      '</svg>';
  }
  [bill, region, roof].forEach(function (el) { on(el, 'input', draw); on(el, 'change', draw); });
  draw();
}

/* ---------- boot ---------- */
function boot() {
  initHomepageExtras();
  initQuiz();
  initCompare();
  initGeneration();
  initSavings();
  initPanels();
}
if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', boot); } else { boot(); }
})();

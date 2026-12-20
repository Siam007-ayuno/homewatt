/* HomeWatt quote + lead forms — shared by the homepage, town pages, guides and tools.
   - <form class="quote-form">: 2-step quote form, posts to /api/quote with type=quote (or quiz).
   - <form class="mini-form" data-type="estimate|alert">: one-field captures (estimate email, VAT
     deadline alert, town price alert). Name is not required for these; email is.
   - Sticky mobile CTA (#stickyCta): dismissible, hides while a quote form is on screen.
   Honeypot field "website": if filled, pretend success and send nothing. */
(function () {
  "use strict";
  function $(s, r) { return (r || document).querySelector(s); }
  function $all(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  var UK_POSTCODE = /^[A-Za-z]{1,2}\d[A-Za-z\d]?\s*\d[A-Za-z]{2}$/;
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function setMsg(form, text, ok) {
    var msg = form.querySelector(".form-msg");
    if (msg) { msg.textContent = text; msg.className = "form-msg " + (ok ? "ok" : "err"); }
  }
  function showFallback(form) {
    var fb = form.querySelector(".quote-fallback");
    if (fb) fb.style.display = "block";
  }
  function postLead(data, form, btn, origText, okText, onOk) {
    if (btn) { btn.disabled = true; btn.textContent = "Sending\u2026"; }
    fetch("/api/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data)
    })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.body && res.body.ok) {
          form.reset();
          setMsg(form, okText, true);
          if (onOk) onOk();
        } else {
          var err = (res.body && res.body.error) || "Something went wrong sending your request.";
          setMsg(form, err + " You can email us instead using the link below.", false);
          showFallback(form);
        }
      })
      .catch(function () {
        setMsg(form, "Could not send just now \u2014 please email us instead using the link below.", false);
        showFallback(form);
      })
      .finally(function () {
        if (btn) { btn.disabled = false; btn.textContent = origText; }
      });
  }

  /* ---------- 2-step quote form ---------- */
  function bindQuoteForm(form) {
    if (!form || form.__bound) return;
    form.__bound = true;
    var src = form.querySelector('[name="source_url"]');
    if (src) src.value = location.href;
    var typeInput = form.querySelector('[name="type"]');
    if (!typeInput) {
      typeInput = document.createElement("input");
      typeInput.type = "hidden"; typeInput.name = "type"; typeInput.value = "quote";
      form.appendChild(typeInput);
    }
    var steps = $all(".qf-step", form);
    var progText = form.querySelector(".qf-prog-text");
    var fill = form.querySelector(".qf-fill");
    function showStep(n) {
      steps.forEach(function (s) { s.hidden = String(s.dataset.step) !== String(n); });
      if (progText) progText.textContent = n === 1 ? "Step 1 of 2 \u2014 your home" : "Step 2 of 2 \u2014 your details";
      if (fill) fill.style.width = n === 1 ? "50%" : "100%";
      var first = steps[n - 1] && steps[n - 1].querySelector("input,select,textarea");
      if (first) first.focus();
    }
    var next = form.querySelector(".qf-next");
    if (next) {
      next.addEventListener("click", function () {
        var pc = form.querySelector('[name="postcode"]');
        if (pc && pc.value.trim() && !UK_POSTCODE.test(pc.value.trim())) {
          setMsg(form, "That postcode doesn\u2019t look right \u2014 e.g. LS1 4DY. You can leave it blank.", false);
          pc.focus();
          return;
        }
        setMsg(form, "", true);
        showStep(2);
      });
    }
    var back = form.querySelector(".qf-back");
    if (back) back.addEventListener("click", function () { showStep(1); });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var btn = form.querySelector('button[type="submit"]');
      var origText = btn ? btn.textContent : "";
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = String(v); });
      if (data.website) {
        setMsg(form, "Thank you \u2014 your request is in. A local installer will be in touch shortly.", true);
        try { sessionStorage.setItem("hw-quote-used", "1"); } catch (e) {}
        form.reset(); showStep(1);
        return;
      }
      if (!data.name || data.name.trim().length < 2) {
        setMsg(form, "Please tell us your name.", false);
        return;
      }
      if (!data.email && !data.phone) {
        setMsg(form, "Please give an email or phone number so the installer can reach you.", false);
        return;
      }
      postLead(data, form, btn, origText,
        "Thank you \u2014 your request is in. A local installer will be in touch shortly.",
        function () {
          showStep(1);
          try { sessionStorage.setItem("hw-quote-used", "1"); } catch (e) {}
          try { sessionStorage.removeItem("hw-quiz-type"); } catch (e) {}
        });
    });
  }


  /* ---------- item 4 of 7 (17 Dec 2026): on-screen savings report ----------
     After an estimate email is saved, show the full report right here — the
     calculator's own numbers (read from #result's dataset, set by calculate()
     on every run). Email sending is NOT set up yet (FormSubmit 403 from
     Vercel), so the copy never promises an email. */
  function escHtml(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function money(n) { return "£" + Math.round(n).toLocaleString("en-GB"); }
  function moneyRange(mid) { return money(mid * 0.88) + "–" + money(mid * 1.12); }
  function showEstimateReport(form, email) {
    var old = document.getElementById("estReport");
    if (old) old.remove();
    var res = document.getElementById("result"), d = null;
    try { d = res && res.dataset.estimate ? JSON.parse(res.dataset.estimate) : null; } catch (e) {}
    if (!d) return;
    var div = document.createElement("div");
    div.className = "share-card";
    div.id = "estReport";
    div.innerHTML = '<p class="share-label">Your savings report — saved for ' + escHtml(email) + '</p>' +
      '<div class="share-nums"><div><b>' + d.kw.toFixed(1) + ' kW</b><span>' + d.panels + ' panels' + (d.battery ? ' + battery' : '') + '</span></div>' +
      '<div><b>' + moneyRange(d.costMid) + '</b><span>estimated cost</span></div>' +
      '<div><b>' + money(d.saving) + ' / yr</b><span>estimated saving</span></div>' +
      '<div><b>~' + d.payback.toFixed(1) + ' yrs</b><span>payback (typical 10–13)</span></div></div>' +
      '<p class="share-place">' + escHtml(d.region) + ' · monthly bill £' + d.bill + ' · about ' + Math.round(d.generation).toLocaleString("en-GB") + ' kWh a year</p>' +
      '<p class="small">Estimates only — your roof, daytime use and tariff change the number. Email sending isn’t switched on yet, so this report is shown here instead of emailed; your email is saved with this estimate and we’ll send it when email sending is switched on.</p>';
    form.parentNode.insertBefore(div, form.nextSibling);
    if (div.scrollIntoView) div.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /* ---------- one-field mini forms: estimate requests + alert signups ---------- */
  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || !form.classList || !form.classList.contains("mini-form")) return;
    ev.preventDefault();
    var btn = form.querySelector('button[type="submit"]');
    var origText = btn ? btn.textContent : "";
    var type = form.dataset.type || "estimate";
    var fields = {};
    new FormData(form).forEach(function (v, k) { fields[k] = String(v); });
    if (fields.website) {
      setMsg(form, "Thank you \u2014 you\u2019re signed up.", true);
      form.reset();
      return;
    }
    var email = (fields.email || "").trim();
    if (!EMAIL_RE.test(email)) {
      setMsg(form, "Please enter a valid email address.", false);
      return;
    }
    var data = { type: type, email: email, source_url: location.href, name: "" };
    var okText;
    var onOk = null;
    if (type === "checklist") {
      // Item 5 of 7 (17 Dec 2026) — "solar buyer checklist" PDF. The email is
      // saved as a "checklist" lead (Blob/admin) and the PDF download is
      // revealed right here. Email sending does NOT work yet (FormSubmit 403,
      // needs SAIF's one-time browser activation) — the copy must never
      // promise an email.
      // 17 Dec 2026: two OPTIONAL fields — name and city/town. They ride
      // along only when the visitor fills them in; email-only still works.
      if (fields.name && fields.name.trim()) data.name = fields.name.trim();
      if (fields.town && fields.town.trim()) data.town = fields.town.trim();
      data.message = "Solar buyer checklist download — email saved; the checklist will be emailed when email sending is switched on.";
      okText = "Saved — your checklist download is below. Email sending isn't switched on yet, so we can't email it today; your email is saved and we'll send it when it is.";
      onOk = function () {
        var dl = document.getElementById("checklistDownload");
        if (dl) {
          dl.hidden = false;
          if (dl.scrollIntoView) dl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      };
    } else if (type === "alert") {
      var alertFor = (fields.alert_for || "").trim();
      var isVat = !alertFor || /vat/i.test(alertFor) || !!form.closest(".vat-box");
      if (isVat) {
        data.message = "VAT deadline alert signup \u2014 email me one reminder before the 0% VAT rate ends on 31 March 2027.";
        // Item 5 honest-wording fix (17 Dec 2026): email sending is NOT set
        // up yet, so never promise the reminder email is on its way.
        okText = "Saved \u2014 your reminder is saved. Email sending isn't switched on yet, so we can't email it today; your email is saved and we'll send the one reminder when it is.";
      } else {
        data.message = "Price alert for " + alertFor + " \u2014 tell me if solar prices change in " + alertFor + ".";
        data.town = alertFor;
        okText = "Saved \u2014 your price alert for " + alertFor + " is saved. Email sending isn't switched on yet, so we can't email it today; your email is saved and we'll send the alert when it is.";
      }
    } else {
      // Item 4 of 7 (17 Dec 2026) — "email my savings report". The email +
      // calculator inputs are saved as an "estimate" lead (Blob/admin); the
      // full report is shown on screen at once (showEstimateReport). Email
      // sending does NOT work yet (FormSubmit 403, needs SAIF's one-time
      // browser activation) — the copy must never promise an email.
      var bill = /^\d{2,4}$/.test(fields.monthly_bill || "") ? fields.monthly_bill : "";
      data.message = "Estimate request \u2014 cost " + (fields.est_cost || "not given") +
        ", saving " + (fields.est_saving || "not given") +
        ", system " + (fields.system_size || "not given") + " kWp" +
        ", monthly bill £" + (bill || "not given") +
        ", postcode " + (fields.postcode || "not given") +
        ", battery " + (fields.battery || "no") + ".";
      if (fields.est_cost) data.est_cost = fields.est_cost;
      if (fields.est_saving) data.est_saving = fields.est_saving;
      if (fields.system_size) data.system_size = fields.system_size;
      if (bill) data.monthly_bill = bill;
      if (fields.postcode) data.postcode = fields.postcode;
      if (fields.town) data.town = fields.town;
      okText = "Saved \u2014 your full report is below. Email sending isn't switched on yet, so we can't email it today; your email is saved with this estimate and we'll send the report when it is.";
      onOk = function () { showEstimateReport(form, email); };
    }
    postLead(data, form, btn, origText, okText, onOk);
  });

  /* ---------- sticky mobile CTA ---------- */
  function initSticky() {
    var bar = $("#stickyCta");
    if (!bar) return;
    try { if (sessionStorage.getItem("hw-sticky-dismissed")) return; } catch (e) {}
    bar.hidden = false;
    /* Premium fix, 21 Dec 2026: reserve the bar's height at the bottom of
       the page (body.has-sticky-cta) so it never covers content, and lift
       the chat button above it. The class is removed on dismiss and while
       a quote form is on screen (the bar slides away then too). */
    document.body.classList.add("has-sticky-cta");
    var x = $("#stickyCtaX");
    if (x) x.addEventListener("click", function () {
      bar.hidden = true;
      document.body.classList.remove("has-sticky-cta");
      try { sessionStorage.setItem("hw-sticky-dismissed", "1"); } catch (e) {}
    });
    var cta = $("#stickyCtaBtn");
    if (cta) cta.addEventListener("click", function () {
      var form = $("form.quote-form");
      if (form) {
        form.scrollIntoView({ behavior: "smooth", block: "start" });
        var first = form.querySelector("input,select,textarea");
        if (first) setTimeout(function () { first.focus({ preventScroll: true }); }, 500);
      } else {
        window.location.href = "/#quote";
      }
    });
    if ("IntersectionObserver" in window) {
      var forms = $all("form.quote-form");
      if (forms.length) {
        var obs = new IntersectionObserver(function (entries) {
          var anyVisible = entries.some(function (en) { return en.isIntersecting; });
          bar.classList.toggle("off", anyVisible);
          document.body.classList.toggle("has-sticky-cta", !anyVisible);
        }, { threshold: 0.15 });
        forms.forEach(function (f) { obs.observe(f); });
      }
    }
  }

  /* ---------- boot ---------- */
  function boot() {
    try {
      if (sessionStorage.getItem("hw-quiz-type") === "quiz") {
        $all("form.quote-form").forEach(function (f) {
          var t = f.querySelector('[name="type"]');
          if (t) t.value = "quiz";
        });
        sessionStorage.removeItem("hw-quiz-type");
      }
    } catch (e) {}
    /* Postcode prefill (17 Dec 2026): the homepage town finder carries a
       postcode typed with a town to the town page as ?postcode= — fill the
       quote form's postcode field with it (validated, never invented). */
    try {
      var qp = new URLSearchParams(location.search).get("postcode");
      if (qp && UK_POSTCODE.test(qp.trim())) {
        var pcVal = qp.trim().toUpperCase();
        $all('form.quote-form [name="postcode"]').forEach(function (el) { if (!el.value) el.value = pcVal; });
      }
    } catch (e) {}
    $all("form.quote-form").forEach(bindQuoteForm);
    initSticky();
  }
  if (document.readyState === "loading") { document.addEventListener("DOMContentLoaded", boot); } else { boot(); }
})();

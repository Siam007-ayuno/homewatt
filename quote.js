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
          try { sessionStorage.removeItem("hw-quiz-type"); } catch (e) {}
        });
    });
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
    if (type === "alert") {
      var alertFor = (fields.alert_for || "").trim();
      var isVat = !alertFor || /vat/i.test(alertFor) || !!form.closest(".vat-box");
      if (isVat) {
        data.message = "VAT deadline alert signup \u2014 email me one reminder before the 0% VAT rate ends on 31 March 2027.";
        okText = "Thanks \u2014 you\u2019re signed up. We\u2019ll email you one reminder before the 0% VAT rate ends on 31 March 2027.";
      } else {
        data.message = "Price alert for " + alertFor + " \u2014 tell me if solar prices change in " + alertFor + ".";
        data.town = alertFor;
        okText = "Thanks \u2014 we\u2019ll email you if solar prices change in " + alertFor + ".";
      }
    } else {
      data.message = "Estimate request \u2014 cost " + (fields.est_cost || "not given") +
        ", saving " + (fields.est_saving || "not given") +
        ", system " + (fields.system_size || "not given") + " kWp" +
        ", postcode " + (fields.postcode || "not given") +
        ", battery " + (fields.battery || "no") + ".";
      if (fields.est_cost) data.est_cost = fields.est_cost;
      if (fields.est_saving) data.est_saving = fields.est_saving;
      if (fields.system_size) data.system_size = fields.system_size;
      if (fields.postcode) data.postcode = fields.postcode;
      if (fields.town) data.town = fields.town;
      okText = "Thanks \u2014 your estimate request is saved. We\u2019ll email your estimate to " + email + ".";
    }
    postLead(data, form, btn, origText, okText, null);
  });

  /* ---------- sticky mobile CTA ---------- */
  function initSticky() {
    var bar = $("#stickyCta");
    if (!bar) return;
    try { if (sessionStorage.getItem("hw-sticky-dismissed")) return; } catch (e) {}
    bar.hidden = false;
    var x = $("#stickyCtaX");
    if (x) x.addEventListener("click", function () {
      bar.hidden = true;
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

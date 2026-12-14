/* HomeWatt quote form handler — shared by the homepage and all town pages.
   Any <form class="quote-form"> on the page posts to /api/quote. On failure the
   mailto fallback link inside the form is shown. */
(function () {
  "use strict";
  function bind(form) {
    if (!form || form.__bound) return;
    form.__bound = true;
    var src = form.querySelector('[name="source_url"]');
    if (src) src.value = location.href;
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var msg = form.querySelector(".form-msg");
      var btn = form.querySelector('button[type="submit"]');
      function setMsg(text, ok) {
        if (msg) {
          msg.textContent = text;
          msg.className = "form-msg " + (ok ? "ok" : "err");
        }
      }
      function showFallback() {
        var fb = form.querySelector(".quote-fallback");
        if (fb) fb.style.display = "block";
      }
      var data = {};
      new FormData(form).forEach(function (v, k) { data[k] = String(v); });
      if (data.website) {
        // Honeypot filled (bot): pretend success, send nothing.
        setMsg("Thank you — your request is in. A local installer will be in touch shortly.", true);
        form.reset();
        return;
      }
      if (!data.name || data.name.trim().length < 2) {
        setMsg("Please tell us your name.", false);
        return;
      }
      if (!data.email && !data.phone) {
        setMsg("Please give an email or phone number so the installer can reach you.", false);
        return;
      }
      if (btn) { btn.disabled = true; btn.textContent = "Sending…"; }
      fetch("/api/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      })
        .then(function (r) {
          return r.json().then(function (j) { return { status: r.status, body: j }; });
        })
        .then(function (res) {
          if (res.status === 200 && res.body && res.body.ok) {
            form.reset();
            setMsg("Thank you — your request is in. A local installer will be in touch shortly.", true);
          } else {
            var err = (res.body && res.body.error) || "Something went wrong sending your request.";
            setMsg(err + " You can email us instead using the link below.", false);
            showFallback();
          }
        })
        .catch(function () {
          setMsg("Could not send just now — please email us instead using the link below.", false);
          showFallback();
        })
        .finally(function () {
          if (btn) { btn.disabled = false; btn.textContent = "Send my quote request →"; }
        });
    });
  }
  document.querySelectorAll("form.quote-form").forEach(bind);
})();

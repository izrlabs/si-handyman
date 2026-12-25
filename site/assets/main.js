/* Runs on every page: menu, analytics, where-the-visitor-came-from, and the taped repair list. */
(function () {
  "use strict";
  var cfg = window.SITE_CONFIG || {};

  /* Storage can be blocked in private windows, so every use is wrapped. */
  var store = {
    get: function (k) { try { return JSON.parse(sessionStorage.getItem(k)); } catch (e) { return null; } },
    set: function (k, v) { try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { sessionStorage.removeItem(k); } catch (e) {} }
  };

  /* Google Analytics 4. Skipped when no ID is set or the browser sends Global Privacy Control. */
  var gaOn = /^G-[A-Z0-9]+$/.test(cfg.gaMeasurementId || "") && !navigator.globalPrivacyControl;
  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  if (gaOn) {
    var s = document.createElement("script");
    s.async = true;
    s.src = "https://www.googletagmanager.com/gtag/js?id=" + cfg.gaMeasurementId;
    document.head.appendChild(s);
    gtag("js", new Date());
    gtag("config", cfg.gaMeasurementId);
  }
  /* Never pass names, emails, phone numbers or descriptions to track(). */
  function track(name, params) { if (gaOn) gtag("event", name, params || {}); }

  window.SITE = { store: store, track: track };

  /* First-touch source for this visit. It is saved with the lead in the spreadsheet. */
  if (!store.get("source")) {
    var q = new URLSearchParams(location.search);
    var ref = "";
    try { if (document.referrer && new URL(document.referrer).host !== location.host) ref = document.referrer; } catch (e) {}
    store.set("source", {
      source: q.get("utm_source") || (q.get("gclid") ? "google" : ""),
      medium: q.get("utm_medium") || (q.get("gclid") ? "cpc" : ""),
      campaign: q.get("utm_campaign") || "",
      landing: location.pathname,
      referrer: ref
    });
  }

  /* Phone menu */
  var toggle = document.querySelector(".nav-toggle");
  var nav = document.getElementById("nav");
  if (toggle && nav) {
    var setOpen = function (open) {
      nav.classList.toggle("open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "Close" : "Menu";
    };
    toggle.addEventListener("click", function () { setOpen(!nav.classList.contains("open")); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && nav.classList.contains("open")) { setOpen(false); toggle.focus(); }
    });
  }

  /* Clicks on the main buttons */
  document.addEventListener("click", function (e) {
    var a = e.target.closest("[data-cta]");
    if (a) track("cta_click", { cta: a.dataset.cta, page: location.pathname });
  });

  /* The taped room on the home page: tap what needs fixing and it goes on the request. */
  var room = document.querySelector("[data-room]");
  if (room) {
    var out = document.getElementById("picked-text");
    var go = document.getElementById("picked-go");
    var emptyText = out.textContent;
    var tapes = Array.prototype.slice.call(room.querySelectorAll("button.tape"));
    var picked = store.get("picked") || [];
    var draw = function () {
      tapes.forEach(function (b) { b.setAttribute("aria-pressed", String(picked.some(function (p) { return p.job === b.dataset.job; }))); });
      out.textContent = picked.length ? "On your list: " + picked.map(function (p) { return p.job.toLowerCase().replace(/\btv\b/, "TV"); }).join(", ") + "." : emptyText;
      go.hidden = !picked.length;
    };
    tapes.forEach(function (b) {
      b.addEventListener("click", function () {
        var on = picked.some(function (p) { return p.job === b.dataset.job; });
        picked = on ? picked.filter(function (p) { return p.job !== b.dataset.job; })
                    : picked.concat({ job: b.dataset.job, service: b.dataset.service });
        store.set("picked", picked);
        draw();
        if (!on) track("repair_picked", { service: b.dataset.service });
      });
    });
    draw();
  }

  /* Thank-you page: count the lead once, and only when a request was really saved. */
  var done = document.querySelector("[data-thanks]");
  if (done) {
    var lead = store.get("lead");
    if (lead) {
      document.getElementById("thanks-ref").textContent = lead.ref ? "Your request number is " + lead.ref + "." : "";
      track("generate_lead", { service: lead.service, zip: lead.zip, list_size: lead.visit || "not chosen" });
      store.del("lead");
    }
  }
})();

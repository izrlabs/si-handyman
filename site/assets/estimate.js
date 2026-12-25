/* The estimate request form: checks the fields, shrinks photos on the phone,
   then sends everything to the Google Apps Script address in config.js. */
(function () {
  "use strict";
  var form = document.getElementById("estimate");
  if (!form) return;

  var cfg = window.SITE_CONFIG || {};
  var store = window.SITE.store, track = window.SITE.track;
  var MAX_PHOTOS = 5, MAX_SIDE = 1600, TIMEOUT = 60000;
  var AREA = ["30144","30152","30101","30102","30008","30060","30062","30064","30066","30067","30068","30188","30189","30127","30132","30157","30141","30106","30126","30080","30082","30168"];
  var opened = Date.now(), started = false, photos = [], sending = false;
  var requestId = store.get("requestId") || newId();
  store.set("requestId", requestId);

  var f = form.elements;
  var statusBox = document.getElementById("form-status");
  var button = document.getElementById("send");
  var thumbs = document.getElementById("thumbs");

  function newId() { return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10); }
  function value(n) { return (f[n].value || "").trim(); }

  /* Earliest preferred date is today, in the visitor's own time zone. */
  var d = new Date();
  f.date.min = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

  /* Bring back a half-finished request, then anything picked on the home page or a service link. */
  var FIELDS = ["name", "phone", "email", "zip", "service", "description", "date", "visit", "contact"];
  var draft = store.get("draft") || {};
  FIELDS.forEach(function (n) { if (draft[n]) f[n].value = draft[n]; });
  var wanted = new URLSearchParams(location.search).get("service");
  if (wanted && Array.prototype.some.call(f.service.options, function (o) { return o.value === wanted; })) f.service.value = wanted;
  var picked = store.get("picked") || [];
  if (picked.length && !value("description")) {
    f.description.value = picked.map(function (p) { return "- " + p.job; }).join("\n") + "\n\n";
    var kinds = picked.map(function (p) { return p.service; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
    if (!f.service.value) f.service.value = kinds.length === 1 ? kinds[0] : "Home maintenance punch lists";
  }

  form.addEventListener("input", function (e) {
    if (!started) { started = true; track("form_start", { page: location.pathname }); }
    var keep = {};
    FIELDS.forEach(function (n) { keep[n] = f[n].value; });
    store.set("draft", keep);
    if (e.target.getAttribute("aria-invalid") === "true") check(e.target.name);
    if (e.target.name === "zip") zipNote();
    if (e.target.name === "contact") { phoneLabel(); if (f.phone.getAttribute("aria-invalid") === "true") check("phone"); }
  });

  function zipNote() {
    var z = value("zip"), note = document.getElementById("zip-note");
    note.textContent = /^\d{5}$/.test(z) && AREA.indexOf(z) < 0
      ? "That ZIP is outside our planned area. You can still send the request, and we'll tell you if we can help."
      : "";
  }
  function phoneLabel() { document.getElementById("phone-opt").hidden = f.contact.value !== "Email"; }
  zipNote(); phoneLabel();

  /* Field checks. Each message says what to do. */
  var rules = {
    name: function (v) { return v ? "" : "Enter your name."; },
    phone: function (v) {
      var digits = v.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
      if (!v) return f.contact.value === "Email" ? "" : "Enter a phone number, or choose email as the way to reach you.";
      return digits.length === 10 ? "" : "Enter a 10-digit US phone number.";
    },
    email: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? "" : "Enter an email address, like name@example.com."; },
    zip: function (v) { return /^\d{5}$/.test(v) ? "" : "Enter the 5-digit ZIP code of the home."; },
    service: function (v) { return v ? "" : "Choose the closest service."; },
    description: function (v) { return v.replace(/[-\s]/g, "").length >= 8 ? "" : "Describe the repair in a sentence or two."; },
    date: function (v) { return !v || v >= f.date.min ? "" : "Choose today or a later date, or leave this empty."; }
  };
  function check(n) {
    if (!rules[n]) return true;
    var msg = rules[n](value(n));
    f[n].setAttribute("aria-invalid", msg ? "true" : "false");
    document.getElementById(n + "-err").textContent = msg;
    return !msg;
  }
  Object.keys(rules).forEach(function (n) {
    f[n].addEventListener("blur", function () { if (value(n)) check(n); });
  });

  /* Photos: resized in the browser so uploads stay quick on a phone. Location data in the file is dropped. */
  f.photos.addEventListener("change", async function () {
    var err = document.getElementById("photos-err"), bad = 0, extra = 0;
    var files = Array.prototype.slice.call(f.photos.files);
    f.photos.value = "";
    err.textContent = "";
    button.disabled = true;
    for (var i = 0; i < files.length; i++) {
      if (photos.length >= MAX_PHOTOS) { extra++; continue; }
      try { photos.push(await shrink(files[i])); drawThumbs(); } catch (e) { bad++; }
    }
    button.disabled = false;
    if (bad) err.textContent = (bad === 1 ? "One file" : bad + " files") + " couldn't be read. Use a JPG or PNG photo, or a screenshot of it.";
    else if (extra) err.textContent = "You can send up to " + MAX_PHOTOS + " photos. The first " + MAX_PHOTOS + " are attached.";
    if (!bad) track("photo_added", { count: photos.length });
  });
  function shrink(file) {
    return new Promise(function (ok, no) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
        var c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * k));
        c.height = Math.max(1, Math.round(img.naturalHeight * k));
        var g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        var data = c.toDataURL("image/jpeg", 0.8);
        if (data.length < 100) return no(new Error("empty"));
        ok({ name: file.name.replace(/\.[^.]*$/, "").slice(0, 60) + ".jpg", type: "image/jpeg", data: data.split(",")[1] });
      };
      img.onerror = function () { URL.revokeObjectURL(url); no(new Error("unreadable")); };
      img.src = url;
    });
  }
  function drawThumbs() {
    thumbs.textContent = "";
    photos.forEach(function (p, i) {
      var li = document.createElement("li"), im = document.createElement("img"), b = document.createElement("button"), x = document.createElement("span");
      im.src = "data:image/jpeg;base64," + p.data; im.alt = "Photo " + (i + 1) + ": " + p.name;
      b.type = "button"; b.setAttribute("aria-label", "Remove photo " + (i + 1)); x.textContent = "\u00d7"; b.appendChild(x);
      b.addEventListener("click", function () { photos.splice(i, 1); drawThumbs(); f.photos.focus(); });
      li.appendChild(im); li.appendChild(b); thumbs.appendChild(li);
    });
  }

  function say(text, bad) { statusBox.className = "status" + (bad ? " bad" : ""); statusBox.textContent = text; }

  form.addEventListener("submit", async function (e) {
    e.preventDefault();
    if (sending) return;
    var wrong = Object.keys(rules).filter(function (n) { return !check(n); });
    if (wrong.length) {
      say(wrong.length === 1 ? "One field needs a fix before you can send this." : wrong.length + " fields need a fix before you can send this.", true);
      f[wrong[0]].focus();
      track("form_error", { fields: wrong.join(",") });
      return;
    }
    if (!/^https:\/\/script\.google\.com\/|^http:\/\/localhost[:/]/.test(cfg.formEndpoint || "")) {
      say("This form isn't connected yet, so nothing was sent. The website owner needs to add the form address in assets/config.js.", true);
      return;
    }

    sending = true; button.disabled = true;
    var label = button.textContent;
    button.textContent = photos.length ? "Sending your request and photos" : "Sending your request";
    say("Keep this page open until the request is sent.");

    var src = store.get("source") || {};
    var body = JSON.stringify({
      id: requestId, name: value("name"), phone: value("phone"), email: value("email"), zip: value("zip"),
      service: value("service"), description: value("description"), date: value("date"),
      contact: f.contact.value, visit: value("visit"), photos: photos,
      source: src.source, medium: src.medium, campaign: src.campaign, landing: src.landing, referrer: src.referrer,
      website: f.website.value, seconds: Math.round((Date.now() - opened) / 1000)
    });
    var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, TIMEOUT);
    try {
      /* text/plain keeps this a simple request, which Apps Script needs. */
      var res = await fetch(cfg.formEndpoint, { method: "POST", body: body, headers: { "Content-Type": "text/plain;charset=utf-8" }, signal: ctl.signal });
      var data = await res.json();
      if (!data.ok) throw new Error(data.error || "rejected");
      store.set("lead", { ref: data.ref, service: value("service"), zip: value("zip"), visit: value("visit") });
      ["draft", "picked", "requestId"].forEach(store.del);
      location.href = "thanks.html";
    } catch (err) {
      /* The request number stays the same, so trying again never creates a second lead. */
      track("form_failed", { reason: err.name === "AbortError" ? "timeout" : "error" });
      say("Your request wasn't confirmed. Everything you typed is still here. Check your connection and select the button again.", true);
      sending = false; button.disabled = false; button.textContent = label;
    } finally { clearTimeout(timer); }
  });
})();

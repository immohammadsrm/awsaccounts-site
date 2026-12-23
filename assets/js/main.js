/* AWSAccounts — site script (vanilla, no dependencies) */
(function () {
  "use strict";
  var d = document, w = window, root = d.documentElement.getAttribute("data-root") || "";
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  var money = function (n) {
    return "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
  };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  /* ---------- Nav: scroll state + progress ---------- */
  var nav = $(".nav"), prog = $(".nav__prog span"), ticking = false;
  function onScroll() {
    var y = w.scrollY, h = d.documentElement.scrollHeight - w.innerHeight;
    if (nav) nav.classList.toggle("is-scrolled", y > 24);
    if (prog) prog.style.transform = "scaleX(" + (h > 0 ? Math.min(y / h, 1) : 0) + ")";
    ticking = false;
  }
  w.addEventListener("scroll", function () { if (!ticking) { ticking = true; w.requestAnimationFrame(onScroll); } }, { passive: true });
  onScroll();

  var burger = $(".burger");
  function setMenu(open) {
    nav.classList.toggle("open", open);
    d.body.classList.toggle("lock", open);
    burger.setAttribute("aria-expanded", open);
  }
  if (burger) {
    burger.addEventListener("click", function () { setMenu(!nav.classList.contains("open")); });
    $$(".mpanel a").forEach(function (a) { a.addEventListener("click", function () { setMenu(false); }); });
    d.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("open")) setMenu(false); });
    w.addEventListener("resize", function () { if (w.innerWidth >= 1200 && nav.classList.contains("open")) setMenu(false); });
  }

  /* ---------- Header effects: glow pill, spotlight, lazy dropdown logos ---------- */
  var fine = w.matchMedia && w.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var still = w.matchMedia && w.matchMedia("(prefers-reduced-motion:reduce)").matches;
  var menu = $(".menu"), glow = $(".menu__glow"), bar = $(".nav__bar");
  if (menu && glow) {
    var items = $$(".menu>li", menu), navCur = $(".menu>li>[aria-current=page]", menu);
    var moveGlow = function (li) {
      var el = li.firstElementChild;
      glow.style.width = el.offsetWidth + "px";
      glow.style.transform = "translateX(" + (li.offsetLeft + el.offsetLeft) + "px)";
      glow.classList.add("on");
    };
    var rest = function () { if (navCur) moveGlow(navCur.parentNode); else glow.classList.remove("on"); };
    items.forEach(function (li) {
      li.addEventListener("mouseenter", function () { moveGlow(li); });
      li.addEventListener("focusin", function () { moveGlow(li); });
    });
    menu.addEventListener("mouseleave", rest);
    var place = function () { glow.style.transition = "none"; rest(); void glow.offsetWidth; glow.style.transition = ""; };
    if (d.fonts && d.fonts.ready) d.fonts.ready.then(place); else place();
    w.addEventListener("resize", rest);
  }
  if (bar && fine) {
    bar.addEventListener("mousemove", function (e) {
      var r = bar.getBoundingClientRect();
      bar.style.setProperty("--mx", (e.clientX - r.left) + "px");
      bar.style.setProperty("--my", (e.clientY - r.top) + "px");
    });
  }
  $$(".has-drop").forEach(function (li) {
    var load = function () { $$("img[data-src]", li).forEach(function (im) { im.src = im.getAttribute("data-src"); im.removeAttribute("data-src"); }); };
    li.addEventListener("mouseenter", load, { once: true });
    li.addEventListener("focusin", load, { once: true });
  });

  /* ---------- Cursor glow (default pointer + soft trailing light) ---------- */
  if (fine && !still) {
    var html = d.documentElement, glowEl = d.createElement("div");
    glowEl.className = "cur-glow"; glowEl.setAttribute("aria-hidden", "true");
    d.body.appendChild(glowEl);
    var mx = -500, my = -500, gx = mx, gy = my, running = false;
    var loop = function () {
      gx += (mx - gx) * 0.25; gy += (my - gy) * 0.25;
      glowEl.style.transform = "translate3d(" + gx + "px," + gy + "px,0)";
      if (Math.abs(mx - gx) + Math.abs(my - gy) > 0.3) w.requestAnimationFrame(loop); else running = false;
    };
    d.addEventListener("mousemove", function (e) {
      mx = e.clientX; my = e.clientY;
      if (!glowEl.classList.contains("on")) { gx = mx; gy = my; glowEl.classList.add("on"); }
      if (!running) { running = true; w.requestAnimationFrame(loop); }
    }, { passive: true });
    d.addEventListener("mouseover", function (e) {
      glowEl.classList.toggle("dark", !!e.target.closest(".dark,.band,.foot,.card__vis,.gallery,.console,.nav"));
      glowEl.classList.toggle("link", !!e.target.closest("a,button,summary,label,select,input,textarea,[role=tab],[data-add]"));
    });
    html.addEventListener("mouseleave", function () { glowEl.classList.remove("on"); });
  }

  /* ---------- Reveal + counters ---------- */
  function count(el) {
    var end = parseFloat(el.getAttribute("data-count")), dec = (el.getAttribute("data-count").split(".")[1] || "").length;
    var t0 = null, dur = 1600;
    function step(t) {
      if (!t0) t0 = t;
      var p = Math.min((t - t0) / dur, 1), e = 1 - Math.pow(1 - p, 3);
      el.textContent = (end * e).toFixed(dec);
      if (p < 1) w.requestAnimationFrame(step);
    }
    w.requestAnimationFrame(step);
  }
  if ("IntersectionObserver" in w) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        en.target.classList.add("in");
        if (en.target.hasAttribute("data-count")) count(en.target);
        io.unobserve(en.target);
      });
    }, { rootMargin: "0px 0px -8% 0px", threshold: 0.08 });
    $$(".rv,[data-count]").forEach(function (el) { io.observe(el); });
  } else {
    $$(".rv").forEach(function (el) { el.classList.add("in"); });
  }

  /* ---------- Cart (localStorage) ---------- */
  var KEY = "awsa_cart_v1";
  function read() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch (e) { return []; } }
  function write(c) { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {} badge(true); }
  function badge(bump) {
    var n = read().reduce(function (s, i) { return s + i.qty; }, 0);
    $$(".cart-count").forEach(function (b) {
      b.textContent = n;
      b.classList.toggle("has", n > 0);
      if (bump && n) { b.classList.remove("bump"); void b.offsetWidth; b.classList.add("bump"); }
    });
  }
  function add(item) {
    var c = read(), key = item.id + "|" + (item.variant || "");
    var f = c.filter(function (i) { return i.key === key; })[0];
    if (f) f.qty = Math.min(f.qty + item.qty, 999);
    else { item.key = key; c.push(item); }
    write(c);
    cartPop(key);
  }
  badge(false);

  // Quick add buttons (cards, plans)
  d.addEventListener("click", function (e) {
    var b = e.target.closest("[data-add]");
    if (!b) return;
    e.preventDefault();
    var form = b.closest("[data-buy]") || (b.hasAttribute("data-main") ? $("[data-buy]") : null); // article button uses the chosen option
    var item = { id: b.dataset.id, name: b.dataset.name, price: parseFloat(b.dataset.price), mono: b.dataset.mono, logo: b.dataset.logo, url: b.dataset.url, variant: b.dataset.variant || "", qty: 1 };
    if (form) {
      var v = $("input[name=variant]:checked", form);
      if (v) { item.variant = v.value; item.price = parseFloat(v.dataset.price); }
      var q = $(".qty input", form);
      if (q) item.qty = Math.max(1, parseInt(q.value, 10) || 1);
    }
    add(item);
  });

  /* ---------- Qty steppers ---------- */
  d.addEventListener("click", function (e) {
    var b = e.target.closest(".qty button");
    if (!b) return;
    var inp = $("input", b.parentNode), v = (parseInt(inp.value, 10) || 1) + (b.dataset.step === "-" ? -1 : 1);
    inp.value = Math.max(1, Math.min(999, v));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
  });

  /* ---------- Product page: variants + tabs ---------- */
  var buy = $("[data-buy]");
  if (buy) {
    var out = $("[data-price-out]");
    buy.addEventListener("change", function (e) {
      if (e.target.name === "variant" && out) out.textContent = money(parseFloat(e.target.dataset.price));
    });
  }
  $$(".tabs").forEach(function (t) {
    var btns = $$(".tabs__nav button", t);
    btns.forEach(function (b) {
      b.addEventListener("click", function () {
        btns.forEach(function (x) {
          var on = x === b;
          x.setAttribute("aria-selected", on);
          x.tabIndex = on ? 0 : -1;
          $("#" + x.getAttribute("aria-controls")).hidden = !on;
        });
      });
      b.addEventListener("keydown", function (e) {
        var i = btns.indexOf(b), n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
        if (n === null) return;
        n = (n + btns.length) % btns.length;
        btns[n].focus(); btns[n].click();
      });
    });
  });

  /* ---------- Shop: filter + sort ---------- */
  var grid = $("[data-shop]");
  if (grid) {
    var cards = $$(".card", grid), sel = $("#sort"), cnt = $("[data-count-out]"), cur = "all";
    var params = new URLSearchParams(w.location.search);
    if (params.get("cat")) cur = params.get("cat");
    function apply() {
      var vis = cards.filter(function (c) { var ok = cur === "all" || c.dataset.cat === cur; c.hidden = !ok; return ok; });
      var m = sel ? sel.value : "default";
      var sorted = cards.slice().sort(function (a, b) {
        if (m === "low") return a.dataset.price - b.dataset.price;
        if (m === "high") return b.dataset.price - a.dataset.price;
        if (m === "name") return a.dataset.name.localeCompare(b.dataset.name);
        return a.dataset.order - b.dataset.order;
      });
      sorted.forEach(function (c) { grid.appendChild(c); });
      if (cnt) cnt.textContent = "Showing " + vis.length + " of " + cards.length + " products";
      $$("[data-filter]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.filter === cur); });
    }
    $$("[data-filter]").forEach(function (b) {
      b.addEventListener("click", function () {
        cur = b.dataset.filter; apply();
        var u = new URL(w.location.href);
        if (cur === "all") u.searchParams.delete("cat"); else u.searchParams.set("cat", cur);
        history.replaceState(null, "", u);
      });
    });
    if (sel) sel.addEventListener("change", apply);
    apply();
  }

  /* ---------- Order summary helpers (cart + checkout) ---------- */
  var ICO = {
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="1"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z"/></svg>',
    key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="15" r="4"/><path d="m10.8 12.2 9-9M17 6l2.5 2.5M14.5 8.5 17 11"/></svg>',
    shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.4 8.4 8 9 4.6-.6 8-4 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-3.2 3.7M6.5 7.6C4.3 9.2 3 12 3 12s4 6 9 6c1.4 0 2.7-.4 3.9-1"/></svg>',
    head: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1"/><rect x="17" y="14" width="4" height="6" rx="1"/></svg>',
    star: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2 3 6.9 7.4.6-5.6 4.9 1.7 7.3L12 17.8l-6.5 3.9 1.7-7.3L1.6 9.5 9 8.9z"/></svg>'
  };
  // Carts saved before logos existed: work the logo out from the product id
  var LOGO_FIX = { "akamai-connected": "akamai", "atlantic-cloud": "atlantic-net.webp", "heroku-cloud": "heroku", "oracle-cloud": "oracle", "ovh-cloud": "ovh", "civo-cloud": "civo" };
  /* product link for a cart line; upgrades links saved before clean URLs */
  function cartUrl(i) {
    var u = i.url || "shop/";
    return u.replace(/-accounts?(\.html|\/)$/, "-accounts/").replace(/\.html$/, "/");
  }
  function logoOf(i) {
    if (i.logo) return i.logo;
    if (!i.id) return "";
    if (i.id.indexOf("buy-") !== 0) return "aws.svg";
    var k = i.id.replace(/^buy-|-accounts?$/g, ""), f = LOGO_FIX[k] || k;
    return f.indexOf(".") > -1 ? f : f + ".svg";
  }
  function logoTile(i) {
    var f = logoOf(i);
    return '<span class="oitem__logo">' + (f ? '<img src="' + root + 'assets/img/logos/' + esc(f) + '" alt="" width="34" height="34">' : '<em>' + esc(i.mono || "") + '</em>') + '</span>';
  }
  function orderItems(c) {
    return '<div class="oitems">' + c.map(function (i) {
      return '<div class="oitem">' + logoTile(i) + '<div class="oitem__info"><b>' + esc(i.name) + '</b><small>' + (i.variant ? esc(i.variant) + ' · ' : '') + 'Qty ' + i.qty + '</small><span class="oitem__tags"><i>' + ICO.shield + 'Verified</i><i>' + ICO.bolt + 'Instant</i></span></div><b class="oitem__price">' + money(i.price * i.qty) + '</b></div>';
    }).join("") + '</div>';
  }
  function trustBlock() {
    var row = function (ic, t, s) { return '<li><span class="trust__ic">' + ic + '</span><div><b>' + t + '</b><small>' + s + '</small></div></li>'; };
    return '<div class="trust">' +
      '<div class="trust__rate"><span class="trust__stars">' + ICO.star + ICO.star + ICO.star + ICO.star + ICO.star + '</span><b>4.9/5</b><span>1246+ reviews · 2567+ accounts sold</span></div>' +
      '<ul>' +
      row(ICO.bolt, "Instant delivery", "Login details sent the moment payment confirms") +
      row(ICO.key, "Only login guarantee", "Login fails at delivery? We replace it free") +
      row(ICO.shield, "Fully verified accounts", "Every account is checked before it ships") +
      row(ICO.eye, "Private crypto payment", "No card details, no personal data stored") +
      row(ICO.head, "24/7 human support", "Telegram, WhatsApp & email — replies in minutes") +
      '</ul>' +
      '<div class="trust__pay"><span>Pay with</span>' + ["usdt", "btc", "eth", "sol", "bnb", "trx"].map(function (x) { return '<img src="' + root + 'assets/img/coins/' + x + '.svg" alt="' + x.toUpperCase() + '" width="26" height="26">'; }).join("") + '<span class="trust__ssl">' + ICO.lock + 'SSL encrypted</span></div>' +
      '</div>';
  }
  var sumHead = function (title) { return '<div class="sum__head"><h2>' + title + '</h2><span class="sum__secure">' + ICO.lock + 'Secure checkout</span></div>'; };

  /* ---------- Cart popup (after "Add to cart" and from the header cart icon) ---------- */
  var pop;
  function popRender(newKey) {
    var c = read(), n = c.reduce(function (s, i) { return s + i.qty; }, 0), t = totals(c);
    if (!c.length) { pop.close(); return; }
    var X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    // newest item first, so what was just added is always in view
    var rows = c.slice().sort(function (a, b) { return (b.key === newKey) - (a.key === newKey); });
    pop.innerHTML = '<div class="pop__head"><h2 id="pop-t">' + (newKey ? '<span class="pop__ok"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span>Added to cart' : 'Your cart') + '</h2><button type="button" class="pop__x" data-pop-close aria-label="Close">' + X + '</button></div>' +
      '<div class="pop__list">' + rows.map(function (i) {
        return '<div class="pop__item' + (i.key === newKey ? ' is-new' : '') + '">' + logoTile(i) + '<div class="oitem__info"><b>' + esc(i.name) + '</b><small>' + (i.variant ? esc(i.variant) + ' · ' : '') + 'Qty ' + i.qty + '</small><button type="button" class="pop__rm" data-pop-rm="' + esc(i.key) + '" aria-label="Remove ' + esc(i.name) + '">Remove</button></div><b class="oitem__price">' + money(i.price * i.qty) + '</b></div>';
      }).join("") + '</div>' +
      '<div class="pop__foot">' + (t.off ? '<p class="pop__off"><span>Discount (' + esc(t.code) + ')</span><span>−' + money(t.off) + '</span></p>' : '') +
      '<p class="pop__total"><span>Total · ' + n + (n === 1 ? ' item' : ' items') + '</span><b>' + money(t.total) + '</b></p>' +
      '<a class="btn btn--glow btn--block" href="' + root + 'checkout/">' + ICO.lock + 'Checkout</a>' +
      '<div class="pop__links"><a href="' + root + 'cart/">View cart</a><button type="button" data-pop-close>Continue shopping</button></div></div>';
  }
  function cartPop(newKey) {
    if (!pop) {
      pop = d.createElement("dialog");
      pop.className = "pop";
      pop.setAttribute("aria-labelledby", "pop-t");
      d.body.appendChild(pop);
      pop.addEventListener("click", function (e) {
        var rm = e.target.closest("[data-pop-rm]");
        if (rm) { write(read().filter(function (i) { return i.key !== rm.dataset.popRm; })); popRender(); return; }
        if (e.target === pop || e.target.closest("[data-pop-close]")) pop.close(); // backdrop or close buttons
      });
    }
    if (!pop.showModal) { w.location.href = root + "cart/"; return; } // very old browsers
    popRender(newKey);
    if (!pop.open) pop.showModal();
  }
  // Header cart icon opens the popup; on the cart/checkout pages or with an empty cart it stays a normal link
  d.addEventListener("click", function (e) {
    var a = e.target.closest("a");
    if (!a || !$(".cart-count", a) || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!read().length || $("[data-cart]") || $("[data-checkout]")) return;
    e.preventDefault();
    cartPop();
  });

  /* ---------- Cart page ---------- */
  var COUPONS = {}; // your own codes, e.g. { SAVE10: 0.1 } for 10% off. Anyone can read them in this file.
  function totals(c) {
    var sub = c.reduce(function (s, i) { return s + i.price * i.qty; }, 0);
    var code = sessionStorage.getItem("awsa_coupon"), off = code && COUPONS[code] ? sub * COUPONS[code] : 0;
    return { sub: sub, off: off, total: sub - off, code: off ? code : "" };
  }
  var cartRoot = $("[data-cart]");
  function renderCart() {
    var c = read();
    if (!c.length) {
      cartRoot.innerHTML = '<div class="empty"><p class="display h-md">Your cart is <em>empty</em>.</p><p style="margin-top:1rem">Pick a verified account to get started.</p><p style="margin-top:2rem"><a class="btn btn--ink" href="' + root + 'shop/">Browse the shop</a></p></div>';
      return;
    }
    var t = totals(c);
    cartRoot.innerHTML = '<div class="cart"><div class="sticky"><div class="citems">' + c.map(function (i, n) {
      var lf = logoOf(i); return '<div class="citem"><a class="citem__vis' + (lf ? ' has-logo' : '') + '" href="' + root + esc(cartUrl(i)) + '">' + (lf ? '<img src="' + root + 'assets/img/logos/' + esc(lf) + '" alt="" width="40" height="40">' : esc(i.mono || "")) + '</a><div><h3><a href="' + root + esc(cartUrl(i)) + '">' + esc(i.name) + '</a></h3><small>' + (i.variant ? esc(i.variant) + " · " : "") + money(i.price) + ' each</small><div class="citem__act"><div class="qty" data-i="' + n + '"><button type="button" data-step="-" aria-label="Decrease">−</button><input type="number" min="1" max="999" value="' + i.qty + '" aria-label="Quantity"><button type="button" data-step="+" aria-label="Increase">+</button></div><button class="rm" data-rm="' + n + '">Remove</button></div></div><div class="citem__price">' + money(i.price * i.qty) + '</div></div>';
    }).join("") + '</div><p style="margin-top:1.5rem"><a class="link" href="' + root + 'shop/">Continue shopping <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 17 17 7M8 7h9v9"/></svg></a></p></div>' +
      '<aside class="summary">' + sumHead("Summary") + '<div class="pay__row"><span>Subtotal</span><b>' + money(t.sub) + '</b></div>' +
      (t.off ? '<div class="pay__row"><span>Coupon ' + esc(t.code) + '</span><b>−' + money(t.off) + '</b></div>' : "") +
      '<div class="pay__row"><span>Delivery</span><b class="ok">Instant · Free</b></div><div class="total"><span class="mono">Total</span><b>' + money(t.total) + '</b></div>' +
      '<form class="coupon" data-coupon><label class="sr-only" for="cc">Coupon code</label><input id="cc" class="input" placeholder="Coupon code" autocomplete="off"><button class="btn btn--line">Apply</button></form>' +
      '<a class="btn btn--glow btn--block" href="' + root + 'checkout/">Proceed to checkout <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M7 17 17 7M8 7h9v9"/></svg></a>' +
      trustBlock() + '</aside></div>';
  }
  if (cartRoot) {
    renderCart();
    cartRoot.addEventListener("change", function (e) {
      var q = e.target.closest(".qty");
      if (!q) return;
      var c = read(), i = +q.dataset.i;
      c[i].qty = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1));
      write(c); renderCart();
    });
    cartRoot.addEventListener("click", function (e) {
      var r = e.target.closest("[data-rm]");
      if (!r) return;
      var c = read(); c.splice(+r.dataset.rm, 1); write(c); renderCart();
    });
    cartRoot.addEventListener("submit", function (e) {
      if (!e.target.matches("[data-coupon]")) return;
      e.preventDefault();
      var code = $("#cc").value.trim().toUpperCase();
      if (COUPONS[code]) { sessionStorage.setItem("awsa_coupon", code); renderCart(); }
      else { $("#cc").value = ""; $("#cc").placeholder = "Invalid code"; }
    });
  }

  /* ---------- Checkout → payment page ---------- */
  var co = $("[data-checkout]");
  if (co) {
    var c = read(), sum = $("[data-summary]");
    if (!c.length) {
      co.innerHTML = '<div class="empty"><p class="display h-md">Nothing to check out <em>yet</em>.</p><p style="margin-top:2rem"><a class="btn btn--ink" href="' + root + 'shop/">Browse the shop</a></p></div>';
    } else {
      var t = totals(c);
      sum.innerHTML = sumHead("Your order") + orderItems(c) +
        '<div class="pay__row"><span>Subtotal</span><b>' + money(t.sub) + '</b></div>' +
        (t.off ? '<div class="pay__row"><span>Coupon ' + esc(t.code) + '</span><b>−' + money(t.off) + '</b></div>' : "") +
        '<div class="pay__row"><span>Delivery</span><b class="ok">Instant · Free</b></div>' +
        '<div class="total"><span class="mono">Total</span><b>' + money(t.total) + '</b></div>' + trustBlock();
      $("form", co).addEventListener("submit", function (e) {
        e.preventDefault();
        var em = $("#em", co);
        if (!em.checkValidity()) { em.reportValidity(); return; }
        c = read(); t = totals(c);
        if (!c.length) { w.location.reload(); return; }
        var order = {
          id: "AWS-" + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase(),
          total: Math.round(t.total * 100) / 100, email: em.value.trim(), handle: $("#tgh", co).value.trim(), coin: $("input[name=coin]:checked", co).value,
          items: c.map(function (i) { return { name: i.name, variant: i.variant, qty: i.qty, price: i.price }; })
        };
        try { localStorage.setItem("awsa_order_v1", JSON.stringify(order)); } catch (err) {}
        w.location.href = root + "pay/";
      });
    }
  }

  /* ---------- Contact form → email (api/notify.php) ---------- */
  $$("[data-contact]").forEach(function (f) {
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var m = $(".form-msg", f), b = $("button", f), v = function (s) { return $(s, f).value.trim(); };
      var say = function (t, bad) { m.textContent = t; m.classList.toggle("is-bad", !!bad); m.classList.add("show"); b.disabled = false; };
      b.disabled = true;
      fetch(f.getAttribute("action"), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ event: "contact", name: v("#n"), email: v("#e"), subject: v("#s"), message: v("#m"), website: v("[name=website]") }) })
        .then(function (r) { if (!r.ok) throw Error(r.status); return r.json(); })
        .then(function (j) { if (!j.ok) throw Error("failed"); f.reset(); say("Thank you. Your message is sent, and we will reply by email."); })
        .catch(function () { say("Your message could not be sent. Please write to us on Telegram or WhatsApp.", true); });
    });
  });

  /* ---------- Footer: wordmark spotlight + back to top ---------- */
  var wmF = $(".wm__f");
  if (wmF && fine) {
    $(".wm").addEventListener("mousemove", function (e) {
      var r = wmF.getBoundingClientRect();
      wmF.style.setProperty("--wx", (e.clientX - r.left) + "px");
      wmF.style.setProperty("--wy", (e.clientY - r.top) + "px");
    });
  }
  $$("[data-top]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      e.preventDefault();
      w.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
    });
  });

  /* ---------- Article table of contents: highlight current section ---------- */
  var tocLinks = $$(".art__toc a");
  if (tocLinks.length) {
    var heads = tocLinks.map(function (a) { return d.getElementById(a.getAttribute("href").slice(1)); });
    var tocBox = d.querySelector(".art__toc"), tocOn = -1, tocTick = false;
    var tocUpdate = function () {
      tocTick = false;
      var cur = -1;
      for (var i = 0; i < heads.length; i++) { if (heads[i] && heads[i].getBoundingClientRect().top < 160) cur = i; else break; }
      if (cur === tocOn) return;
      tocOn = cur;
      tocLinks.forEach(function (a, j) { a.classList.toggle("is-on", j === cur); });
      var on = tocLinks[cur];
      if (on && tocBox.scrollHeight > tocBox.clientHeight) { // keep the active entry visible in a scrolling list
        var t = on.offsetTop - tocBox.offsetTop;
        if (t < tocBox.scrollTop || t > tocBox.scrollTop + tocBox.clientHeight - 40) tocBox.scrollTop = t - tocBox.clientHeight / 3;
      }
    };
    w.addEventListener("scroll", function () { if (!tocTick) { tocTick = true; requestAnimationFrame(tocUpdate); } }, { passive: true });
    tocUpdate();
  }

  /* ---------- Footer year ---------- */
  $$("[data-year]").forEach(function (y) { y.textContent = new Date().getFullYear(); });
})();

/* AWSAccounts — crypto payment page (vanilla, no dependencies)
   Payments go straight to the shop's own wallets. This page asks public blockchain
   services whether the exact amount has arrived. It runs in the buyer's browser, so
   ALWAYS check your own wallet before delivering an order. */
(function () {
  "use strict";
  var d = document, w = window;
  var app = d.getElementById("pay"), cfg = JSON.parse(d.getElementById("pay-cfg").textContent);
  var root = d.documentElement.getAttribute("data-root") || "";
  var ORDER = "awsa_order_v1", CART = "awsa_cart_v1", LOCK = 30 * 60 * 1000;
  var $ = function (s) { return app.querySelector(s); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var usd = function (n) { return "$" + Number(n).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }); };
  var coinOf = function (id) { return cfg.coins.filter(function (c) { return c.id === id; })[0] || cfg.coins[0]; };
  var order = null;
  try { order = JSON.parse(localStorage.getItem(ORDER)); } catch (e) {}
  function save() { try { localStorage.setItem(ORDER, JSON.stringify(order)); } catch (e) {} }

  if (!order || !order.id || !(order.total > 0)) {
    app.innerHTML = '<div class="px-empty"><h2 class="px-h">No payment <em>waiting</em></h2><p>Add an account to your cart and check out to get a payment address.</p><a class="btn btn--glow" href="' + root + 'shop/">Browse the shop</a></div>';
    return;
  }

  /* ---------- Network helpers ---------- */
  function getJSON(url, body) {
    var c = w.AbortController ? new AbortController() : null, t = setTimeout(function () { if (c) c.abort(); }, 12000);
    var o = c ? { signal: c.signal } : {};
    if (body) { o.method = "POST"; o.headers = { "content-type": "application/json" }; o.body = JSON.stringify(body); }
    return fetch(url, o).then(function (r) { if (!r.ok) throw Error("HTTP " + r.status); return r.json(); })
      .then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
  }
  // try each service in turn until one answers
  function first(urls, run) {
    return run(urls[0]).catch(function (e) { if (urls.length < 2) throw e; return first(urls.slice(1), run); });
  }
  var RPC = {
    eth: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"],
    bsc: ["https://bsc-rpc.publicnode.com", "https://bsc-dataseed.bnbchain.org"],
    sol: ["https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com"]
  };
  function rpc(chain, method, params) {
    return first(RPC[chain], function (u) {
      return getJSON(u, { jsonrpc: "2.0", id: 1, method: method, params: params }).then(function (j) { if (j.error) throw Error(j.error.message); return j.result; });
    });
  }
  // TronGrid's free service refuses fast calls: one at a time, 1.5 s apart, with one retry after a refusal
  var tronQ = Promise.resolve(), wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  function tron(path, body) {
    var run1 = function () { return getJSON(TRON + path, body); };
    var p = tronQ.then(run1).catch(function (e) { if (!/HTTP 4(29|03)/.test(e.message)) throw e; return wait(6500).then(run1); });
    tronQ = p.then(function () { return wait(1500); }, function () { return wait(1500); });
    return p;
  }
  var hex = function (n) { return "0x" + n.toString(16); };
  var TRON = "https://api.trongrid.io", BTC = ["https://blockstream.info/api", "https://mempool.space/api"];
  var TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
  var same = function (a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); };

  /* ---------- Live prices ---------- */
  var rates = null, ratesAt = 0;
  function loadRates() {
    if (rates && Date.now() - ratesAt < 60000) return Promise.resolve(rates);
    var list = cfg.coins.filter(function (c) { return c.gecko; });
    return getJSON("https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&ids=" + list.map(function (c) { return c.gecko; }).join(",")).then(function (j) {
      var r = {}; list.forEach(function (c) { r[c.id] = j[c.gecko].usd; }); return r;
    }).catch(function () {
      return getJSON("https://data-api.binance.vision/api/v3/ticker/price?symbols=" + encodeURIComponent(JSON.stringify(list.map(function (c) { return c.sym + "USDT"; })))).then(function (j) {
        var r = {}; list.forEach(function (c) { r[c.id] = +j.filter(function (x) { return x.symbol === c.sym + "USDT"; })[0].price; }); return r;
      });
    }).then(function (r) {
      list.forEach(function (c) { if (!(r[c.id] > 0 && isFinite(r[c.id]))) throw Error("bad price"); });
      rates = r; ratesAt = Date.now(); return r;
    });
  }

  /* ---------- Quotes: each order gets its own exact amount, so a payment can be matched to it ---------- */
  var fmt = function (n, dp) { var s = String(n); while (s.length <= dp) s = "0" + s; return s.slice(0, -dp) + "." + s.slice(-dp); };
  var toUnits = function (n, c) { return BigInt(String(n) + new Array(c.dec - c.dp + 1).join("0")); };
  var fromUnits = function (u, c) { return fmt(u.toString(), c.dec).replace(/\.?0+$/, ""); };
  function quote(c) {
    var q = (order.quotes || []).filter(function (x) { return x.coin === c.id && x.exp > Date.now(); }).pop();
    if (q) return Promise.resolve(q);
    return (c.gecko ? loadRates() : Promise.resolve({})).then(function (r) {
      var rate = c.gecko ? r[c.id] : 1;
      var n = Math.ceil(+(order.total / rate * Math.pow(10, c.dp)).toFixed(4)) + 1 + Math.floor(Math.random() * c.jit);
      var q = { coin: c.id, n: n, rate: rate, at: Date.now(), exp: Date.now() + LOCK };
      return (RPC[c.chain] && c.chain !== "sol" ? rpc(c.chain, "eth_blockNumber", []).then(function (b) { q.block = parseInt(b, 16); }, function () {}) : Promise.resolve()).then(function () {
        var again = order.quotes && order.quotes.length;
        order.quotes = (order.quotes || []).concat(q).slice(-20); save();
        if (again && order.coin === c.id) notify("new_amount");
        return q;
      });
    });
  }
  // older quotes stay valid for matching, so a late payment is still recognised
  function myQuotes(c) { return order.quotes.filter(function (q) { return q.coin === c.id; }); }
  function matches(c, units) { return myQuotes(c).some(function (q) { return toUnits(q.n, c) === units; }); }
  function since(c) { return myQuotes(c)[0].at - 60000; }

  /* ---------- Look up one transaction → { units, conf, done, time } or null when unknown ---------- */
  function lookup(c, tx) {
    if (c.chain === "btc") return first(BTC, function (u) {
      return Promise.all([getJSON(u + "/tx/" + tx), fetch(u + "/blocks/tip/height").then(function (r) { return r.text(); })]);
    }).then(function (a) {
      var t = a[0], sum = BigInt(0);
      t.vout.forEach(function (o) { if (o.scriptpubkey_address === c.addr) sum += BigInt(o.value); });
      var conf = t.status.confirmed ? Math.max(1, a[1] - t.status.block_height + 1) : 0;
      return { units: sum, conf: conf, done: conf >= c.conf, time: t.status.confirmed ? t.status.block_time * 1000 + 3600000 : Date.now() }; // block times can run early
    });
    if (c.chain === "tron") {
      if (c.token) return tron("/v1/transactions/" + tx + "/events").then(function (j) {
        var sum = BigInt(0), time = 0, seen = (j.data || []).length;
        (j.data || []).forEach(function (e) {
          if (e.event_name === "Transfer" && e.contract_address === c.token && same(String(e.result.to).replace(/^0x/, ""), c.hex)) { sum += BigInt(e.result.value); }
          time = e.block_timestamp;
        });
        if (!seen) return null;
        return tronAge(sum, time, j.meta && j.meta.at);
      });
      return Promise.all([tron("/wallet/gettransactionbyid", { value: tx }), tron("/wallet/gettransactioninfobyid", { value: tx })]).then(function (a) {
        if (!a[0].raw_data || !a[1].blockTimeStamp) return null;
        var k = a[0].raw_data.contract[0], v = k.parameter.value;
        var ok = k.type === "TransferContract" && same(v.to_address, "41" + c.hex) && a[0].ret[0].contractRet === "SUCCESS";
        return tronAge(ok ? BigInt(v.amount) : BigInt(0), a[1].blockTimeStamp, Date.now());
      });
    }
    if (c.chain === "sol") return rpc("sol", "getTransaction", [tx, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 255 }]).then(function (t) {
      if (!t) return null;
      var i = t.transaction.message.accountKeys.map(function (k) { return k.pubkey; }).indexOf(c.addr);
      var got = i < 0 || t.meta.err ? 0 : t.meta.postBalances[i] - t.meta.preBalances[i];
      return rpc("sol", "getSignatureStatuses", [[tx], { searchTransactionHistory: true }]).then(function (s) {
        var st = s.value[0] || {};
        return { units: BigInt(Math.max(0, got)), conf: st.confirmations || 0, done: st.confirmationStatus === "finalized", time: t.blockTime * 1000 };
      });
    });
    return Promise.all([rpc(c.chain, "eth_getTransactionByHash", [tx]), rpc(c.chain, "eth_getTransactionReceipt", [tx]), rpc(c.chain, "eth_blockNumber", [])]).then(function (a) {
      if (!a[0]) return null;
      var sum = BigInt(0);
      if (!a[1]) return { units: !c.token && same(a[0].to, c.addr) ? BigInt(a[0].value) : null, conf: 0, done: false, time: Date.now() };
      if (a[1].status === "0x1") {
        if (c.token) a[1].logs.forEach(function (l) { if (same(l.address, c.token) && l.topics[0] === TRANSFER && same(l.topics[2].slice(-40), c.addr.slice(2))) sum += BigInt(l.data); });
        else if (same(a[0].to, c.addr)) sum = BigInt(a[0].value);
      }
      var conf = parseInt(a[2], 16) - parseInt(a[1].blockNumber, 16) + 1;
      return rpc(c.chain, "eth_getBlockByNumber", [a[1].blockNumber, false]).then(function (b) {
        return { units: sum, conf: Math.max(conf, 0), done: conf >= c.conf, time: parseInt(b.timestamp, 16) * 1000 };
      });
    });
  }
  function tronAge(units, time, now) { // TRON is final after 19 blocks, about a minute
    var conf = Math.max(0, Math.min(19, Math.floor(((now || Date.now()) - time) / 3000)));
    return { units: units, conf: conf, done: conf >= 19, time: time };
  }

  /* ---------- Watch the wallet → transaction id when this order's exact amount arrives ---------- */
  var solSeen = {};
  function scan(c) {
    var from = since(c), hit = function (list) { return list.filter(function (t) { return matches(c, t.units); }).map(function (t) { return t.tx; })[0]; };
    if (c.chain === "btc") return first(BTC, function (u) { return getJSON(u + "/address/" + c.addr + "/txs"); }).then(function (l) {
      return hit(l.filter(function (t) { return !t.status.confirmed || t.status.block_time * 1000 + 3600000 > from; }).map(function (t) {
        return { tx: t.txid, units: t.vout.reduce(function (s, o) { return o.scriptpubkey_address === c.addr ? s + BigInt(o.value) : s; }, BigInt(0)) };
      }));
    });
    if (c.chain === "tron") return tron("/v1/accounts/" + c.addr + "/transactions" + (c.token ? "/trc20" : "") + "?only_to=true&limit=50&min_timestamp=" + from + (c.token ? "&contract_address=" + c.token : "")).then(function (j) {
      return hit((j.data || []).map(function (t) {
        if (c.token) return { tx: t.transaction_id, units: t.type === "Transfer" ? BigInt(t.value) : null };
        var k = t.raw_data && t.raw_data.contract[0];
        return { tx: t.txID, units: k && k.type === "TransferContract" && t.ret[0].contractRet === "SUCCESS" ? BigInt(k.parameter.value.amount) : null };
      }));
    });
    if (c.chain === "sol") return rpc("sol", "getSignaturesForAddress", [c.addr, { limit: 20, commitment: "confirmed" }]).then(function (l) {
      var fresh = l.filter(function (s) { return !s.err && s.blockTime * 1000 > from && !solSeen[s.signature]; }).slice(0, 5);
      return Promise.all(fresh.map(function (s) {
        return lookup(c, s.signature).then(function (t) { if (t) solSeen[s.signature] = 1; return { tx: s.signature, units: t && t.units }; });
      })).then(hit);
    });
    if (c.token) return rpc(c.chain, "eth_blockNumber", []).then(function (b) {
      var now = parseInt(b, 16), q = myQuotes(c)[0];
      return rpc(c.chain, "eth_getLogs", [{ fromBlock: hex(Math.max(q.block || 0, now - 9000)), toBlock: "latest", address: c.token, topics: [TRANSFER, null, "0x000000000000000000000000" + c.addr.slice(2).toLowerCase()] }]);
    }).then(function (l) { return hit(l.map(function (x) { return { tx: x.transactionHash, units: BigInt(x.data) }; })); });
    return scanCoin(c, hit);
  }
  // ETH and BNB: watch the balance. When it changes, find each block that changed it and read its transactions.
  function scanCoin(c, hit) {
    var bal = function (n) { return rpc(c.chain, "eth_getBalance", [c.addr, hex(n)]).then(function (x) { return BigInt(x); }); };
    var k = "w_" + c.id, mark = function (n) { order[k] = n; save(); };
    return rpc(c.chain, "eth_blockNumber", []).then(function (b) {
      var now = parseInt(b, 16) - 1, start = order[k] || (myQuotes(c)[0].block || now + 1) - 1;
      if (now <= start) { if (!order[k]) mark(start); return; }
      return bal(now).then(function (end) {
        var next = function (from, left) {                   // left: at most 12 changes per round, the rest next time
          return bal(from).then(function (was) {
            if (was === end) { mark(now); return; }
            if (!left) { mark(from); return; }
            var lo = from, hi = now;
            var step = function () {
              if (hi - lo <= 1) return Promise.resolve();
              var mid = (lo + hi) >> 1;
              return bal(mid).then(function (x) { if (x === was) lo = mid; else hi = mid; return step(); });
            };
            return step().then(function () { return rpc(c.chain, "eth_getBlockByNumber", [hex(hi), true]); }).then(function (bl) {
              return hit(bl.transactions.filter(function (t) { return t.to && same(t.to, c.addr); }).map(function (t) { return { tx: t.hash, units: BigInt(t.value) }; })) || next(hi, left - 1);
            });
          });
        };
        return next(start, 12);
      });
    });
  }

  /* ---------- Email the shop (api/notify.php) ---------- */
  function notify(event, tries) {
    if (!cfg.endpoint) return;
    var c = coinOf(order.coin), q = (order.quotes || []).filter(function (x) { return x.coin === c.id; }).pop();
    var body = { event: event, order: order.id, email: order.email, contact: order.handle, items: order.items, total_usd: order.total, coin: c.id, amount: order.got || (q ? fmt(q.n, c.dp) : ""), tx: order.tx || "" };
    getJSON(cfg.endpoint, body).then(function (j) { if (!j.ok) throw Error("not sent"); }).catch(function (e) {
      if (!/HTTP 4/.test(e.message) && (tries || 0) < 3) setTimeout(function () { notify(event, (tries || 0) + 1); }, 15000);
    });
  }
  function itemText() { return order.items.map(function (i) { return i.qty + " x " + i.name + (i.variant ? " (" + i.variant + ")" : ""); }).join(", "); }

  /* ---------- View ---------- */
  var IC = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12"/><path d="M16 8V4H4v12h4"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3 2 20h20L12 3zM12 10v5M12 17.5v.5"/></svg>'
  };
  var icon = function (c) { return '<span class="px-ic"><img src="' + root + "assets/img/coins/" + c.icon + '.svg" alt="" width="32" height="32">' + (c.badge ? '<img class="px-ic__n" src="' + root + "assets/img/coins/" + c.badge + '.svg" alt="" width="14" height="14">' : "") + "</span>"; };
  var txUrl = function (c, tx) { return c.explorer + tx; };
  var cur = null, coin = coinOf(order.coin), timer = 0, poll = 0, run = 0;

  app.innerHTML = '<div class="px-grid"><section class="px-side" aria-label="Order">' +
    '<p class="px-k">Order ' + esc(order.id) + '</p><p class="px-total">' + usd(order.total) + '</p>' +
    '<ul class="px-items">' + order.items.map(function (i) { return "<li><span>" + esc(i.name) + "<small>" + (i.variant ? esc(i.variant) + " · " : "") + "Qty " + i.qty + "</small></span><b>" + usd(i.price * i.qty) + "</b></li>"; }).join("") + "</ul>" +
    '<div data-coins><h2 class="px-k" id="px-cl">Pay with</h2><div class="px-coins" role="radiogroup" aria-labelledby="px-cl">' + cfg.coins.map(function (c) {
      return '<label style="--c:' + c.color + '"><input type="radio" name="coin" value="' + c.id + '"' + (c === coin ? " checked" : "") + ">" + icon(c) + "<span><b>" + c.sym + "</b><small>" + c.net + "</small></span></label>";
    }).join("") + "</div></div>" +
    '<p class="px-to">Delivery to <b>' + esc(order.email) + "</b></p></section>" +
    '<section class="px-card" aria-label="Payment"><div data-main></div></section></div>';
  var main = $("[data-main]");

  function message() {
    var q = myQuotes(coin).pop();
    return "Hi! I paid for order " + order.id + ".\nItems: " + itemText() + "\nTotal: " + usd(order.total) + "\nPaid: " + (order.got || (q ? fmt(q.n, coin.dp) : "")) + " " + coin.sym + " (" + coin.net + ")" + (order.tx ? "\nTransaction: " + txUrl(coin, order.tx) : "") + "\nDelivery email: " + order.email;
  }
  function contact() {
    var m = encodeURIComponent(message());
    return '<div class="px-chat"><a class="btn px-tg" target="_blank" rel="noopener" href="' + cfg.telegram + "?text=" + m + '">Send on Telegram</a><a class="btn px-wa" target="_blank" rel="noopener" href="' + cfg.whatsapp + "?text=" + m + '">Send on WhatsApp</a></div>' +
      '<p class="px-fine">Or email <a href="mailto:' + cfg.email + "?subject=" + encodeURIComponent("Order " + order.id) + "&body=" + m + '">' + cfg.email + "</a></p>";
  }
  function steps(n) {
    return '<ol class="px-steps">' + ["Waiting", "Detected", "Confirmed"].map(function (t, i) { return '<li class="' + (i < n ? "is-done" : i === n ? "is-on" : "") + '"><i>' + (i < n ? IC.ok : i + 1) + "</i>" + t + "</li>"; }).join("") + "</ol>";
  }

  function show() {
    clearInterval(timer); clearTimeout(poll); run++;
    app.style.setProperty("--c", coin.color);
    $("[data-coins]").hidden = !!order.tx;
    if (order.tx) return paidView();
    var me = run;
    main.innerHTML = '<div class="px-load" role="status"><span></span>Getting the live ' + coin.sym + " price…</div>";
    quote(coin).then(function (q) { if (me === run) { cur = q; invoice(); } }, function () {
      if (me !== run) return;
      main.innerHTML = '<div class="px-load px-load--bad"><p>The live ' + coin.sym + ' price is not available right now. Try again, or pay with USDT.</p><button class="btn btn--glow" data-retry>Try again</button></div>';
    });
  }

  function invoice() {
    var amt = fmt(cur.n, coin.dp), a = coin.addr;
    main.innerHTML = steps(0) +
      '<div class="px-pay"><div class="px-qr"><i></i><i></i><i></i><i></i><svg viewBox="-2 -2 37 37" role="img" aria-label="QR code of the ' + coin.sym + ' address"><path fill="#fff" d="M-2-2h37v37H-2z"/><path fill="#171717" d="' + coin.qr + '"/></svg></div>' +
      '<div class="px-f"><p class="px-k">Send exactly</p><button class="px-amt" data-copy="' + amt + '"><b>' + amt + "</b><span>" + coin.sym + "</span>" + IC.copy + '</button><p class="px-rate">' + usd(order.total) + (coin.gecko ? " · 1 " + coin.sym + " = " + (cur.rate < 1 ? "$" + cur.rate.toFixed(4) : usd(cur.rate)) : "") + '</p>' +
      '<p class="px-k">To this ' + esc(coin.net) + ' address</p><button class="px-addr" data-copy="' + a + '"><span><b>' + a.slice(0, 6) + "</b>" + a.slice(6, -6) + "<b>" + a.slice(-6) + "</b></span>" + IC.copy + "</button></div></div>" +
      '<p class="px-warn">' + IC.warn + "<span>Send only <b>" + coin.sym + "</b> on the <b>" + esc(coin.netLong) + "</b> network. The full amount must arrive, so add any exchange fee on top.</span></p>" +
      '<div class="px-live"><svg class="px-ring" viewBox="0 0 44 44" aria-hidden="true"><circle cx="22" cy="22" r="19"/><circle data-ring cx="22" cy="22" r="19" pathLength="100"/></svg><div><b data-left></b><small data-state role="status">Watching the ' + esc(coin.netLong) + " network</small></div><button class=\"btn px-re\" data-renew hidden>Get a new amount</button></div>" +
      '<details class="px-tx"><summary>Already paid? Check it with your transaction ID</summary><form data-tx><label class="sr-only" for="txid">Transaction ID</label><input id="txid" placeholder="Paste the transaction ID" autocomplete="off" spellcheck="false" required><button class="btn btn--glow">Check</button></form><p class="px-msg" role="status" data-txmsg></p></details>';
    var tick = function () {
      var left = Math.max(0, cur.exp - Date.now()), s = Math.floor(left / 1000);
      $("[data-left]").textContent = left ? "Price held for " + Math.floor(s / 60) + ":" + ("0" + s % 60).slice(-2) : "Price expired";
      $("[data-ring]").style.strokeDashoffset = 100 - left / LOCK * 100;
      if (!left) { clearInterval(timer); $("[data-renew]").hidden = false; $("[data-state]").textContent = "Already sent it? We are still watching"; }
    };
    tick(); timer = setInterval(tick, 1000);
    watch(run);
  }

  function watch(me) {
    clearTimeout(poll);
    var next = function (ms) { if (me === run) poll = setTimeout(function () { watch(me); }, ms); };
    if (d.hidden) return next(20000);
    scan(coin).then(function (tx) {
      if (me !== run) return;
      if (tx) { found(tx); return; }
      if (cur.exp > Date.now()) $("[data-state]").textContent = "Watching the " + coin.netLong + " network";
      next(12000);
    }, function () {
      if (me !== run) return;
      if (cur.exp > Date.now()) $("[data-state]").textContent = "Network is busy, trying again";
      next(20000);
    });
  }

  function found(tx, got) {
    order.tx = tx; order.coin = coin.id; order.status = "seen"; if (got) order.got = got; save();
    try { localStorage.removeItem(CART); sessionStorage.removeItem("awsa_coupon"); } catch (e) {}
    notify("payment_detected"); show();
  }

  function paidView() {
    var me = run, ok = order.status === "paid";
    main.innerHTML = steps(ok ? 3 : 1) + '<div class="px-done' + (ok ? " is-ok" : "") + '"><div class="px-mark">' + IC.ok + '</div><h2 class="px-h">' + (ok ? "Payment <em>confirmed</em>" : "Payment <em>detected</em>") + '</h2><p role="status" data-conf>' + (ok ? "Send us your order below and we will deliver your account." : "Waiting for the " + esc(coin.netLong) + " network to confirm it.") + "</p>" +
      '<a class="px-link" target="_blank" rel="noopener" href="' + txUrl(coin, order.tx) + '">' + esc(order.tx.slice(0, 10)) + "…" + esc(order.tx.slice(-8)) + " ↗</a>" + contact() +
      (ok ? '<p class="px-fine"><a href="' + (root || "./") + '">Back to the shop</a></p>' : "") + "</div>";
    if (ok) return;
    var lost = 0, gone = function () { // cancelled or replaced on the network: go back to waiting
      if (++lost < 8) return false;
      delete order.tx; delete order.got; order.status = ""; save(); show(); return true;
    };
    var check = function () {
      if (me !== run) return;
      lookup(coin, order.tx).then(function (t) {
        if (me !== run) return;
        if ((!t || t.units === BigInt(0)) && gone()) return;
        if (t && t.done && t.units > BigInt(0)) { order.status = "paid"; save(); notify("payment_confirmed"); show(); return; }
        if (t) $("[data-conf]").textContent = "Confirmations: " + t.conf + (coin.conf ? " of " + coin.conf : "") + ". You can close this page and come back.";
        poll = setTimeout(check, coin.chain === "btc" ? 30000 : 6000);
      }, function (e) { if (me === run && !(/HTTP 404/.test(e.message) && gone())) poll = setTimeout(check, 15000); });
    };
    check();
  }

  /* ---------- Events ---------- */
  app.addEventListener("change", function (e) {
    if (e.target.name !== "coin") return;
    coin = coinOf(e.target.value); order.coin = coin.id; save(); show();
  });
  app.addEventListener("click", function (e) {
    var b = e.target.closest("[data-copy]");
    if (b) {
      var t = b.dataset.copy, done = function () { b.classList.add("is-copied"); setTimeout(function () { b.classList.remove("is-copied"); }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(done, function () { fallback(t); done(); }); else { fallback(t); done(); }
    }
    if (e.target.closest("[data-retry],[data-renew]")) show();
  });
  function fallback(t) { var a = d.createElement("textarea"); a.value = t; d.body.appendChild(a); a.select(); d.execCommand("copy"); a.remove(); }
  app.addEventListener("submit", function (e) {
    if (!e.target.matches("[data-tx]")) return;
    e.preventDefault();
    var out = $("[data-txmsg]"), me = run, say = function (t) { if (me === run) out.textContent = t; };
    var tx = $("#txid").value.trim().split(/[/#?]/).filter(Boolean).pop() || ""; // also accepts an explorer link
    if (coin.chain === "eth" || coin.chain === "bsc") tx = tx.toLowerCase();
    var good = coin.chain === "sol" ? /^[1-9A-HJ-NP-Za-km-z]{80,90}$/ : coin.chain === "btc" || coin.chain === "tron" ? /^[0-9a-fA-F]{64}$/ : /^0x[0-9a-f]{64}$/;
    if (!good.test(tx)) return say("That is not a " + coin.netLong + " transaction ID.");
    say("Checking…");
    lookup(coin, tx).then(function (t) {
      if (me !== run) return;
      if (!t || t.units === null) return say("Not found on the network yet. Wait a minute and check again.");
      if (t.units === BigInt(0)) return say("This transaction did not send " + coin.sym + " to our address. Check that you picked the right coin.");
      if (t.time < since(coin) - 240000) return say("This payment is older than your order. Please contact support.");
      var got = fromUnits(t.units, coin);
      if (!myQuotes(coin).some(function (q) { return t.units >= toUnits(q.n, coin); })) return say("We received " + got + " " + coin.sym + ", which is less than the full amount. Contact support with order " + order.id + " to finish it.");
      found(tx, got);
    }, function (e) { say(/HTTP 4(00|04)/.test(e.message) ? "Not found on the network yet. Wait a minute and check again." : "Could not reach the network. Please try again."); });
  });
  d.addEventListener("visibilitychange", function () { if (!d.hidden && !order.tx && cur && $("[data-left]")) watch(run); });

  if (!order.told) { order.told = 1; save(); quote(coin).then(function () { notify("order_created"); }, function () { notify("order_created"); }).then(show); } else show();
})();

/* Creator console: sign in with a Pick or Pass account (authorization code with PKCE on the shared sign-in page),
   then GET /creator/me. The token is kept for this tab only; after an hour the creator signs in again. */
(function () {
  'use strict';

  var AUTH = 'https://macletics.auth.us-east-1.amazoncognito.com';
  var CLIENT_ID = 'teqqnj086pnked5q86d0v0sis';   // public identifier of the Pick or Pass web client
  var API = 'https://api2.macletics.com';
  var REDIRECT = 'https://mindofmart.com/creators/console/';

  var status = document.getElementById('status');
  var signInButton = document.getElementById('sign-in');
  var signOutButton = document.getElementById('sign-out');
  var codes = document.getElementById('codes');
  var title = document.getElementById('title');
  var MINIMUM = 25;   // dollars cleared before a monthly payment is sent (services/creator_payouts.py)

  function base64url(bytes) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes)))
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function random() {
    return base64url(crypto.getRandomValues(new Uint8Array(32)));
  }

  // Text only, never HTML: names and codes come from the server.
  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function signedOut(message) {
    sessionStorage.removeItem('creator_token');
    codes.textContent = '';
    title.textContent = 'Creator console';
    status.textContent = message;
    signInButton.hidden = false;
    signOutButton.hidden = true;
  }

  function signIn() {
    var verifier = random();
    var state = random();
    sessionStorage.setItem('creator_verifier', verifier);
    sessionStorage.setItem('creator_state', state);
    crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)).then(function (hash) {
      location.assign(AUTH + '/oauth2/authorize?' + new URLSearchParams({
        response_type: 'code', client_id: CLIENT_ID, redirect_uri: REDIRECT, scope: 'openid email',
        state: state, code_challenge: base64url(hash), code_challenge_method: 'S256'
      }));
    });
  }

  function exchange(code, state) {
    var verifier = sessionStorage.getItem('creator_verifier');
    var expected = sessionStorage.getItem('creator_state');
    sessionStorage.removeItem('creator_verifier');
    sessionStorage.removeItem('creator_state');
    if (!verifier || state !== expected) return Promise.reject(new Error('state'));
    return fetch(AUTH + '/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code', client_id: CLIENT_ID, code: code, redirect_uri: REDIRECT,
        code_verifier: verifier
      })
    }).then(function (res) {
      if (!res.ok) throw new Error('token');
      return res.json();
    }).then(function (tokens) {
      sessionStorage.setItem('creator_token', tokens.id_token);
    });
  }

  function add(parent, tag, text, className) {
    var node = el(tag, text, className);
    parent.appendChild(node);
    return node;
  }

  function table(headings, rows) {
    var wrap = el('div', undefined, 'console-scroll');
    var out = add(wrap, 'table', undefined, 'console-table');
    var head = out.createTHead().insertRow();
    headings.forEach(function (t) { head.appendChild(el('th', t)); });
    var body = out.createTBody();
    rows.forEach(function (values) {
      var row = body.insertRow();
      values.forEach(function (v) { row.appendChild(el('td', String(v))); });
    });
    return wrap;
  }

  function money(amount) {
    return '$' + Number(amount).toFixed(2);
  }

  function monthName(key) {
    var parts = String(key).split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' });
  }

  var METHODS = { stripe: 'Stripe', ach: 'Bank transfer', zelle: 'Zelle', other: 'Other' };

  function panel(parent, heading, className) {
    var box = add(parent, 'div', undefined, 'console-panel' + (className ? ' ' + className : ''));
    if (heading) add(box, 'h3', heading);
    return box;
  }

  function copyButton(parent, label, text, className) {
    var button = add(parent, 'button', label, 'btn ' + className);
    button.type = 'button';
    button.addEventListener('click', function () {
      var done = function (message) {
        button.textContent = message;
        setTimeout(function () { button.textContent = label; }, 2000);
      };
      if (!navigator.clipboard) return done('Copy it by hand');
      navigator.clipboard.writeText(text).then(function () { done('Copied'); }, function () { done('Copy it by hand'); });
    });
  }

  function shareMessage(c) {
    return 'Use my code ' + c.code + ' in Pick or Pass for ' + c.offer.free_backtests +
      ' free back tests. https://pickorpassapp.com';
  }

  function codeCard(parent, c) {
    var card = add(parent, 'div', undefined, 'console-hero');
    var left = add(card, 'div');
    var head = add(left, 'div', undefined, 'console-hero-head');
    add(head, 'span', 'Your code', 'console-label');
    add(head, 'span', c.is_active ? 'Active' : 'Switched off', 'chip' + (c.is_active ? ' live' : ''));
    add(left, 'div', c.code, 'console-big-code');
    var actions = add(left, 'div', undefined, 'actions');
    copyButton(actions, 'Copy code', c.code, 'btn-amber');
    copyButton(actions, 'Copy share message', shareMessage(c), 'btn-line');

    var gives = add(card, 'div', undefined, 'console-gives');
    add(gives, 'span', 'What your followers get', 'console-label');
    var list = add(gives, 'ul');
    add(list, 'li', c.offer.free_backtests + ' free back tests when they enter your code');
    var extra = c.offer.extra_backtests_per_day || {};
    if (extra.baller) add(list, 'li', extra.baller + ' extra back tests a day on Baller');
    if (extra.franchise) add(list, 'li', extra.franchise + ' extra back tests a day on Franchise');
    add(gives, 'p', 'Message to share: “' + shareMessage(c) + '”', 'console-share');
  }

  function stats(parent, items) {
    var out = add(parent, 'dl', undefined, 'console-stats');
    items.forEach(function (item) {
      var stat = add(out, 'div');
      add(stat, 'dt', item[0]);
      add(stat, 'dd', String(item[1]));
      if (item[2]) add(stat, 'dd', item[2], 'console-note');
    });
  }

  function payoutPanel(parent, e) {
    var box = panel(parent, 'Next payment');
    var due = Number(e.due || 0);
    add(box, 'div', money(due), 'console-amount');
    var track = add(box, 'div', undefined, 'console-track');
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', money(due) + ' of the ' + money(MINIMUM) + ' minimum');
    add(track, 'div').style.width = Math.max(0, Math.min(100, due / MINIMUM * 100)) + '%';
    add(box, 'p', due >= MINIMUM ? 'Over the ' + money(MINIMUM) + ' minimum. It goes out with the next monthly payment.'
      : money(MINIMUM - Math.max(0, due)) + ' more to reach the ' + money(MINIMUM) + ' minimum.', 'muted');
    add(box, 'p', 'Before your first payment we need your W-9 (US) or W-8BEN (outside the US). ' +
      'Write to administration@mindofmart.com.', 'console-fine');
  }

  function howPaid(parent) {
    var box = panel(parent, 'How you get paid');
    var steps = add(box, 'ol', undefined, 'console-steps');
    [['Someone subscribes', 'You earn on what we receive after store fees and tax.'],
     ['The payment is held', 'It clears after a hold. A refunded payment earns nothing.'],
     ['We pay you monthly', 'Once ' + money(MINIMUM) + ' or more has cleared. A refund after you were paid comes out of the next one.']]
      .forEach(function (step) {
        var item = add(steps, 'li');
        add(item, 'strong', step[0]);
        add(item, 'span', step[1]);
      });
  }

  function chart(parent, months) {
    var box = panel(parent, 'Sign-ups by month', 'console-wide');
    if (!months.length) {
      add(box, 'p', 'Nobody has entered your code yet. Copy your share message above and post it.', 'muted');
      return;
    }
    var shown = months.slice(0, 12).reverse();
    var top = Math.max.apply(null, shown.map(function (m) { return m.redeemed; }).concat([1]));
    var plot = add(box, 'div', undefined, 'console-chart');
    shown.forEach(function (m) {
      var column = add(plot, 'div', undefined, 'console-column');
      var bars = add(column, 'div', undefined, 'console-bars');
      [['redeemed', m.redeemed], ['paid', m.paid]].forEach(function (bar) {
        var holder = add(bars, 'div', undefined, 'console-bar ' + bar[0]);
        add(holder, 'span', String(bar[1]));
        add(holder, 'i').style.height = (bar[1] / top * 120) + 'px';
      });
      add(column, 'div', monthName(m.month), 'console-month');
    });
    var key = add(box, 'div', undefined, 'console-key');
    add(key, 'span', 'Entered your code', 'redeemed');
    add(key, 'span', 'Became paid subscribers', 'paid');
  }

  function history(parent, e) {
    var earned = panel(parent, 'Earnings by month');
    if (e.months.length) {
      earned.appendChild(table(['Month', 'Earned', 'On hold'],
        e.months.map(function (m) { return [monthName(m.month), money(m.earned), money(m.on_hold)]; })));
    } else {
      add(earned, 'p', 'Earnings show here after a follower’s first paid month.', 'muted');
    }
    var paid = panel(parent, 'Payments to you');
    if (e.payouts && e.payouts.length) {
      paid.appendChild(table(['Date', 'Amount', 'Sent by'],
        e.payouts.map(function (p) { return [p.paid_on, money(p.amount),
          (METHODS[p.method] || p.method) + (p.card_fee ? ' (debit card fee ' + money(p.card_fee) + ' taken off)' : '')]; })));
    } else {
      add(paid, 'p', 'No payments yet.', 'muted');
    }
  }

  function show(list) {
    codes.textContent = '';
    title.textContent = 'Welcome, ' + list[0].name;
    list.forEach(function (c) {
      var box = add(codes, 'div', undefined, 'console-code');
      var e = c.earnings || { earned: 0, on_hold: 0, paid: 0, due: 0, months: [], payouts: [] };
      codeCard(box, c);
      var rate = c.redeemed ? Math.round(c.paid_subscribers / c.redeemed * 100) + '% of those who entered it' : '';
      stats(box, [['Entered your code', c.redeemed], ['Paid subscribers', c.paid_subscribers, rate],
        ['Earned so far', money(e.earned), Number(e.on_hold) ? money(e.on_hold) + ' still on hold' : ''],
        ['Paid to you', money(e.paid || 0)]]);
      var grid = add(box, 'div', undefined, 'console-grid');
      chart(grid, c.months);
      payoutPanel(grid, e);
      howPaid(grid);
      history(grid, e);
      add(box, 'p', 'Amounts are in US dollars and are estimates until paid. Questions: administration@mindofmart.com.',
        'console-fine');
    });
    status.textContent = 'How your code is doing.';
  }

  function load() {
    var token = sessionStorage.getItem('creator_token');
    if (!token) return signedOut('Sign in with the Pick or Pass account your code is linked to.');
    signInButton.hidden = true;
    signOutButton.hidden = false;
    status.textContent = 'Loading…';
    fetch(API + '/creator/me', { headers: { Authorization: 'Bearer ' + token } }).then(function (res) {
      if (res.status === 401) return signedOut('Your sign-in has ended. Please sign in again.');
      if (res.status === 404) {
        status.textContent = 'This account has no creator code. If it should, write to administration@mindofmart.com.';
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      return res.json().then(function (data) { show(data.codes); });
    }).catch(function () {
      status.textContent = 'Your numbers could not be loaded. Please try again in a moment.';
    });
  }

  signInButton.addEventListener('click', signIn);
  signOutButton.addEventListener('click', function () {
    sessionStorage.removeItem('creator_token');
    location.assign(AUTH + '/logout?' + new URLSearchParams({ client_id: CLIENT_ID, logout_uri: REDIRECT }));
  });

  var params = new URLSearchParams(location.search);
  var code = params.get('code');
  if (location.search) history.replaceState(null, '', location.pathname);   // keep the code out of the address bar
  if (code) {
    exchange(code, params.get('state')).then(load, function () { signedOut('Sign-in did not finish. Please try again.'); });
  } else {
    load();
  }
})();

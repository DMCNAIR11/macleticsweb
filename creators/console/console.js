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

  function table(headings, rows) {
    var out = el('table', undefined, 'console-table');
    var head = out.createTHead().insertRow();
    headings.forEach(function (t) { head.appendChild(el('th', t)); });
    var body = out.createTBody();
    rows.forEach(function (values) {
      var row = body.insertRow();
      values.forEach(function (v) { row.appendChild(el('td', String(v))); });
    });
    return out;
  }

  function money(amount) {
    return '$' + Number(amount).toFixed(2);
  }

  var METHODS = { stripe: 'Stripe', ach: 'Bank transfer', zelle: 'Zelle', other: 'Other' };

  function statList(pairs) {
    var stats = el('dl', undefined, 'console-stats');
    pairs.forEach(function (pair) {
      var stat = el('div');
      stat.appendChild(el('dt', pair[0]));
      stat.appendChild(el('dd', String(pair[1])));
      stats.appendChild(stat);
    });
    return stats;
  }

  function earnings(box, e) {
    box.appendChild(el('h3', 'Earnings'));
    box.appendChild(statList([['Earned so far', money(e.earned)], ['On hold', money(e.on_hold)],
      ['Paid to you', money(e.paid || 0)]]));
    box.appendChild(el('p', 'In US dollars, on what we receive after store fees and tax. Each payment is held ' +
      'before it clears, and a refunded payment earns nothing; one refunded after you were paid comes out of your next payment. ' +
      'Payments are sent monthly once $25 or more has cleared. These are estimates until paid.', 'muted'));
    if (e.months.length) {
      box.appendChild(table(['Month of payment', 'Earned', 'Of that, on hold'],
        e.months.map(function (m) { return [m.month, money(m.earned), money(m.on_hold)]; })));
    }
    if (e.payouts && e.payouts.length) {
      box.appendChild(el('h3', 'Payments to you'));
      box.appendChild(table(['Date', 'Amount', 'Sent by'],
        e.payouts.map(function (p) { return [p.paid_on, money(p.amount),
          (METHODS[p.method] || p.method) + (p.card_fee ? ' (debit card fee ' + money(p.card_fee) + ' taken off)' : '')]; })));
    }
  }

  function show(list) {
    codes.textContent = '';
    list.forEach(function (c) {
      var box = el('div', undefined, 'console-code');
      box.appendChild(el('h2', c.code));
      box.appendChild(el('p', (c.is_active ? 'Active. ' : 'Switched off. ') + c.offer.free_backtests +
        ' free back tests for new members who enter it.', 'muted'));
      box.appendChild(statList([['Codes redeemed', c.redeemed], ['Paid subscribers so far', c.paid_subscribers]]));
      if (c.months.length) {
        box.appendChild(table(['Month redeemed', 'Codes redeemed', 'Of those, paid'],
          c.months.map(function (m) { return [m.month, m.redeemed, m.paid]; })));
      }
      if (c.earnings) earnings(box, c.earnings);
      codes.appendChild(box);
    });
    status.textContent = '';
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

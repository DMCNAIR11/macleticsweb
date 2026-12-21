/* Creator console: sign in with a Pick or Pass account (authorization code with PKCE on the shared sign-in page),
   then GET /creator/me. A side menu switches between views (the address holds #view). The token is kept for this tab only; after an hour the creator signs in again. */
(function () {
  'use strict';

  var AUTH = 'https://macletics.auth.us-east-1.amazoncognito.com';
  var CLIENT_ID = 'teqqnj086pnked5q86d0v0sis';   // public identifier of the Pick or Pass web client
  var API = 'https://api2.macletics.com';
  var REDIRECT = 'https://mindofmart.com/creators/console/';

  var status = document.getElementById('status');
  var gate = document.getElementById('gate');
  var shell = document.getElementById('shell');
  var view = document.getElementById('view');
  var picker = document.getElementById('code-picker');
  var signInButton = document.getElementById('sign-in');
  var signOutButton = document.getElementById('sign-out');

  var MINIMUM = 25;   // dollars cleared before a monthly payment is sent (services/creator_payouts.py)
  var METHODS = { stripe: 'Stripe', ach: 'Bank transfer', zelle: 'Zelle', other: 'Other' };
  var HELP = 'administration@mindofmart.com';
  var codes = [];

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
    codes = [];
    view.textContent = '';
    shell.hidden = true;
    gate.hidden = false;
    picker.hidden = true;
    signOutButton.hidden = true;
    signInButton.hidden = false;
    status.textContent = message;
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

  function money(amount) {
    return '$' + Number(amount || 0).toFixed(2);
  }

  function monthName(key) {
    var parts = String(key).split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, 1).toLocaleString('en-US', { month: 'short', year: 'numeric' });
  }

  function methodText(p) {
    return (METHODS[p.method] || p.method) + (p.card_fee ? ' (debit card fee ' + money(p.card_fee) + ' taken off)' : '');
  }

  function box(parent, heading) {
    var out = add(parent, 'section', undefined, 'box');
    if (heading) add(out, 'h2', heading);
    return out;
  }

  function table(parent, headings, rows, totals) {
    var out = add(add(parent, 'div', undefined, 'scroll'), 'table');
    var head = out.createTHead().insertRow();
    headings.forEach(function (t) { head.appendChild(el('th', t)); });
    var body = out.createTBody();
    rows.forEach(function (values) {
      var row = body.insertRow();
      values.forEach(function (v) { row.appendChild(el('td', String(v))); });
    });
    if (totals) {
      var foot = out.createTFoot().insertRow();
      totals.forEach(function (v) { foot.appendChild(el('td', String(v))); });
    }
  }

  function stats(parent, items) {
    var out = add(parent, 'div', undefined, 'cards');
    items.forEach(function (item) {
      var card = add(out, 'div', undefined, 'stat');
      add(card, 'span', item[0]);
      add(card, 'b', String(item[1]));
      if (item[2]) add(card, 'small', item[2]);
    });
  }

  function copyButton(parent, label, text, className) {
    var button = add(parent, 'button', label, 'btn ' + (className || 'btn-ghost'));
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

  function heading(text, lead) {
    add(view, 'h1', text);
    if (lead) add(view, 'p', lead, 'lead');
  }

  function earningsOf(c) {
    return c.earnings || { earned: 0, on_hold: 0, paid: 0, due: 0, months: [], payouts: [] };
  }

  // One row per month that has anything in it, newest first: sign-ups, earnings and payments together.
  function report(c) {
    var e = earningsOf(c);
    var rows = {};
    function row(month) {
      return rows[month] || (rows[month] = { month: month, redeemed: 0, paid: 0, earned: 0, on_hold: 0, paid_out: 0 });
    }
    c.months.forEach(function (m) { var r = row(m.month); r.redeemed = m.redeemed; r.paid = m.paid; });
    e.months.forEach(function (m) { var r = row(m.month); r.earned = m.earned; r.on_hold = m.on_hold; });
    (e.payouts || []).forEach(function (p) { row(String(p.paid_on).slice(0, 7)).paid_out += Number(p.amount); });
    return Object.keys(rows).sort().reverse().map(function (k) { return rows[k]; });
  }

  function download(name, lines) {
    var text = lines.map(function (line) {
      return line.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\r\n');
    var link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  }

  function chart(parent, months) {
    var out = box(parent, 'Sign-ups by month');
    if (!months.length) {
      add(out, 'p', 'Nobody has entered your code yet. The share kit has messages ready to post.', 'fine');
      return;
    }
    var shown = months.slice(0, 12).reverse();
    var top = Math.max.apply(null, shown.map(function (m) { return m.redeemed; }).concat([1]));
    var plot = add(out, 'div', undefined, 'chart');
    shown.forEach(function (m) {
      var column = add(plot, 'div', undefined, 'column');
      var bars = add(column, 'div', undefined, 'bars');
      [['redeemed', m.redeemed], ['paid', m.paid]].forEach(function (bar) {
        var holder = add(bars, 'div', undefined, bar[0]);
        add(holder, 'span', String(bar[1]));
        add(holder, 'i').style.height = (bar[1] / top * 120) + 'px';
      });
      add(column, 'div', monthName(m.month), 'month');
    });
    var key = add(out, 'div', undefined, 'key');
    add(key, 'span', 'Entered your code', 'redeemed');
    add(key, 'span', 'Became paid subscribers', 'paid');
  }

  function nextPayment(parent, e) {
    var out = box(parent, 'Next payment');
    var due = Number(e.due || 0);
    add(out, 'div', money(due), 'amount');
    var track = add(out, 'div', undefined, 'track');
    track.setAttribute('role', 'img');
    track.setAttribute('aria-label', money(due) + ' of the ' + money(MINIMUM) + ' minimum');
    add(track, 'div').style.width = Math.max(0, Math.min(100, due / MINIMUM * 100)) + '%';
    add(out, 'p', due >= MINIMUM ? 'Over the ' + money(MINIMUM) + ' minimum. It goes out with the next monthly payment.'
      : money(MINIMUM - Math.max(0, due)) + ' more to reach the ' + money(MINIMUM) + ' minimum.', 'fine');
  }

  function offerLines(c) {
    var out = [c.offer.free_backtests + ' free back tests when they enter your code'];
    var extra = c.offer.extra_backtests_per_day || {};
    if (extra.baller) out.push(extra.baller + ' extra back tests a day on Baller');
    if (extra.franchise) out.push(extra.franchise + ' extra back tests a day on Franchise');
    return out;
  }

  var VIEWS = {
    overview: function (c) {
      var e = earningsOf(c);
      heading('Welcome, ' + c.name, 'How your code is doing.');
      var strip = add(view, 'div', undefined, 'code-strip');
      var left = add(strip, 'div');
      add(left, 'span', 'Your code · ' + (c.is_active ? 'active' : 'switched off'));
      add(left, 'b', c.code);
      copyButton(strip, 'Copy code', c.code, 'btn-amber');
      var rate = c.redeemed ? Math.round(c.paid_subscribers / c.redeemed * 100) + '% of those who entered it' : '';
      stats(view, [['Entered your code', c.redeemed], ['Paid subscribers', c.paid_subscribers, rate],
        ['Earned so far', money(e.earned), Number(e.on_hold) ? money(e.on_hold) + ' still on hold' : ''],
        ['Paid to you', money(e.paid)]]);
      var two = add(view, 'div', undefined, 'two');
      chart(two, c.months);
      nextPayment(two, e);
    },

    reports: function (c) {
      heading('Reports', 'Sign-ups, earnings and payments, month by month.');
      var rows = report(c);
      var out = box(view, 'Monthly report');
      if (!rows.length) {
        add(out, 'p', 'There is nothing to report yet. A month appears once someone enters your code.', 'fine');
        return;
      }
      var sum = function (key) { return rows.reduce(function (t, r) { return t + Number(r[key]); }, 0); };
      var headings = ['Month', 'Entered code', 'Became paid', 'Earned', 'On hold', 'Paid to you'];
      table(out, headings, rows.map(function (r) {
        return [monthName(r.month), r.redeemed, r.paid, money(r.earned), money(r.on_hold), money(r.paid_out)];
      }), ['Total', sum('redeemed'), sum('paid'), money(sum('earned')), money(sum('on_hold')), money(sum('paid_out'))]);
      add(out, 'p', '“Became paid” counts those who entered your code that month. Earnings are by the month of the charge.',
        'fine');
      var button = add(out, 'button', 'Download CSV', 'btn btn-primary');
      button.type = 'button';
      button.addEventListener('click', function () {
        download(c.code + '-report.csv', [headings].concat(rows.map(function (r) {
          return [r.month, r.redeemed, r.paid, Number(r.earned).toFixed(2), Number(r.on_hold).toFixed(2),
            Number(r.paid_out).toFixed(2)];
        })));
      });
    },

    payments: function (c) {
      var e = earningsOf(c);
      heading('Payments', 'What you are due and what we have sent.');
      stats(view, [['Earned so far', money(e.earned)], ['On hold', money(e.on_hold)], ['Paid to you', money(e.paid)],
        ['Next payment so far', money(e.due)]]);
      var two = add(view, 'div', undefined, 'two');
      nextPayment(two, e);
      var tax = box(two, 'Before your first payment');
      add(tax, 'p', 'We need your W-9 (in the US) or W-8BEN (outside the US) on file.');
      add(tax, 'p', 'Write to ' + HELP + ' and we will tell you how to send it. Do not put bank or tax details in an ' +
        'ordinary message.', 'fine');
      var past = box(view, 'Payment history');
      if (e.payouts && e.payouts.length) {
        table(past, ['Date', 'Amount', 'Sent by'],
          e.payouts.map(function (p) { return [p.paid_on, money(p.amount), methodText(p)]; }));
      } else {
        add(past, 'p', 'No payments yet.', 'fine');
      }
    },

    share: function (c) {
      var free = c.offer.free_backtests;
      heading('Share kit', 'Copy a message, or write your own with your code in it.');
      var offer = box(view, 'What your followers get');
      var list = add(offer, 'ul');
      list.style.paddingLeft = '20px';
      offerLines(c).forEach(function (line) { add(list, 'li', line); });
      var how = ' Enter it at pickorpassapp.com or in the Android app, under Profile.';
      [['Short post', 'Use my code ' + c.code + ' on Pick or Pass for ' + free + ' free back tests.' + how + ' #ad'],
       ['Video description', 'I use Pick or Pass to check my picks before I make them. My code ' + c.code + ' gets you ' +
          free + ' free back tests.' + how + ' I earn from subscriptions bought with my code. 18+.'],
       ['Say it out loud', 'Code ' + c.code + ' gets you ' + free + ' free back tests on Pick or Pass. I get paid if you ' +
          'subscribe.']].forEach(function (item) {
        var out = box(view, item[0]);
        add(out, 'p', item[1], 'message');
        copyButton(out, 'Copy', item[1]);
      });
    },

    guides: function (c) {
      heading('Guides', 'How the program works and how to promote your code.');
      [['Getting your first sign-ups', [
          'Show the app doing something real: run a back test on a pick you are talking about.',
          'Put your code on screen and in the description, not only in what you say.',
          'Tell people what they get: ' + c.offer.free_backtests + ' free back tests.',
          'Mention it again when the next big slate comes up.']],
       ['Where your followers enter the code', [
          'On pickorpassapp.com or in the Android app: Profile, then the redeem code box.',
          'The iPhone app has no code box. iPhone users enter it on the website with the same account.',
          'Ask them to enter it before they subscribe.']],
       ['Who counts', [
          'Someone who has never paid for Pick or Pass. A current or past subscriber cannot use a creator code.',
          'One creator per account: the first code a person enters is the one that stays.',
          'You cannot use your own code.']],
       ['How you earn and get paid', [
          'You earn a share of what we receive, after store fees and tax, from your followers’ monthly Baller and Franchise payments, for the period in your terms.',
          'Each payment is held before it clears. A refunded payment earns nothing.',
          'We pay monthly once ' + money(MINIMUM) + ' or more has cleared, by Stripe, bank transfer or Zelle.',
          'A refund after you were paid comes out of your next payment.']],
       ['Promoting honestly', [
          'Say clearly that you earn from your code, such as “#ad” or “I get paid if you subscribe”. US rules require it.',
          'Do not promise winnings or results.',
          'Pick or Pass is for adults, 18 and over. Do not aim posts at anyone younger.']]
      ].forEach(function (guide, index) {
        var out = add(view, 'details', undefined, 'box');
        out.open = index === 0;
        add(out, 'summary', guide[0]);
        var list = add(out, 'ul');
        guide[1].forEach(function (line) { add(list, 'li', line); });
      });
    },

    help: function (c) {
      heading('Help');
      var ask = box(view, 'Contact us');
      add(ask, 'p', 'Questions about your code, your numbers or a payment: ' + HELP + '. Include your code, ' + c.code + '.');
      copyButton(ask, 'Copy email address', HELP);
      var change = box(view, 'Changes to your account');
      add(change, 'p', 'To change your code, your terms or how you are paid, write to the same address.');
    }
  };

  function render() {
    if (!codes.length) return;
    var name = location.hash.slice(1);
    if (!Object.prototype.hasOwnProperty.call(VIEWS, name)) name = 'overview';
    Array.prototype.forEach.call(document.querySelectorAll('.side a'), function (link) {
      if (link.getAttribute('data-view') === name) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    view.textContent = '';
    VIEWS[name](codes[picker.selectedIndex] || codes[0]);
  }

  function show(list) {
    codes = list;
    picker.textContent = '';
    list.forEach(function (c) { add(picker, 'option', c.code); });
    picker.hidden = list.length < 2;
    gate.hidden = true;
    shell.hidden = false;
    signOutButton.hidden = false;
    render();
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
        status.textContent = 'This account has no creator code. If it should, write to ' + HELP + '.';
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      return res.json().then(function (data) { show(data.codes); });
    }).catch(function () {
      status.textContent = 'Your numbers could not be loaded. Please try again in a moment.';
    });
  }

  window.addEventListener('hashchange', render);
  picker.addEventListener('change', render);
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

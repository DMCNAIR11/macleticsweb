/* "Ask to join": posts the form to the API, which emails it to us. */
(function () {
  var form = document.getElementById('apply-form');
  if (!form) return;
  var status = form.querySelector('.signup-status');
  var button = form.querySelector('button[type="submit"]');
  var fallback = ' You can also email administration@mindofmart.com.';

  function say(text, kind) {
    status.textContent = text;
    status.className = 'signup-status' + (kind ? ' ' + kind : '');
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!form.reportValidity()) return;
    var data = {};
    ['name', 'email', 'links', 'audience', 'message', 'company'].forEach(function (k) {
      data[k] = form.elements[k].value.trim();
    });
    data.adult = form.elements.adult.checked;
    button.disabled = true;
    say('Sending…');
    fetch('https://api2.macletics.com/public/creator-apply', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    }).then(function (res) {
      if (res.ok) {
        form.reset();
        say('Thanks. We got it and will reply by email.', 'ok');
        return;
      }
      return res.json().catch(function () { return {}; }).then(function (body) {
        var detail = body.detail || {};
        say((detail.message || 'That did not send. Please try again in a few minutes.') + fallback, 'err');
      });
    }).catch(function () {
      say('That did not send. Please try again.' + fallback, 'err');
    }).then(function () { button.disabled = false; });
  });
})();

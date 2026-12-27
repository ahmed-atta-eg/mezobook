/* MezoBook — جسر الجلسة: نفس الدخول بيشتغل في جملة والشاشات على نفس الدومين */
(function () {
  'use strict';
  var J = 'jomla-session-v2', S = 'mezobook-session-v1';
  function rd(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function wr(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  var j = rd(J), s = rd(S);
  var jOk = !!(j && j.access_token), sOk = !!(s && s.token), now = Date.now();
  if (jOk && !sOk) {
    wr(S, {
      token: j.access_token,
      refresh: j.refresh_token || null,
      email: (j.actor || 'ahmedatta') + '@mezobook.app',
      name: j.actor || 'ahmedatta',
      at: now
    });
  } else if (sOk && !jOk) {
    wr(J, {
      access_token: s.token,
      refresh_token: s.refresh || null,
      expires_at: now + 3300 * 1000,
      actor: s.name || 'ahmedatta'
    });
  }
})();

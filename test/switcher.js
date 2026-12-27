/* شريط التبديل بين التطبيقات — بيظهر في جملة والشاشات */
(function () {
  if (document.getElementById('mb-switch')) return;
  var css = document.createElement('style');
  css.textContent = "#mb-switch{position:fixed;left:50%;transform:translateX(-50%);bottom:14px;z-index:99999;display:flex;gap:4px;background:rgba(15,23,42,.92);padding:5px;border-radius:999px;box-shadow:0 8px 24px rgba(15,23,42,.28);font-family:Cairo,system-ui,sans-serif;direction:rtl}" +
    "#mb-switch a{color:#E2E8F0;text-decoration:none;font-size:12.5px;font-weight:600;padding:7px 13px;border-radius:999px;white-space:nowrap}" +
    "#mb-switch a.on{background:#fff;color:#0F172A}" +
    "#mb-switch a:hover{background:rgba(255,255,255,.14)}" +
    "@media(max-width:640px){#mb-switch{bottom:auto;top:8px}#mb-switch a{padding:5px 10px;font-size:11.5px}}" +
    ".mb-one-screens #app{padding-bottom:84px}";
  document.head.appendChild(css);
  var here = location.pathname.indexOf('/jomla') === 0 ? 'jomla' : (location.pathname.indexOf('/screens') === 0 ? 'screens' : 'home');
  var bar = document.createElement('div');
  bar.id = 'mb-switch';
  bar.innerHTML = '<a href="../"' + (here === 'home' ? ' class="on"' : '') + '>الرئيسية</a>' +
                  '<a href="../jomla/"' + (here === 'jomla' ? ' class="on"' : '') + '>جملة</a>' +
                  '<a href="../screens/"' + (here === 'screens' ? ' class="on"' : '') + '>الشاشات</a>';
  document.body.appendChild(bar);
  document.body.classList.add('mb-one-' + here);
})();

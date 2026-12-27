/* The iPhone home-screen version: does in the browser what the installed apps do through the phone.
   The agenda stays on this device; only the team's own Firebase project receives it, once connected. */
(() => {
  const KEY = 'mawaeedi.agenda.', get = k => { try { return localStorage.getItem(KEY + k) || '' } catch { return '' } }, set = (k, v) => { try { localStorage.setItem(KEY + k, v); return true } catch { return false } };
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const app = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const type = n => n.endsWith('.pdf') ? 'application/pdf' : n.endsWith('.ics') ? 'text/calendar' : 'application/json';
  const file = (n, b) => new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, {type: type(n)});
  const down = f => { const u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); return true };
  const send = (d, other) => { if (navigator.share && (!d.files || navigator.canShare?.(d))) { navigator.share(d).catch(e => { if (e.name !== 'AbortError') other() }); return true } return other() };
  const copy = s => { const old = () => { const t = document.createElement('textarea'); t.value = s; t.style.cssText = 'position:fixed;opacity:0'; (document.querySelector('dialog[open]') || document.body).append(t); t.select(); document.execCommand('copy'); t.remove() }; navigator.clipboard?.writeText ? navigator.clipboard.writeText(s).catch(old) : old(); return true };

  window.Phone = {
    web: true,
    load: () => get('data'), save: s => set('data', s), loadSync: () => get('team'), saveSync: s => set('team', s),
    share: (n, b, title) => { const f = file(n, b); return send({files: [f], title}, () => down(f)) },
    saveAs: (n, b) => { const f = file(n, b); return ios ? send({files: [f]}, () => down(f)) : down(f) },
    shareText: (text, title) => send({text, title}, () => copy(text)), copy,
    notifications: () => true, askNotifications: () => {}, appSettings: () => {}, schedule: () => {}, test: () => {}, done: () => {}, takeImport: () => '', takeOpen: () => ''
  };

  if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  if (app) navigator.storage?.persist?.().catch(() => {});

  /* the icon keeps its own copy of the agenda, so people are asked to install before they enter anything */
  if (ios && !app && !get('data')) document.addEventListener('DOMContentLoaded', () => {
    const ar = !/^(en|fr|de|es|it)/.test(navigator.language || ''), t = (a, b) => ar ? a : b, d = document.createElement('div');
    d.id = 'inst'; d.dir = ar ? 'rtl' : 'ltr'; d.lang = ar ? 'ar' : 'en';
    d.innerHTML = `<img src="icon-180.png" alt=""><h2>${t('ثبّت «مواعيدي» على iPhone', 'Put My Agenda on your iPhone')}</h2><p>${t('ثلاث خطوات، ثم افتحه من أيقونته على الشاشة الرئيسية.', 'Three steps, then open it from its icon on the Home Screen.')}</p>
    <ol><li><svg viewBox="0 0 24 24"><path d="M12 15V3M8 6.500 12 3l4 3.500M7 10H5v11h14V10h-2"/></svg><span>${t('اضغط زر المشاركة في Safari', 'Tap the Share button in Safari')}<small>${t('إن لم يظهر، فاضغط ••• أولًا', 'If you do not see it, tap ••• first')}</small></span></li>
    <li><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.500v7M8.500 12h7"/></svg><span>${t('اختر «إضافة إلى الشاشة الرئيسية»', 'Choose "Add to Home Screen"')}<small>${t('مرّر القائمة إلى الأسفل للعثور عليها', 'Scroll down the list to find it')}</small></span></li>
    <li><svg viewBox="0 0 24 24"><path d="m5 12.500 4.500 4.500L19 7"/></svg><span>${t('اضغط «إضافة»، ثم افتح الأيقونة', 'Tap Add, then open the icon')}</span></li></ol>
    <button type="button">${t('المتابعة في المتصفح دون تثبيت', 'Continue in the browser without installing')}</button>`;
    d.querySelector('button').onclick = () => d.remove(); document.body.append(d);
  });
})();

(() => {
  const messages = {
    uk: ['ОНОВИ СТОРІНКУ!!!', 'Доступна нова версія сайту.', 'Оновити сторінку'],
    ru: ['ОБНОВИ СТРАНИЦУ!!!', 'Доступна новая версия сайта.', 'Обновить страницу'],
    en: ['REFRESH THE PAGE!!!', 'A new version of the site is available.', 'Refresh page'],
  };
  const notice = document.getElementById('siteUpdateNotice');
  const modal = document.getElementById('modal');
  if (!notice) return;
  let loadedVersion = '', checking = false, updateAvailable = false;
  function showNotice() {
    const language = Object.hasOwn(messages, document.documentElement.lang) ? document.documentElement.lang : 'uk';
    const [heading, message, action] = messages[language];
    notice.querySelector('[data-update-quote]').textContent = heading;
    notice.querySelector('[data-update-message]').textContent = message;
    notice.querySelector('[data-update-source]').textContent = '';
    notice.querySelector('[data-update-action]').textContent = action;
    notice.lang = language;
    const parent = modal?.open ? modal : document.body;
    if (notice.parentElement !== parent) parent.append(notice);
    const first = notice.hidden;
    notice.hidden = false;
    if (first) notice.focus();
  }
  async function checkForUpdate() {
    if (checking || updateAvailable || document.hidden) return;
    checking = true;
    try {
      const response = await fetch('/api/site-version', {cache:'no-store',signal:AbortSignal.timeout(8000)});
      if (!response.ok) return;
      const {version} = await response.json();
      if (typeof version !== 'string' || !version) return;
      if (!loadedVersion) loadedVersion = version;
      else if (version !== loadedVersion) {updateAvailable = true;showNotice();}
    } catch {
      // Offline players can keep playing; retry when their connection returns.
    } finally {checking = false;}
  }
  const observer = new MutationObserver(() => {if (updateAvailable) showNotice();});
  if (modal) observer.observe(modal, {attributeFilter:['open']});
  observer.observe(document.documentElement, {attributeFilter:['lang']});
  document.addEventListener('visibilitychange', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
  window.addEventListener('pageshow', checkForUpdate);
  setInterval(checkForUpdate, 30000);
  void checkForUpdate();
})();

// Setzt das Farbthema vor dem ersten Rendern, damit die Seite nicht aufblitzt.
(function () {
  var theme = 'auto';
  try {
    theme = localStorage.getItem('rss-gucker-theme') || 'auto';
  } catch (e) {
    /* Speicher nicht verfügbar */
  }
  var dark =
    theme === 'dark' ||
    (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
})();

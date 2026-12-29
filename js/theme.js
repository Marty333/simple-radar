// A classic script loaded in <head>, so the right colors apply before anything is drawn.
// Matches the phone's setting unless Light or Dark has been chosen at the bottom of the forecast.
(() => {
  const KEY = 'simple-radar-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const buttons = () => document.querySelectorAll('#theme button');

  function apply() {
    const saved = localStorage.getItem(KEY);
    const choice = saved === 'dark' || saved === 'light' ? saved : '';
    const theme = choice || (system.matches ? 'dark' : 'light');
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#15191e' : '#ffffff';
    for (const button of buttons()) button.ariaPressed = String(button.value === choice);
  }

  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    for (const button of buttons()) {
      button.addEventListener('click', () => {
        if (button.value) localStorage.setItem(KEY, button.value);
        else localStorage.removeItem(KEY);
        apply();
      });
    }
  });
})();

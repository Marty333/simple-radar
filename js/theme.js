// A classic script loaded in <head>, so the right colors apply before anything is drawn.
// Follows the phone's setting until the button is used, then remembers that choice.
(() => {
  const KEY = 'simple-radar-theme';
  const system = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;

  function apply() {
    const saved = localStorage.getItem(KEY);
    const theme = saved === 'dark' || saved === 'light' ? saved : system.matches ? 'dark' : 'light';
    root.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === 'dark' ? '#15191e' : '#ffffff';
    const button = document.getElementById('theme');
    if (button) button.ariaLabel = button.title = theme === 'dark' ? 'Light mode' : 'Dark mode';
  }

  apply();
  system.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.getElementById('theme').addEventListener('click', () => {
      localStorage.setItem(KEY, root.dataset.theme === 'dark' ? 'light' : 'dark');
      apply();
    });
  });
})();

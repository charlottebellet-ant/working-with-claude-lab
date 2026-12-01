const fs = require('fs');
const path = require('path');
const { loadApp, readIndexHtml, APP_PATH } = require('./setup/loadApp');

const THEME_KEY = 'ops-theme';
const CSS_PATH = path.join(path.dirname(APP_PATH), 'style.css');
const COLOUR_LITERAL = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?)\(/i;

function theme() {
  return document.documentElement.getAttribute('data-theme');
}

/** The custom property names declared in the CSS block whose selector list ends with `selector`. */
function variablesIn(css, selector) {
  const start = css.indexOf(selector + ' {');
  const block = css.slice(start, css.indexOf('}', start));
  return (block.match(/--[a-z-]+(?=:)/g) || []).sort();
}

/** Runs the inline theme script from index.html's <head>, as the browser does before first paint. */
function runHeadScript() {
  const head = readIndexHtml().match(/<head>([\s\S]*)<\/head>/)[1];
  const script = head.match(/<script>([\s\S]*?)<\/script>/)[1];
  new Function(script)();
}

describe('theme toggle (TODO-231)', () => {
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    // jsdom keeps <html> and localStorage between tests; loadApp only replaces <body>.
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  test('AC-1, AC-2: the header toggle switches data-theme on <html>, and every colour comes from CSS variables', async () => {
    await loadApp();
    const toggle = document.querySelector('#app-header #theme-toggle');
    expect(toggle).not.toBeNull();
    expect(theme()).toBe('dark');
    expect(toggle.textContent).toBe('Light theme');

    toggle.click();
    expect(theme()).toBe('light');
    expect(toggle.textContent).toBe('Dark theme');

    toggle.click();
    expect(theme()).toBe('dark');
    expect(toggle.textContent).toBe('Light theme');

    // Both charts are coloured by class only, so they follow the theme's variables.
    const chartMarks = document.querySelectorAll('#chart-on-time *, #chart-tickets *');
    expect(chartMarks.length).toBeGreaterThan(0);
    chartMarks.forEach((el) => {
      expect(el.hasAttribute('fill')).toBe(false);
      expect(el.hasAttribute('style')).toBe(false);
    });

    // No colour in JavaScript, and none in style.css outside the two theme blocks.
    expect(fs.readFileSync(APP_PATH, 'utf8')).not.toMatch(COLOUR_LITERAL);
    const css = fs.readFileSync(CSS_PATH, 'utf8');
    expect(css.replace(/:root[^{]*\{[^}]*\}/g, '')).not.toMatch(COLOUR_LITERAL);
    for (const cls of ['.bar', '.bar.warn', '.bar-label', '.bar-value']) {
      expect(css).toMatch(new RegExp('\\.chart-svg ' + cls.replace(/\./g, '\\.') + ' \\{\\s*fill: var\\(--'));
    }
    const dark = variablesIn(css, ':root[data-theme="dark"]');
    expect(dark.length).toBeGreaterThan(0);
    expect(variablesIn(css, ':root[data-theme="light"]')).toEqual(dark);
  });

  test('AC-3: the choice is stored, restored before first paint and on load, and synced across windows', async () => {
    await loadApp();
    document.getElementById('theme-toggle').click();
    expect(localStorage.getItem(THEME_KEY)).toBe('light');

    // The <head> script applies the stored choice before app.js runs (no dark flash).
    document.documentElement.removeAttribute('data-theme');
    runHeadScript();
    expect(theme()).toBe('light');

    document.documentElement.removeAttribute('data-theme');
    await loadApp();
    expect(theme()).toBe('light');
    expect(document.getElementById('theme-toggle').textContent).toBe('Dark theme');

    // Another window switches back to dark: this one follows.
    window.dispatchEvent(new StorageEvent('storage', { key: THEME_KEY, newValue: 'dark' }));
    expect(theme()).toBe('dark');
    expect(document.getElementById('theme-toggle').textContent).toBe('Light theme');
  });

  test('AC-4: dark by default, ignoring the OS setting and any invalid stored value', async () => {
    window.matchMedia = jest.fn(() => ({ matches: true, media: '(prefers-color-scheme: light)' }));
    await loadApp();
    expect(theme()).toBe('dark');
    expect(window.matchMedia).not.toHaveBeenCalled();
    expect(fs.readFileSync(CSS_PATH, 'utf8')).not.toMatch(/prefers-color-scheme/);

    localStorage.setItem(THEME_KEY, 'purple');
    document.documentElement.removeAttribute('data-theme');
    runHeadScript();
    expect(theme()).toBeNull();
    await loadApp();
    expect(theme()).toBe('dark');
  });
});

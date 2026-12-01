const fs = require('fs');
const path = require('path');
const { loadApp, readIndexHtml, APP_PATH, THEME_KEY } = require('./setup/loadApp');

const CSS_PATH = path.resolve(path.dirname(APP_PATH), 'style.css');
const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

function html() {
  return document.documentElement;
}

function toggle() {
  return document.getElementById('theme-toggle');
}

/** Every top-level rule in style.css as { selector, body }, comments stripped. */
function cssRules() {
  const css = fs.readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(css)) !== null) {
    rules.push({ selector: match[1].trim(), body: match[2] });
  }
  return rules;
}

function definedVars(rule) {
  return new Set(Array.from(rule.body.matchAll(/(--[\w-]+)\s*:/g), (m) => m[1]));
}

describe('theme toggle (AC-1)', () => {
  test('is a plain button in the header', async () => {
    await loadApp();
    expect(toggle()).not.toBeNull();
    expect(document.getElementById('app-header').contains(toggle())).toBe(true);
    expect(toggle().getAttribute('type')).toBe('button');
    expect(document.getElementById('range-form').contains(toggle())).toBe(false);
  });

  test('clicking it switches between dark and light', async () => {
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('dark');
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('light');
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('dark');
  });

  test('the label names the theme you get on click', async () => {
    await loadApp();
    expect(toggle().textContent).toBe('Light theme');
    toggle().click();
    expect(toggle().textContent).toBe('Dark theme');
  });

  test('is an action button, not a pressed/unpressed toggle (the label already changes)', async () => {
    await loadApp();
    expect(toggle().hasAttribute('aria-pressed')).toBe(false);
    toggle().click();
    expect(toggle().hasAttribute('aria-pressed')).toBe(false);
  });

  test('the markup ships a label that matches the dark default, before app.js runs', () => {
    const doc = new DOMParser().parseFromString(readIndexHtml(), 'text/html');
    const button = doc.getElementById('theme-toggle');
    expect(button.textContent.trim()).toBe('Light theme');
    expect(button.hasAttribute('aria-pressed')).toBe(false);
  });

  test('clicking it does not reload the dashboard', async () => {
    const { api } = await loadApp();
    const before = api.calls.length;
    toggle().click();
    expect(api.calls.length).toBe(before);
  });

  test('still works when the API is down', async () => {
    await loadApp({ failing: ['/api/health'] });
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('light');
  });
});

describe('theme through data-theme and CSS variables (AC-2)', () => {
  test('sets data-theme on <html> on load', async () => {
    await loadApp();
    expect(['light', 'dark']).toContain(html().getAttribute('data-theme'));
  });

  test('app.js holds no colours and sets no inline styles', () => {
    const source = fs.readFileSync(APP_PATH, 'utf8');
    expect(source).not.toMatch(COLOUR_LITERAL);
    expect(source).not.toMatch(/\.style\b/);
    expect(source).not.toMatch(/['"](fill|stroke|color)['"]\s*:/);
  });

  test('style.css has colour literals only inside the theme variable blocks', () => {
    const offenders = cssRules()
      .filter((r) => !/:root|\[data-theme/.test(r.selector))
      .filter((r) => COLOUR_LITERAL.test(r.body))
      .map((r) => r.selector);
    expect(offenders).toEqual([]);
  });

  test('every variable used is defined in both the light and the dark theme', () => {
    const rules = cssRules();
    const dark = rules.find((r) => r.selector.includes(':root') && r.selector.includes('[data-theme="dark"]'));
    const light = rules.find((r) => r.selector === '[data-theme="light"]');
    expect(light).toBeDefined();
    expect(dark).toBeDefined();

    const used = new Set();
    rules.forEach((r) => {
      for (const m of r.body.matchAll(/var\((--[\w-]+)/g)) {
        used.add(m[1]);
      }
    });
    ['--bar', '--bar-warn', '--bar-label', '--bar-value'].forEach((v) => expect(used).toContain(v));

    const lightVars = definedVars(light);
    const darkVars = definedVars(dark);
    for (const v of used) {
      expect({ variable: v, light: lightVars.has(v) }).toEqual({ variable: v, light: true });
      expect({ variable: v, dark: darkVars.has(v) }).toEqual({ variable: v, dark: true });
    }
  });

  test('the chart classes take their colours from variables', () => {
    const rules = cssRules();
    ['.chart-svg .bar', '.chart-svg .bar.warn', '.chart-svg .bar-label', '.chart-svg .bar-value'].forEach((sel) => {
      const rule = rules.find((r) => r.selector === sel);
      expect(rule).toBeDefined();
      expect(rule.body).toMatch(/fill:\s*var\(--/);
    });
  });
});

describe('theme persistence (AC-3)', () => {
  test('saves the choice in localStorage', async () => {
    await loadApp();
    toggle().click();
    expect(window.localStorage.getItem(THEME_KEY)).toBe('light');
    toggle().click();
    expect(window.localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  test('restores a stored light theme on load', async () => {
    await loadApp({ theme: { stored: 'light' } });
    expect(html().getAttribute('data-theme')).toBe('light');
  });

  test('keeps working when storage is unavailable', async () => {
    const broken = {
      getItem() { throw new Error('denied'); },
      setItem() { throw new Error('denied'); }
    };
    await loadApp({ theme: { storage: broken } });
    expect(html().getAttribute('data-theme')).toBe('dark');
    toggle().click();
    expect(html().getAttribute('data-theme')).toBe('light');
  });
});

describe('dark by default, OS setting ignored (AC-4)', () => {
  const realMatchMedia = window.matchMedia;
  afterEach(() => {
    window.matchMedia = realMatchMedia;
  });

  /** Pretend the OS asks for a light theme. */
  function osPrefersLight() {
    window.matchMedia = jest.fn((query) => ({
      media: query,
      matches: /prefers-color-scheme:\s*light/.test(query),
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
    }));
  }

  test('opens dark when nothing is stored, even when the OS prefers light', async () => {
    osPrefersLight();
    await loadApp();
    expect(html().getAttribute('data-theme')).toBe('dark');
    expect(window.matchMedia).not.toHaveBeenCalled();
  });

  test('stores nothing until the user clicks', async () => {
    await loadApp();
    expect(window.localStorage.getItem(THEME_KEY)).toBeNull();
  });

  test('without data-theme, the CSS defaults to the dark palette', () => {
    const root = cssRules().find((r) => /(^|,)\s*:root\s*(,|$)/.test(r.selector));
    expect(root).toBeDefined();
    expect(root.selector).toContain('[data-theme="dark"]');
    expect(root.body).toMatch(/color-scheme:\s*dark/);
  });
});

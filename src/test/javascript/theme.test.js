const fs = require('fs');
const path = require('path');
const { loadApp, requireApp, APP_PATH, HTML_PATH } = require('./setup/loadApp');

const CSS_PATH = path.join(path.dirname(HTML_PATH), 'style.css');
const KEY = 'ops-theme';

const html = () => document.documentElement;
const toggle = () => document.getElementById('theme-toggle');
const theme = () => html().getAttribute('data-theme');

afterEach(() => {
  delete window.matchMedia;
  jest.restoreAllMocks();
});

describe('theme toggle in the header (AC-1)', () => {
  test('#theme-toggle is a button inside the header, outside the range form', async () => {
    await loadApp();
    const header = document.getElementById('app-header');
    expect(header.contains(toggle())).toBe(true);
    expect(toggle().tagName).toBe('BUTTON');
    expect(toggle().getAttribute('type')).toBe('button');
    expect(document.getElementById('range-form').contains(toggle())).toBe(false);
  });

  test('clicking switches dark -> light -> dark on <html>', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
    toggle().click();
    expect(theme()).toBe('light');
    toggle().click();
    expect(theme()).toBe('dark');
  });

  test('the label names the theme you will get', async () => {
    await loadApp();
    expect(toggle().textContent).toBe('Light theme');
    toggle().click();
    expect(toggle().textContent).toBe('Dark theme');
    toggle().click();
    expect(toggle().textContent).toBe('Light theme');
  });

  test('toggling does not refetch data or redraw the charts', async () => {
    const { api } = await loadApp();
    const calls = api.calls.length;
    const bars = document.querySelectorAll('#chart-on-time .bar').length;
    expect(bars).toBeGreaterThan(0);
    toggle().click();
    toggle().click();
    expect(api.calls.length).toBe(calls);
    expect(document.querySelectorAll('#chart-on-time .bar').length).toBe(bars);
  });

  test('the page is themed even when the API is down', async () => {
    await loadApp({ failing: ['/api/health'] });
    expect(theme()).toBe('dark');
  });
});

describe('AC-4: dark by default', () => {
  test('nothing stored: dark, and the button offers the light theme', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
    expect(toggle().textContent).toBe('Light theme');
  });

  test('the OS colour-scheme setting is ignored', async () => {
    const calls = [];
    window.matchMedia = (query) => {
      calls.push(query);
      return { matches: query.includes('light'), media: query, addEventListener() {}, removeEventListener() {} };
    };
    await loadApp();
    expect(theme()).toBe('dark');

    window.matchMedia = (query) => ({ matches: query.includes('dark'), media: query });
    await loadApp();
    expect(theme()).toBe('dark');
    expect(calls).toEqual([]);
  });

  test('a stored choice beats the default', async () => {
    await loadApp(undefined, { storage: { [KEY]: 'light' } });
    expect(theme()).toBe('light');
  });

  test('app.js never reads the OS setting', () => {
    const source = fs.readFileSync(APP_PATH, 'utf8');
    expect(source).not.toMatch(/matchMedia|prefers-color-scheme/);
  });

  test('DEFAULT_THEME is dark', () => {
    expect(requireApp().DEFAULT_THEME).toBe('dark');
  });
});

describe('persistence (AC-3)', () => {
  test('a click stores the choice', async () => {
    await loadApp();
    toggle().click();
    expect(localStorage.getItem(KEY)).toBe('light');
    toggle().click();
    expect(localStorage.getItem(KEY)).toBe('dark');
  });

  test('a stored dark is restored on load', async () => {
    await loadApp(undefined, { storage: { [KEY]: 'dark' } });
    expect(theme()).toBe('dark');
  });

  test('a stored light is restored on load and the label follows', async () => {
    await loadApp(undefined, { storage: { [KEY]: 'light' } });
    expect(theme()).toBe('light');
    expect(toggle().textContent).toBe('Dark theme');
  });

  test('a stored value that is not a theme falls back to the default', async () => {
    await loadApp(undefined, { storage: { [KEY]: 'purple' } });
    expect(theme()).toBe('dark');
  });

  test('storage that throws does not break the page or the toggle', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    await loadApp();
    expect(theme()).toBe('dark');
    toggle().click();
    expect(theme()).toBe('light');
  });
});

describe('nextTheme', () => {
  test('flips light and dark; anything else gives the dark default', () => {
    const { nextTheme } = requireApp();
    expect(nextTheme('light')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme(undefined)).toBe('dark');
    expect(nextTheme('purple')).toBe('dark');
  });
});

describe('colours live in CSS variables only (AC-2)', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  const DARK_BLOCK = /:root,\s*\[data-theme="dark"\]\s*\{([^}]*)\}/;
  const LIGHT_BLOCK = /\[data-theme="light"\]\s*\{([^}]*)\}/;
  const COLOUR = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/;

  function vars(block) {
    const out = {};
    block.replace(/(--[\w-]+)\s*:\s*([^;]+);/g, (_, name, value) => {
      out[name] = value.trim();
    });
    return out;
  }

  function rule(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'));
    return match ? match[1] : null;
  }

  test('both theme blocks exist', () => {
    expect(css).toMatch(DARK_BLOCK);
    expect(css).toMatch(LIGHT_BLOCK);
  });

  test('no colour literal outside the two theme blocks', () => {
    const rest = css.replace(DARK_BLOCK, '').replace(LIGHT_BLOCK, '');
    expect(rest).not.toMatch(COLOUR);
  });

  test('app.js contains no colour literal', () => {
    expect(fs.readFileSync(APP_PATH, 'utf8')).not.toMatch(COLOUR);
  });

  test('the chart rules take their colours from variables', () => {
    for (const selector of ['.chart-svg .bar', '.chart-svg .bar.warn', '.chart-svg .bar-label', '.chart-svg .bar-value']) {
      const body = rule(selector);
      expect(body).not.toBeNull();
      expect(body).toMatch(/var\(--[\w-]+\)/);
    }
  });

  test('dark defines every chart variable and differs from light, so bars and labels stay readable', () => {
    const dark = vars(css.match(DARK_BLOCK)[1]);
    const light = vars(css.match(LIGHT_BLOCK)[1]);
    for (const name of ['--bar', '--bar-warn', '--bar-label', '--bar-value']) {
      expect(dark[name]).toBeDefined();
      expect(light[name]).toBeDefined();
      expect(dark[name]).not.toBe(light[name]);
    }
  });

  test('both themes define the same variables', () => {
    const dark = Object.keys(vars(css.match(DARK_BLOCK)[1])).sort();
    const light = Object.keys(vars(css.match(LIGHT_BLOCK)[1])).sort();
    expect(light).toEqual(dark);
  });
});

describe('no flash of the wrong theme', () => {
  const { readIndexHtml } = require('./setup/loadApp');

  function headScript() {
    const head = readIndexHtml().match(/<head>([\s\S]*?)<\/head>/)[1];
    const match = head.match(/<script>([\s\S]*?)<\/script>/);
    return match ? match[1] : null;
  }

  function runHeadScript() {
    html().removeAttribute('data-theme');
    new Function(headScript())();
  }

  beforeEach(() => {
    localStorage.clear();
    html().removeAttribute('data-theme');
  });

  test('index.html has an inline script in <head>, before the stylesheet paints', () => {
    expect(headScript()).not.toBeNull();
  });

  test('a stored light choice is applied before app.js runs', () => {
    localStorage.setItem(KEY, 'light');
    runHeadScript();
    expect(theme()).toBe('light');
  });

  test('a stored dark choice is applied', () => {
    localStorage.setItem(KEY, 'dark');
    runHeadScript();
    expect(theme()).toBe('dark');
  });

  test('nothing stored or garbage stored: leaves the attribute alone, so the CSS default (dark) applies', () => {
    runHeadScript();
    expect(theme()).toBeNull();
    localStorage.setItem(KEY, 'purple');
    runHeadScript();
    expect(theme()).toBeNull();
  });

  test('blocked storage does not throw', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(() => runHeadScript()).not.toThrow();
    expect(theme()).toBeNull();
  });

  test('uses the same storage key as app.js and ignores the OS setting', () => {
    expect(headScript()).toContain("'" + KEY + "'");
    expect(headScript()).not.toMatch(/matchMedia|prefers-color-scheme/);
    expect(fs.readFileSync(APP_PATH, 'utf8')).toContain("'" + KEY + "'");
  });
});

describe('chart text colours come from their own variables', () => {
  const css = fs.readFileSync(CSS_PATH, 'utf8');
  const cases = [
    ['.chart-svg .bar', '--bar'],
    ['.chart-svg .bar.warn', '--bar-warn'],
    ['.chart-svg .bar-label', '--bar-label'],
    ['.chart-svg .bar-value', '--bar-value']
  ];

  test.each(cases)('%s uses var(%s)', (selector, variable) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const body = css.match(new RegExp(escaped + '\\s*\\{([^}]*)\\}'))[1];
    expect(body).toContain('var(' + variable + ')');
  });

  test('the toggle has a layout rule that keeps the range form on the right', () => {
    expect(css).toMatch(/\.header \.range-form\s*\{[^}]*margin-left:\s*auto/);
  });
});

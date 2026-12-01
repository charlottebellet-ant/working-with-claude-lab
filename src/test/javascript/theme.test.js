const fs = require('fs');
const path = require('path');
const { loadApp, requireApp, readIndexHtml, APP_PATH } = require('./setup/loadApp');

const THEME_KEY = 'ops-dashboard-theme';
const CSS_PATH = path.join(path.dirname(APP_PATH), 'style.css');

function theme() {
  return document.documentElement.getAttribute('data-theme');
}

function toggle() {
  return document.getElementById('theme-toggle');
}

/** Strip /* comments *\/ so they don't count as rules or colour literals. */
function readCss() {
  return fs.readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Split CSS into { selector, body } blocks (no nested at-rules in this file). */
function cssBlocks(css) {
  const blocks = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(css)) !== null) {
    blocks.push({ selector: m[1].trim(), body: m[2] });
  }
  return blocks;
}

function customProps(body) {
  return new Set(Array.from(body.matchAll(/(--[\w-]+)\s*:/g), (m) => m[1]));
}

const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(/;

beforeEach(() => {
  localStorage.clear();
  jest.restoreAllMocks();
});

describe('AC-1: theme toggle in the header', () => {
  test('#theme-toggle is a plain button in the header, outside the range form', async () => {
    await loadApp();
    const button = toggle();
    expect(button).not.toBeNull();
    expect(button.tagName).toBe('BUTTON');
    expect(button.getAttribute('type')).toBe('button');
    expect(document.getElementById('app-header').contains(button)).toBe(true);
    expect(document.getElementById('range-form').contains(button)).toBe(false);
  });

  test('clicking switches dark -> light -> dark', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
    toggle().click();
    expect(theme()).toBe('light');
    toggle().click();
    expect(theme()).toBe('dark');
  });

  test('the label names the theme you will get, and follows each click', async () => {
    await loadApp();
    expect(toggle().textContent).toMatch(/light/i);
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light theme');
    toggle().click();
    expect(toggle().textContent).toMatch(/dark/i);
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('toggling makes no API calls', async () => {
    const { api } = await loadApp();
    const before = api.calls.length;
    toggle().click();
    toggle().click();
    expect(api.calls.length).toBe(before);
  });
});

describe('AC-2: data-theme on <html> and CSS variables', () => {
  test('the theme is set on document.documentElement', async () => {
    await loadApp();
    toggle().click();
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.body.hasAttribute('data-theme')).toBe(false);
  });

  test('app.js contains no colour literals', () => {
    const source = fs.readFileSync(APP_PATH, 'utf8');
    expect(source).not.toMatch(COLOUR_LITERAL);
  });

  test('style.css has colour literals only inside the two theme token blocks', () => {
    const blocks = cssBlocks(readCss());
    const tokenBlocks = blocks.filter((b) => /data-theme|^:root/.test(b.selector));
    expect(tokenBlocks.length).toBe(2);
    for (const b of blocks) {
      if (tokenBlocks.includes(b)) continue;
      if (COLOUR_LITERAL.test(b.body)) {
        throw new Error(`Colour literal outside the theme tokens in "${b.selector}"`);
      }
    }
  });

  test('the dark and light token blocks define the same variables', () => {
    const blocks = cssBlocks(readCss());
    const dark = blocks.find((b) => /\[data-theme="dark"\]/.test(b.selector));
    const light = blocks.find((b) => /\[data-theme="light"\]/.test(b.selector));
    expect(dark).toBeDefined();
    expect(light).toBeDefined();
    const darkProps = Array.from(customProps(dark.body)).sort();
    const lightProps = Array.from(customProps(light.body)).sort();
    expect(darkProps.length).toBeGreaterThan(0);
    expect(lightProps).toEqual(darkProps);
  });

  test('every var(--x) used in style.css is defined', () => {
    const css = readCss();
    const defined = customProps(css);
    const used = Array.from(css.matchAll(/var\(\s*(--[\w-]+)/g), (m) => m[1]);
    expect(used.length).toBeGreaterThan(0);
    for (const name of used) {
      if (!defined.has(name)) throw new Error(`${name} is used but never defined`);
    }
  });

  test.each([
    ['.chart-svg .bar'],
    ['.chart-svg .bar.warn'],
    ['.chart-svg .bar-label'],
    ['.chart-svg .bar-value']
  ])('%s takes its fill from a CSS variable', (selector) => {
    const block = cssBlocks(readCss()).find((b) => b.selector === selector);
    expect(block).toBeDefined();
    expect(block.body).toMatch(/fill:\s*var\(--[\w-]+\)/);
  });

  test('rendered chart shapes carry no inline colours', async () => {
    await loadApp();
    const shapes = document.querySelectorAll('#chart-on-time rect, #chart-on-time text, #chart-tickets rect, #chart-tickets text');
    expect(shapes.length).toBeGreaterThan(0);
    shapes.forEach((el) => {
      expect(el.hasAttribute('fill')).toBe(false);
      expect(el.hasAttribute('style')).toBe(false);
    });
  });
});

describe('AC-3: the choice is persisted in localStorage', () => {
  test('clicking saves the new theme', async () => {
    await loadApp();
    toggle().click();
    expect(localStorage.getItem(THEME_KEY)).toBe('light');
    toggle().click();
    expect(localStorage.getItem(THEME_KEY)).toBe('dark');
  });

  test('a stored light theme is restored on load', async () => {
    localStorage.setItem(THEME_KEY, 'light');
    await loadApp();
    expect(theme()).toBe('light');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to dark theme');
  });

  test('a stored dark theme is restored on load', async () => {
    localStorage.setItem(THEME_KEY, 'dark');
    await loadApp();
    expect(theme()).toBe('dark');
    expect(toggle().getAttribute('aria-label')).toBe('Switch to light theme');
  });

  test('blocked storage does not break loading or toggling', async () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    await loadApp();
    expect(theme()).toBe('dark');
    expect(() => toggle().click()).not.toThrow();
    expect(theme()).toBe('light');
  });
});

describe('AC-4: dark by default, OS setting ignored', () => {
  test('with nothing stored the theme is dark', async () => {
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('an OS preference for light is ignored', async () => {
    const original = window.matchMedia;
    window.matchMedia = jest.fn((query) => ({
      matches: /prefers-color-scheme:\s*light/.test(query),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {}
    }));
    try {
      await loadApp();
      expect(theme()).toBe('dark');
    } finally {
      window.matchMedia = original;
    }
  });

  test('an unrecognised stored value falls back to dark', async () => {
    localStorage.setItem(THEME_KEY, 'purple');
    await loadApp();
    expect(theme()).toBe('dark');
  });

  test('index.html starts dark and loads app.js in <head> so there is no light flash', () => {
    const html = readIndexHtml();
    expect(html).toMatch(/<html[^>]*\sdata-theme="dark"/);
    const head = html.match(/<head>([\s\S]*)<\/head>/)[1];
    expect(head).toMatch(/<script src="app\.js"><\/script>/);
  });

  test('resolveTheme and nextTheme', () => {
    const { resolveTheme, nextTheme } = requireApp();
    expect(resolveTheme(null)).toBe('dark');
    expect(resolveTheme(undefined)).toBe('dark');
    expect(resolveTheme('purple')).toBe('dark');
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
    expect(nextTheme('dark')).toBe('light');
    expect(nextTheme('light')).toBe('dark');
  });
});

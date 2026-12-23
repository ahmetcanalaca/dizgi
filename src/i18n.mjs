export let language = 'tr';
const dynamic = new Map();
const originals = new WeakMap();
const attributes = ['aria-label', 'alt', 'title', 'placeholder', 'href'];

export function t(tr, en) {
  return language === 'en' ? (en ?? tr) : tr;
}

function update(element, property, pair) {
  const value = t(...pair);
  if (property === 'textContent') element.textContent = value;
  else element.setAttribute(property, value);
}

function bind(element, property, pair) {
  if (!dynamic.has(element)) dynamic.set(element, new Map());
  dynamic.get(element).set(property, pair);
  update(element, property, pair);
}

export function text(element, tr, en) {
  bind(element, 'textContent', [tr, en]);
}

export function attribute(element, name, tr, en) {
  bind(element, name, [tr, en]);
}

export function setLanguage(next) {
  language = next === 'en' ? 'en' : 'tr';
  document.documentElement.lang = language;
  document.title = t('Dizgi — LaTeX çalışma alanı', 'Dizgi — LaTeX workspace');
  for (const element of document.querySelectorAll('[data-en], [data-en-label], [data-en-alt], [data-en-title], [data-en-placeholder], [data-en-href]')) {
    if (!originals.has(element)) {
      const translations = new Map();
      if (element.hasAttribute('data-en')) translations.set('textContent', [element.textContent, element.dataset.en]);
      for (const name of attributes) {
        const english = element.getAttribute(`data-en-${name === 'aria-label' ? 'label' : name}`);
        if (english !== null) translations.set(name, [element.getAttribute(name), english]);
      }
      originals.set(element, translations);
    }
    for (const [property, pair] of originals.get(element)) update(element, property, pair);
  }
  for (const [element, properties] of dynamic) {
    for (const [property, pair] of properties) update(element, property, pair);
  }
}

export class InputError extends Error {
  constructor(tr, en) {
    super(tr);
    this.english = en;
  }
}

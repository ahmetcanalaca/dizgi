import { InputError } from './i18n.mjs';

const languages = new Map([
  ['english', 'English'], ['ingilizce', 'English'], ['turkish', 'Turkish'], ['turkce', 'Turkish'],
  ['german', 'German'], ['deutsch', 'German'], ['almanca', 'German'],
  ['french', 'French'], ['francais', 'French'], ['fransizca', 'French'],
  ['spanish', 'Spanish'], ['espanol', 'Spanish'], ['ispanyolca', 'Spanish'],
]);

const fold = value => value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('ı', 'i');

export function translationIntent(prompt, paths) {
  const command = fold(prompt.trim()).replace(/[’‘]/g, "'");
  const fileName = /[\p{L}\p{N}_./-]+\.tex\b/gu;
  const mentioned = [...command.matchAll(fileName)].map(match => match[0]);
  const wording = command.replace(fileName, ' ');
  if (/\b(?:lines?|paragraphs?|sentences?|excerpts?|selection|selected|satir\w*|paragraf\w*|cumle\w*|secili|nasil)\b/.test(wording)) return;
  const names = paths.map(path => [path, fold(path)]);
  const exact = names.filter(([, path]) => command.includes(path) && mentioned.some(name => path.endsWith(name)));
  const byName = names.filter(([, path]) => mentioned.includes(path.split('/').at(-1)));
  const match = command.match(/(?:^|\s)([a-z]+)(?:'ye|'ya)?\s+(?:cevir|donustur|yap)\b/) ??
    command.match(/\b(?:to|into)\s+([a-z]+)\b/) ?? command.match(/\b([a-z]+)[.!?]*$/);
  const target = match && (languages.get(match[1]) ??
    languages.get(match[1].replace(/(?:ye|ya)$/u, '')) ?? languages.get(match[1].slice(0, -1)));
  const turkish = /\b(?:cevir|donustur)\b/.test(command) || (/\byap\b/.test(command) &&
    /\b(?:hepsini|tumunu|tamamini|butun|metni|metinleri|yazilari|dosyasini|belgeyi|tex(?:'i)?)\b/.test(command));
  const english = /^(?:please\s+)?(?:translate\b|(?:make|convert)\s+(?:all|the)\b)/.test(command);
  if (!target || (!turkish && !english) || !(mentioned.length || /\b(?:file|document|dosya\w*|belge\w*)\b/.test(command))) return;
  const source = wording.match(/\bfrom\s+([a-z]+)\b/) ??
    wording.match(/\b([a-z]+?)'?(?:den|dan)\b/) ??
    wording.match(/\b([a-z]+)\s+(?:text|prose|content|writing|metin\w*|yazi\w*)\b/);
  const candidates = mentioned.length === 1 ? (exact.length ? exact : byName) : [];
  return {
    target,
    source: languages.get(source?.[1]) ?? '',
    path: candidates.length === 1 ? candidates[0][0] : undefined,
    needsFile: mentioned.length > 0 && candidates.length !== 1,
    main: /\b(?:main (?:file|document)|ana (?:dosya|belge))/.test(command),
  };
}

function languageLabel(value) {
  const name = value.trim();
  return name.length <= 64 && /^[\p{L}\p{M}\p{N} ()'-]+$/u.test(name) ? (languages.get(fold(name)) ?? name) : '';
}

export function translationRequest(model, target, prose, { source = '', local = false } = {}) {
  const into = languageLabel(target);
  const from = languageLabel(source);
  if (!into) throw new InputError('Geçerli bir hedef dil girin.', 'Enter a valid target language.');
  if (source.trim() && !from) throw new InputError('Geçerli bir kaynak dil girin.', 'Enter a valid source language.');
  const direction = from ? `from ${from} into ${into}` : `into ${into}`;
  const instruction = local
    ? `Translate the ${from ? `${from} ` : ''}text to ${into}. Output the ${into} translation only.`
    : `Translate the user's text ${direction}. Return only the translation, without notes or Markdown. Keep names and numbers.`;
  return {
    model, stream: false,
    messages: [
      { role: 'system', content: instruction },
      { role: 'user', content: prose },
    ],
  };
}

const maxUnit = 240;
const maxUnits = 160;
const metadata = new Set(['title', 'author', 'date', 'subtitle']);
const textArgs = new Set([
  ...metadata, 'part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph',
  'caption', 'captionof', 'footnote', 'footnotetext', 'emph', 'textbf', 'textit', 'textsl', 'textsc',
  'textsf', 'texttt', 'textrm', 'textup', 'textnormal', 'underline', 'mbox', 'thanks', 'enquote', 'foreignlanguage', 'href',
]);
const secondArg = new Set(['href', 'foreignlanguage', 'captionof']);
const textOptions = new Set(['part', 'chapter', 'section', 'subsection', 'subsubsection', 'paragraph', 'subparagraph', 'caption', 'item']);
const displayNames = /^\\(?:contents|abstract|bib|ref|part|chapter|appendix|figure|table|listfigure|listtable|index)name$/;
const opaqueEnv = /^(?:math|displaymath|equation|eqnarray|IEEEeqnarray|align|alignat|flalign|gather|multline|dmath|split|cases|array|[pbBvV]?matrix|verbatim|Verbatim|lstlisting|listing|tcblisting|minted|comment|filecontents|luacode|alltt|tikzpicture|pgfpicture|picture|axis|algorithmic)\*?$/;
const accents = new Set(['"', "'", '`', '^', '~', '=', '.', 'c', 'v', 'u', 'r', 'H', 'k', 'b', 'd', 't']);
const control = /\\([a-zA-Z@]+|[^])/y;
const syntax = /[\\%${}\[\]#&_^~\n]/;
const outputSyntax = /[\\%${}\[\]#&_^~`\r\n\u0000-\u001f\u007f\u2028\u2029\p{Cf}]/u;

function lineEnd(source, at, end) {
  const next = source.indexOf('\n', at);
  return next < 0 ? end : Math.min(next, end);
}

function skipTrivia(source, at, end) {
  while (at < end) {
    if (source[at] === '%') at = lineEnd(source, at, end);
    else if (/\s/.test(source[at])) at++;
    else break;
  }
  return at;
}

function groupEnd(source, start, end) {
  const stack = [source[start] === '{' ? '}' : ']'];
  for (let at = start + 1; at < end; at++) {
    const char = source[at];
    if (char === '\\') at++;
    else if (char === '%') at = lineEnd(source, at, end);
    else if (char === '{' || (char === '[' && stack.at(-1) === ']')) stack.push(char === '{' ? '}' : ']');
    else if (char === stack.at(-1)) {
      stack.pop();
      if (!stack.length) return at;
    }
  }
  return end;
}

function skipMath(source, at, end, delimiter) {
  while (at < end) {
    if (source.startsWith(delimiter, at)) return Math.min(end, at + delimiter.length);
    if (source[at] === '%') at = lineEnd(source, at, end);
    else at += source[at] === '\\' ? 2 : 1;
  }
  return end;
}

function environmentEnd(source, at, end, name) {
  const tag = new RegExp(String.raw`\\end\s*\{\s*${name.replace('*', '\\*')}\s*\}`, 'y');
  while (at < end) {
    if (source[at] === '%') at = lineEnd(source, at, end);
    else if (source[at] === '\\') {
      tag.lastIndex = at;
      if (tag.test(source)) return Math.min(tag.lastIndex, end);
      at += 2;
    } else at++;
  }
  return end;
}

function proseSpans(source) {
  const spans = [];
  let documentStart = 0;
  let documentEnd = source.length;

  function scan(start, end, depth = 0, meta = false) {
    // Unknown or deeply nested constructs stay byte-for-byte unchanged.
    if (depth > 20) return;
    for (let at = start; at < end;) {
      const char = source[at];
      if (char === '%') at = lineEnd(source, at, end);
      else if (char === '$') {
        const delimiter = source[at + 1] === '$' ? '$$' : '$';
        at = skipMath(source, at + delimiter.length, end, delimiter);
      } else if (char === '{') {
        const close = groupEnd(source, at, end);
        if (close < end) scan(at + 1, close, depth + 1, meta);
        at = close + 1;
      } else if (char === '\\') {
        control.lastIndex = at;
        const token = control.exec(source);
        if (!token || control.lastIndex > end) break;
        const name = token[1];
        at = control.lastIndex;
        if (name === '(' || name === '[') {
          at = skipMath(source, at, end, name === '(' ? '\\)' : '\\]');
          continue;
        }
        if (accents.has(name)) {
          at = skipTrivia(source, at, end);
          if (at < end) at = source[at] === '{' ? groupEnd(source, at, end) + 1 : at + 1;
          continue;
        }
        if (['verb', 'Verb', 'lstinline'].includes(name)) {
          if (source[at] === '*') at++;
          const stop = lineEnd(source, at, end);
          if (name === 'lstinline' && source[at] === '[') at = groupEnd(source, at, stop) + 1;
          const delimiter = source[at];
          const close = delimiter && source.indexOf(delimiter, at + 1);
          at = close >= at && close < stop ? close + 1 : stop;
          continue;
        }
        if (['input', 'include', 'endinput'].includes(name)) {
          if (name === 'endinput') return;
          const open = skipTrivia(source, at, end);
          if (open < end && source[open] !== '{') {
            at = open;
            while (at < end && !/[\s%]/.test(source[at])) at++;
            continue;
          }
        }
        if (/^(?:long|global|outer|protected)$/.test(name)) continue;
        if (/^(?:[gex]?def|let|futurelet|catcode|mathcode|lccode|uccode|sfcode|delcode)$/.test(name)) {
          const stop = lineEnd(source, at, end);
          const definition = name.endsWith('def') ? source.indexOf('{', at) : -1;
          at = definition >= 0 && definition < end ? groupEnd(source, definition, end) + 1 : stop;
          continue;
        }
        if (!/^[a-zA-Z@]+$/.test(name) && name !== '\\') continue;
        if (source[at] === '*') at++;
        let arg = 0;
        let displayName = false;
        for (;;) {
          const open = skipTrivia(source, at, end);
          const bracket = source[open];
          if (open >= end || (bracket !== '[' && bracket !== '{')) break;
          const close = groupEnd(source, open, end);
          if (close === end) { at = end; break; }
          at = close + 1;
          if (bracket === '{') arg++;
          if (arg === 1 && bracket === '{' && (name === 'begin' || name === 'end')) {
            const env = source.slice(open + 1, close).trim();
            if (depth === 0 && env === 'document') {
              if (name === 'begin' && !documentStart) documentStart = at;
              if (name === 'end') documentEnd = token.index;
              break;
            }
            if (name === 'begin' && opaqueEnv.test(env)) {
              at = environmentEnd(source, at, end, env);
              break;
            }
          }
          if (name === 'renewcommand' && arg === 1) {
            displayName = bracket === '{' && displayNames.test(source.slice(open + 1, close).trim());
          }
          if ((bracket === '[' && arg === 0 && textOptions.has(name)) ||
              (bracket === '{' && ((textArgs.has(name) && arg === (secondArg.has(name) ? 2 : 1)) || (displayName && arg === 2)))) {
            scan(open + 1, close, depth + 1, meta || metadata.has(name) || displayName);
          }
          if ((bracket === '{' && (name === 'end' || (textArgs.has(name) && arg === (secondArg.has(name) ? 2 : 1)))) ||
              (bracket === '[' && name === 'item')) break;
        }
      } else if (syntax.test(char)) at++;
      else {
        const from = at++;
        while (at < end && !syntax.test(source[at])) at++;
        spans.push({ from, to: at, meta });
      }
    }
  }

  scan(0, source.length);
  return spans.filter(span => span.to <= documentEnd && (span.meta || span.from >= documentStart));
}

export function translationUnits(source, from, to) {
  const units = [];
  for (const span of proseSpans(source)) {
    let start = Math.max(from, span.from);
    const end = Math.min(to, span.to);
    while (start < end) {
      const window = source.slice(start, Math.min(end, start + maxUnit + 1));
      let cut = window.length;
      if (window.length > maxUnit) {
        const breaks = [...window.matchAll(/[ \t]+/g)];
        const sentence = breaks.findLast(match => match.index >= maxUnit / 3 && /[.!?…]/.test(window[match.index - 1]));
        cut = (sentence ?? breaks.findLast(match => match.index > 0))?.index ?? maxUnit;
        if (/[\uD800-\uDBFF]$/.test(window.slice(0, cut))) cut--;
      }
      const piece = window.slice(0, cut);
      const prose = piece.trim();
      if (/\p{L}/u.test(prose)) {
        const offset = start + piece.indexOf(prose);
        units.push({ from: offset, to: offset + prose.length, prose });
        if (units.length > maxUnits) throw new InputError(
          'Bu dosyada çok fazla metin bölümü var. Çeviri için daha kısa bir satır aralığı seçin.',
          'This file has too many text sections. Select a shorter line range to translate.',
        );
      }
      start += cut;
    }
  }
  return units;
}

function repeats(words) {
  for (let start = 0; start < words.length; start++) {
    for (let width = 1; start + width * 2 <= words.length; width++) {
      const count = width < 3 ? 4 : 2;
      if (start + width * count > words.length || words[start] !== words[start + width]) continue;
      let offset = width + 1;
      while (offset < width * count && words[start + offset] === words[start + offset % width]) offset++;
      if (offset === width * count) return true;
    }
  }
  return false;
}

export function checkTranslation(prose, output, seen) {
  const value = output.trim();
  if (value === prose) return value;
  const words = fold(value).match(/[\p{L}\p{N}]+/gu) ?? [];
  const key = words.join(' ');
  const previous = seen.get(key) ?? new Set();
  if (!/\p{L}/u.test(value) || value.length > Math.max(48, prose.length * 4) || outputSyntax.test(value) ||
      /^(?:translation\s*:|here(?:'s| is) (?:the|your) translation\b|(?:the )?(?:text|input|sentence) (?:is )?already (?:in|written in)\b|(?:use|return|provide|please use)\b.*\b(?:code block|only the translation)\b)/i.test(value) ||
      repeats(words) || (!previous.has(prose) && previous.size >= (words.length >= 5 ? 1 : 2))) {
    throw new InputError(
      'Model geçersiz veya tekrarlı bir çeviri döndürdü. Dosya değiştirilmedi; daha kısa bir aralık veya başka bir model deneyin.',
      'The model returned an invalid or repetitive translation. The file was not changed; try a shorter range or another model.',
    );
  }
  previous.add(prose);
  seen.set(key, previous);
  return value;
}

export function previewTranslation(source, from, to, changes) {
  let preview = '';
  for (const change of changes) {
    preview += source.slice(from, change.from) + change.insert;
    from = change.to;
  }
  return preview + source.slice(from, to);
}

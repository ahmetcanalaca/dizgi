import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkTranslation, previewTranslation, translationIntent, translationRequest, translationUnits } from '../src/tex-translation.mjs';

test('prepares the reported file translation request without guessing missing or ambiguous files', () => {
  const prompt = "main.tex'teki Türkçe yazıların hepsini İngilizce yap";
  assert.deepEqual(translationIntent(prompt, ['other.tex', 'main.tex']), {
    path: 'main.tex', source: 'Turkish', target: 'English', needsFile: false, main: false,
  });
  assert.equal(translationIntent('Translate chapters/giris.tex to English.', ['giris.tex', 'chapters/giris.tex']).path, 'chapters/giris.tex');
  assert.equal(translationIntent(prompt, ['a/main.tex', 'b/main.tex']).needsFile, true);
  assert.equal(translationIntent('eksik.tex dosyasını İngilizceye çevir', ['main.tex']).needsFile, true);
  assert.equal(translationIntent('main.tex içinde İngilizce satır var mı?', ['main.tex']), undefined);
  assert.equal(translationIntent('Translate the first paragraph in main.tex to English.', ['main.tex']), undefined);
  assert.deepEqual(translationRequest('local', 'İngilizce', 'Merhaba.').messages, [
    { role: 'system', content: "Translate the user's text into English. Return only the translation, without notes or Markdown. Keep names and numbers." },
    { role: 'user', content: 'Merhaba.' },
  ]);
});

test('rewrites only supported prose spans, leaving LaTeX syntax, equations and references intact', () => {
  const source = String.raw`\documentclass{article}
\newcommand{\ornek}[1]{Komut #1}
\renewcommand{\contentsname}{İçindekiler}
\title{Türkçe başlık}
\begin{document}
\section[Kısa]{Uzun başlık}\label{Türkçe etiket}
Bir giriş.\cite[Ek bilgi]{ornek2026} % Türkçe yorum
\textbf{Kalın metin} \href{https://example.test/turkce}{Bağlantı}
\( x = \text{denklem} \) ve $f(y) = y^2$.
\begin{align*}
  % \end{align*}
  A &= \text{denklemdeki Türkçe}
\end{align*}
\verb|değişmez| \input{bolumler/giris} \input bolumler/diger \"{O}
\begin{lstlisting}
  print("Türkçe kod")
\end{lstlisting}
\end{document}
Türkçe not`;
  const prose = new Map([
    ['İçindekiler', 'Contents'], ['Türkçe başlık', 'English title'], ['Kısa', 'Short'], ['Uzun başlık', 'Long title'],
    ['Bir giriş.', 'An introduction.'], ['Kalın metin', 'Bold text'], ['Bağlantı', 'Link'], ['ve', 'and'],
  ]);
  const units = translationUnits(source, 0, source.length);
  assert.deepEqual(units.map(unit => unit.prose), [...prose.keys()]);
  const changes = units.map(({ from, to, prose: original }) => ({ from, to, insert: prose.get(original) }));
  assert.equal(previewTranslation(source, 0, source.length, changes),
    [...prose].reduce((expected, [from, to]) => expected.replace(from === 've' ? '\\) ve $' : from, from === 've' ? '\\) and $' : to), source));
  const from = source.indexOf('Kalın metin');
  const end = source.indexOf('denklem} \\)');
  assert.deepEqual(translationUnits(source, from, end).map(unit => unit.prose), ['Kalın metin', 'Bağlantı']);
  const long = `${'Bu uzun bir Türkçe cümledir. '.repeat(21)}\nBaşka satır.`;
  const bounded = translationUnits(long, 0, long.length);
  assert.ok(bounded.length > 2);
  assert.ok(bounded.every(unit => unit.prose.length <= 240 && unit.prose.endsWith('.')));
  assert.equal(previewTranslation(long, 0, long.length, bounded.map(unit => ({ ...unit, insert: unit.prose }))), long);
});

test('rejects repeated instructions, duplicate filler across units, and introduced syntax', () => {
  const seen = new Map();
  for (const bad of [
    'Use a LaTeX code block. Use a LaTeX code block.',
    'This is a test. This is a test.',
    'This is a test. This is a test. End.',
    String.raw`Translated \input{other}`,
    'A title & another title',
    'Translation: An example.',
    'The text is already in English.',
  ]) assert.throws(() => checkTranslation('Bu bir örnektir.', bad, seen), /geçersiz veya tekrarlı/);
  const reply = 'Here is a short test sentence.';
  assert.equal(checkTranslation('Bu kısa bir deneme cümlesidir.', reply, seen), reply);
  assert.throws(() => checkTranslation('Burası bir sınıftır.', reply, seen), /tekrarlı/);
  assert.equal(checkTranslation('Tamam.', 'Okay.', seen), 'Okay.');
  assert.equal(checkTranslation('Peki.', 'Okay.', seen), 'Okay.');
  assert.throws(() => checkTranslation('Görüşmeyeli uzun zaman oldu.', 'Okay.', seen), /tekrarlı/);
  assert.equal(checkTranslation('Already English.', 'Already English.', seen), 'Already English.');
});

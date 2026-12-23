import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync } from 'fflate';
import { addMacroPackageZip, newProject } from '../src/project.mjs';
import { needsCMLatin, texFailure } from '../src/tex-diagnostics.mjs';

test('diagnoses the missing package instead of the next line or the WASM exit wrapper', () => {
  const result = {
    success: false,
    logs: [
      { exit_code: 0, stdout: '', log: '', stderr: 'program exited (with status: 1)' },
      { exit_code: 1, stdout: '', log: "! LaTeX Error: File `xcolor.sty' not found.\n! Emergency stop.\nl.15 \\usepackage{titlesec}" },
    ],
  };
  assert.deepEqual(texFailure(result), { kind: 'package', name: 'xcolor.sty' });
  assert.equal(needsCMLatin(result), false);
});

test('retries with bundled CM-Super only for a matching missing font', () => {
  assert.equal(needsCMLatin({ success: false, log: '!pdfTeX error: /bin/busytex (file cm-super-t1.enc): cannot open encoding file for reading' }), true);
  assert.equal(needsCMLatin({ success: false, log: '!pdfTeX error: (file proprietary.pfb): cannot open Type 1 font file' }), false);
});

test('installs runtime macro files from a TDS ZIP without replacing project files', () => {
  const project = newProject('Deneme', 'Kaynak');
  const encoder = new TextEncoder();
  const zip = zipSync({
    'tex/latex/local/testpkg.sty': encoder.encode(String.raw`\ProvidesPackage{testpkg}`),
    'tex/latex/local/testpkg.def': encoder.encode(String.raw`\def\testpkg{Deneme}`),
    'doc/latex/local/readme.pdf': new Uint8Array([0]),
  });
  assert.equal(addMacroPackageZip(project, zip), 2);
  assert.equal(project.files['main.tex'], 'Kaynak');
  assert.equal(project.files['testpkg.def'], String.raw`\def\testpkg{Deneme}`);
  assert.equal(Object.keys(project.files).length, 3);
  assert.throws(() => addMacroPackageZip(project, zip), /aynı adlı/);
  assert.equal(Object.keys(project.files).length, 3);
});

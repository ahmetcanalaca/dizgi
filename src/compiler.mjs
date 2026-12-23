import { BusyTexRunner, PdfLatex } from 'texlyre-busytex';
import { needsCMLatin } from './tex-diagnostics.mjs';

export function createCompiler(onDownloadProgress, onFontRecovery) {
  const assetUrl = new URL('./busytex/', import.meta.url).href;
  async function run({ input, mainTexPath, additionalFiles }, signal, extraFonts) {
    signal.throwIfAborted();
    const packages = ['texlive-basic.js', 'dizgi-latex-2026-v2.js'];
    if (extraFonts) packages.push('dizgi-cm-super-2026.js');
    const engine = new BusyTexRunner({
      busytexBasePath: assetUrl.slice(0, -1),
      preloadDataPackages: packages.map(name => `${assetUrl}${name}`),
      initRetries: 0,
      onDownloadProgress,
    });
    let onAbort;
    const aborted = new Promise((_, reject) => {
      onAbort = () => reject(signal.reason);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([
        new PdfLatex(engine).compile({ input, mainTexPath, additionalFiles, rerun: true, verbose: 'silent', shellEscape: false }),
        aborted,
      ]);
    } finally {
      signal.removeEventListener('abort', onAbort);
      engine.terminate();
    }
  }
  return async function compile(request, signal) {
    const result = await run(request, signal, false);
    if (!needsCMLatin(result)) return result;
    signal.throwIfAborted();
    onFontRecovery();
    return run(request, signal, true);
  };
}

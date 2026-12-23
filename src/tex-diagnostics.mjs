export function texFailure(result) {
  const entries = result.logs ?? [];
  const last = entries.findLast(entry => entry.exit_code !== 0) ?? entries.at(-1);
  const output = last ? `${last.log}\n${last.stdout}` : result.log ?? '';
  const missing = /\bFile\s+[`'"]([^`'"\r\n]+)[`'"]\s+not found/i.exec(output)?.[1];
  if (missing) {
    return { kind: /\.(?:sty|cls|def|cfg|fd|clo|ldf)$/i.test(missing) ? 'package' : 'file', name: missing };
  }
  const font = /pdfTeX error:[^\n]*?\(file\s+([^)]+)\):\s*cannot open/i.exec(output)?.[1];
  if (font) return { kind: 'font', name: font.trim() };
  const detail = /^!\s+(.+)\s*$/m.exec(output)?.[1];
  const line = /^l\.(\d+)\b/m.exec(output)?.[1];
  return detail ? { kind: 'latex', detail, line } : { kind: 'unknown' };
}

export function needsCMLatin(result) {
  if (result.success && result.pdf?.length) return false;
  const failure = texFailure(result);
  return failure.kind === 'font' && /^(?:cm-super-(?:t1|ts1)\.enc|sf[a-z]+\d+\.pfb)$/i.test(failure.name);
}

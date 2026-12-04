// RFC 4180 CSV writer (with formula-injection neutralization) and a linear-time parser.

const DANGEROUS_START = new Set(['=', '+', '-', '@', '\t', '\r']);

export function neutralizeCell(v) {
  const s = v === null || v === undefined ? '' : String(v);
  return s.length && DANGEROUS_START.has(s[0]) ? "'" + s : s;
}

function quote(s) {
  if (s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r') || s.startsWith(' ') || s.endsWith(' ')) {
    return '"' + s.split('"').join('""') + '"';
  }
  return s;
}

// rows: array of arrays. Numbers are written as plain numbers (not neutralized, they are ours).
export function toCSV(rows, { bom = true } = {}) {
  const lines = rows.map((r) => r.map((c) => (typeof c === 'number' && Number.isFinite(c) ? String(c) : quote(neutralizeCell(c)))).join(','));
  return (bom ? '\ufeff' : '') + lines.join('\r\n') + '\r\n';
}

// Parse CSV text. Handles quotes, escaped quotes, commas and newlines inside quotes.
export function parseCSV(text, { maxRows = 200000, delimiter = null } = {}) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!delimiter) {
    const firstLine = text.slice(0, Math.min(text.length, 2000)).split('\n')[0];
    const commas = firstLine.split(',').length;
    const semis = firstLine.split(';').length;
    const tabs = firstLine.split('\t').length;
    delimiter = tabs > commas && tabs > semis ? '\t' : semis > commas ? ';' : ',';
  }
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  let tooMany = false;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      row.push(field);
      field = '';
      i++;
      continue;
    }
    if (ch === '\r' || ch === '\n') {
      row.push(field);
      field = '';
      if (!(row.length === 1 && row[0] === '')) rows.push(row);
      row = [];
      if (ch === '\r' && text[i + 1] === '\n') i++;
      i++;
      if (rows.length > maxRows) {
        tooMany = true;
        break;
      }
      continue;
    }
    field += ch;
    i++;
  }
  if (!tooMany && (field !== '' || row.length)) {
    row.push(field);
    if (!(row.length === 1 && row[0] === '')) rows.push(row);
  }
  return { rows, delimiter, tooMany, unterminated: inQuotes };
}

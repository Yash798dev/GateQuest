import fs from 'fs';

/**
 * Parses dataset text that is either a single JSON document or several JSON
 * arrays/objects written back to back (as in GATE_2026_CS1_dataset_enriched.txt).
 * Arrays are flattened into one list of questions.
 */
export function parseDatasetText(text: string): any[] {
  const src = text.replace(/^﻿/, '');
  try {
    const whole = JSON.parse(src);
    return Array.isArray(whole) ? whole : [whole];
  } catch {
    // fall through to the multi-document scanner
  }

  const out: any[] = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    while (i < n && /\s/.test(src[i])) i++;
    if (i >= n) break;
    const open = src[i];
    if (open !== '[' && open !== '{') {
      throw new Error(`Unexpected character "${src[i]}" at offset ${i} while splitting concatenated JSON`);
    }
    const close = open === '[' ? ']' : '}';
    let depth = 0;
    let inStr = false;
    let esc = false;
    let j = i;
    for (; j < n; j++) {
      const c = src[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === open) depth++;
      else if (c === close) {
        depth--;
        if (depth === 0) break;
      }
    }
    if (depth !== 0) throw new Error(`Unterminated JSON value starting at offset ${i}`);
    const value = JSON.parse(src.slice(i, j + 1));
    if (Array.isArray(value)) out.push(...value);
    else out.push(value);
    i = j + 1;
  }
  return out;
}

export function loadDatasetFile(file: string): any[] {
  return parseDatasetText(fs.readFileSync(file, 'utf8'));
}

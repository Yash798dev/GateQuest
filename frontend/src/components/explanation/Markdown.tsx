import { Fragment, useMemo, type ReactNode } from 'react';
import { MathText } from '../MathText';
import { cn } from '../../utils/cn';

/**
 * Small, dependency-free renderer for the hand-written solution book.
 * Supports: paragraphs, headings (###), **bold**, *italic*, `code`, bullet/numbered lists, GFM tables,
 * > callouts, ``` code fences, ```svg diagrams and LaTeX math ($...$ and $$...$$ via KaTeX).
 * It never injects raw HTML: SVG is shown through an <img> data URI, so scripts inside it cannot run.
 */

type Block =
  | { t: 'p'; text: string }
  | { t: 'h'; text: string }
  | { t: 'ul'; items: string[] }
  | { t: 'ol'; items: string[] }
  | { t: 'quote'; text: string }
  | { t: 'code'; lang: string; code: string }
  | { t: 'svg'; svg: string }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'math'; tex: string };

const splitRow = (line: string) =>
  line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') { i++; continue; }

    const fence = /^```(\w*)\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) body.push(lines[i++]);
      i++;
      const code = body.join('\n');
      blocks.push(fence[1] === 'svg' ? { t: 'svg', svg: code } : { t: 'code', lang: fence[1], code });
      continue;
    }
    if (line.trim().startsWith('$$')) {
      const body: string[] = [line.trim()];
      if (!(line.trim().length > 4 && line.trim().endsWith('$$'))) {
        i++;
        while (i < lines.length) { body.push(lines[i]); if (lines[i].trim().endsWith('$$')) break; i++; }
      }
      i++;
      blocks.push({ t: 'math', tex: body.join('\n').trim().replace(/^\$\$/, '').replace(/\$\$$/, '').trim() });
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) { blocks.push({ t: 'h', text: line.replace(/^#{1,4}\s+/, '') }); i++; continue; }
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      const head = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(splitRow(lines[i++]));
      blocks.push({ t: 'table', head, rows });
      continue;
    }
    if (/^>\s?/.test(line)) {
      const q: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) q.push(lines[i++].replace(/^>\s?/, ''));
      blocks.push({ t: 'quote', text: q.join('\n') });
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*[-*•]\s+/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*[-*•]\s+/.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(item);
      }
      blocks.push({ t: 'ul', items });
      continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        let item = lines[i++].replace(/^\s*\d+[.)]\s+/, '');
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*\d+[.)]\s+/.test(lines[i])) item += ' ' + lines[i++].trim();
        items.push(item);
      }
      blocks.push({ t: 'ol', items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !/^(```|#{1,4}\s|>\s?|\s*[-*•]\s+|\s*\d+[.)]\s+|\|)/.test(lines[i]) && !lines[i].trim().startsWith('$$')) para.push(lines[i++]);
    if (para.length === 0) { para.push(lines[i++]); }
    blocks.push({ t: 'p', text: para.join('\n') });
  }
  return blocks;
}

const INLINE = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\*\*[^*]+?\*\*|`[^`\n]+`|(?<![*\w])\*[^*\n]+?\*(?![*\w]))/g;

function Inline({ text }: { text: string }) {
  const parts = text.split(INLINE);
  return (
    <>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (part.startsWith('$')) return <MathText key={idx} text={part} className="whitespace-normal" />;
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={idx} className="font-semibold text-foreground"><Inline text={part.slice(2, -2)} /></strong>;
        if (part.startsWith('`') && part.endsWith('`') && part.length > 2) return <code key={idx} className="rounded bg-secondary px-1 py-0.5 font-mono text-[0.9em]">{part.slice(1, -1)}</code>;
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={idx}><Inline text={part.slice(1, -1)} /></em>;
        return <Fragment key={idx}>{part}</Fragment>;
      })}
    </>
  );
}

function SvgDiagram({ svg }: { svg: string }) {
  const src = useMemo(() => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`, [svg]);
  return (
    <figure className="my-3 overflow-x-auto rounded-xl border border-border bg-white p-2 dark:bg-neutral-100">
      <img src={src} alt="Diagram illustrating the solution" className="mx-auto h-auto max-w-full" loading="lazy" />
    </figure>
  );
}

export function Markdown({ text, className }: { text: string; className?: string }): ReactNode {
  const blocks = useMemo(() => parseBlocks(text), [text]);
  return (
    <div className={cn('space-y-2.5 text-[14px] leading-7 text-foreground/90', className)}>
      {blocks.map((b, idx) => {
        switch (b.t) {
          case 'p':
            return <p key={idx} className="whitespace-pre-line break-words"><Inline text={b.text} /></p>;
          case 'h':
            return <h4 key={idx} className="pt-1 text-[13px] font-bold uppercase tracking-wide text-muted-foreground"><Inline text={b.text} /></h4>;
          case 'ul':
            return <ul key={idx} className="list-disc space-y-1 pl-5">{b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}</ul>;
          case 'ol':
            return <ol key={idx} className="list-decimal space-y-1 pl-5">{b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}</ol>;
          case 'quote':
            return <blockquote key={idx} className="rounded-lg border-l-4 border-primary/60 bg-primary/8 px-3 py-2 text-[13.5px]"><Inline text={b.text} /></blockquote>;
          case 'code':
            return <pre key={idx} className="code-block my-1 overflow-x-auto whitespace-pre text-[12.5px] leading-6"><code>{b.code}</code></pre>;
          case 'svg':
            return <SvgDiagram key={idx} svg={b.svg} />;
          case 'math':
            return <div key={idx} className="overflow-x-auto py-1 text-center"><MathText text={`$$${b.tex}$$`} className="whitespace-normal" /></div>;
          case 'table':
            return (
              <div key={idx} className="overflow-x-auto rounded-lg border border-border">
                <table className="w-full min-w-max border-collapse text-left text-[13px]">
                  <thead className="bg-secondary/60">
                    <tr>{b.head.map((h, j) => <th key={j} className="border-b border-border px-3 py-2 font-semibold"><Inline text={h} /></th>)}</tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j} className="border-b border-border/60 last:border-0">
                        {r.map((c, k) => <td key={k} className="px-3 py-1.5 align-top"><Inline text={c} /></td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}

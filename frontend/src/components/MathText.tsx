import { useMemo, type ReactNode } from 'react';
import katex from 'katex';
import { cn } from '../utils/cn';

const MATH_PATTERN = /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\])/g;

function renderMath(expression: string, displayMode: boolean, key: string): ReactNode {
  let html = '';
  try {
    html = katex.renderToString(expression, {
      displayMode,
      throwOnError: false,
      strict: 'ignore',
      trust: false,
      output: 'html'
    });
  } catch {
    return <span key={key}>{displayMode ? `$$${expression}$$` : `$${expression}$`}</span>;
  }
  return (
    <span
      key={key}
      className={displayMode ? 'block overflow-x-auto py-1' : 'inline'}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * Renders text that may contain explicit LaTeX delimiters ($…$, $$…$$, \(…\), \[…\]).
 * Text without delimiters is returned untouched so the original GATE wording is preserved.
 */
export function MathText({ text, className }: { text: string; className?: string }) {
  const parts = useMemo(() => text.split(MATH_PATTERN), [text]);

  return (
    <span className={cn('whitespace-pre-wrap break-words', className)}>
      {parts.map((part, index) => {
        if (!part) return null;
        if (part.startsWith('$$') && part.endsWith('$$') && part.length > 4) {
          return renderMath(part.slice(2, -2), true, `m${index}`);
        }
        if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
          return renderMath(part.slice(1, -1), false, `m${index}`);
        }
        if (part.startsWith('\\[') && part.endsWith('\\]')) {
          return renderMath(part.slice(2, -2), true, `m${index}`);
        }
        if (part.startsWith('\\(') && part.endsWith('\\)')) {
          return renderMath(part.slice(2, -2), false, `m${index}`);
        }
        return <span key={`t${index}`}>{part}</span>;
      })}
    </span>
  );
}

const CODE_SIGNALS = [
  '#include',
  '#define',
  'printf(',
  'scanf(',
  'int main',
  'void ',
  'for (',
  'for(',
  'while (',
  'while(',
  'return ',
  'struct ',
  'malloc(',
  'printf (',
  '⇒',
  '=>'
];

function looksLikeCode(block: string): boolean {
  const trimmed = block.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#include') || trimmed.startsWith('```')) return true;
  const lines = trimmed.split('\n');
  let signals = 0;
  if (lines.some((line) => /[{};]\s*$/.test(line.trim()))) signals += 1;
  if (lines.some((line) => /^\s*(for|while|if|else|return|int|char|float|double|void)\b/.test(line))) signals += 1;
  if (CODE_SIGNALS.some((signal) => trimmed.includes(signal))) signals += 1;
  if (lines.length >= 3 && lines.filter((line) => /[{};=()]/.test(line)).length >= 2) signals += 1;
  return signals >= 2;
}

function CodeBlock({ code, className }: { code: string; className?: string }) {
  return (
    <pre className={cn('code-block my-2 whitespace-pre-wrap break-words', className)}>
      <code>{code.replace(/^```[a-z]*\n?/i, '').replace(/```$/, '')}</code>
    </pre>
  );
}

/**
 * Renders long-form question/explanation text. Preserves original line breaks,
 * promotes code-looking paragraphs into monospace blocks, and handles LaTeX.
 */
export function RichText({ text, className }: { text: string | null | undefined; className?: string }) {
  const blocks = useMemo(() => {
    if (!text) return [];
    return text
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((block) => block.replace(/^\n+|\n+$/g, ''))
      .filter((block) => block.trim().length > 0);
  }, [text]);

  if (!text) return null;

  return (
    <div className={cn('rich-text space-y-2.5 text-[15px] leading-7 text-foreground', className)}>
      {blocks.map((block, index) => {
        if (looksLikeCode(block)) {
          return <CodeBlock key={index} code={block} />;
        }
        const lines = block.split('\n');
        const bulletLines = lines.filter((line) => /^\s*[-•*]\s+/.test(line));
        if (bulletLines.length >= 2 && bulletLines.length >= lines.length - 1) {
          return (
            <ul key={index} className="my-1 space-y-1 pl-5">
              {lines.map((line, lineIndex) => (
                <li key={lineIndex} className="list-disc leading-7">
                  <MathText text={line.replace(/^\s*[-•*]\s+/, '')} />
                </li>
              ))}
            </ul>
          );
        }
        return (
          <p key={index} className="whitespace-pre-wrap break-words">
            <MathText text={block} />
          </p>
        );
      })}
    </div>
  );
}

export { CodeBlock };

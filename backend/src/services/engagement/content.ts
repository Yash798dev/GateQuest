/** Original, unattributed lines written for GateQuest. Administrators can replace them in settings. */
export const DEFAULT_QUOTES = [
  'One question today is better than a hundred questions postponed.',
  'Small, repeated effort is what a rank is made of.',
  'What you practise today is what you will recall in the exam hall.',
  'You do not need a perfect day. You need one honest question.',
  'Momentum starts with the problem in front of you.',
  'A wrong answer you understand is worth more than a lucky right one.',
  'Start with one question. Build from there.'
];

/** General study advice only: no claim about the paper that the question bank cannot back up. */
export const DEFAULT_TIPS = [
  'After a wrong answer, write one line about why your option failed. That line is your revision note.',
  'MCQs carry negative marking; MSQ and NAT questions do not. Practise deciding when to skip.',
  'For numerical (NAT) questions, check units and rounding before you submit.',
  'Revisit your mistake book before starting a new topic.',
  'Solve previous-year questions topic by topic, then mix topics to test recall.',
  'Time yourself now and then. Accuracy first, speed second.'
];

/** Picks the entry used least recently (never-used first), so wording rotates predictably. */
export function leastRecentlyUsed<T extends string>(options: T[], history: string[]): T {
  let best = options[0];
  let bestRank = -1;
  for (const option of options) {
    const at = history.indexOf(option); // history is newest first
    const rank = at === -1 ? Number.MAX_SAFE_INTEGER : at;
    if (rank > bestRank) {
      best = option;
      bestRank = rank;
    }
  }
  return best;
}

/** `{{name}}` substitution. Unknown or empty variables disappear instead of showing braces. */
export function fillTemplate(template: string, variables: Record<string, string | number | null | undefined>): string {
  return template
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_m, key: string) => String(variables[key] ?? ''))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.!?])/g, '$1')
    .trim();
}

const LATEX_WORDS: Record<string, string> = {
  times: '×', cdot: '·', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈',
  to: '→', rightarrow: '→', leftarrow: '←', Rightarrow: '⇒', infty: '∞', sum: 'Σ', prod: 'Π', int: '∫',
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', theta: 'θ', lambda: 'λ', mu: 'μ', pi: 'π',
  sigma: 'σ', phi: 'φ', omega: 'ω', Omega: 'Ω', oplus: '⊕', land: '∧', wedge: '∧', lor: '∨', vee: '∨',
  neg: '¬', lnot: '¬', forall: '∀', exists: '∃', in: '∈', cup: '∪', cap: '∩', subset: '⊂', subseteq: '⊆',
  log: 'log', ln: 'ln', sin: 'sin', cos: 'cos', max: 'max', min: 'min', lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉'
};

/** Question text as plain text, for places that cannot typeset maths (notifications and email). */
export function plainText(input: string): string {
  return input
    .replace(/\$\$?/g, '')
    .replace(/\\[([\])]/g, '')
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname|mathcal)\{([^{}]*)\}/g, '$1')
    .replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^{}]*)\}/g, '√($1)')
    .replace(/\\(?:left|right)\b/g, '')
    .replace(/\\([A-Za-z]+)/g, (_m, word: string) => LATEX_WORDS[word] ?? word)
    .replace(/\\([{}_%&#])/g, '$1')
    .replace(/\\[,;! ]/g, ' ')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function teaser(input: string, max = 110): string {
  const flat = plainText(input).replace(/\s+/g, ' ');
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;
}

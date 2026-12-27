import { Response } from 'express';
import prisma from '../config/database';
import config from '../config/env';
import { AuthRequest } from '../middleware/auth';
import { extractKeys } from '../services/questionService';
import { DEPARTMENTS, DepartmentCode, departmentOf, inDepartment } from '../services/department';

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'what', 'which', 'how', 'why', 'are', 'is', 'was', 'were',
  'can', 'could', 'would', 'should', 'does', 'did', 'not', 'but', 'about', 'into', 'than', 'then', 'them', 'they',
  'have', 'has', 'had', 'you', 'your', 'please', 'explain', 'solve', 'answer', 'question', 'following', 'given',
  'consider', 'find', 'value', 'statement', 'statements', 'true', 'false', 'option', 'options', 'following'
]);

const MAX_SOURCES = 4;
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

const KEYWORD_EXAMPLES: Record<DepartmentCode, string> = {
  CS: '"cache", "normalization", "semaphore", "Turing machine" or "eigenvalue"',
  EC: '"MOSFET", "Nyquist", "op-amp", "flip-flop" or "eigenvalue"'
};

function isLlmConfigured(): boolean {
  const key = (config.openaiApiKey || '').trim();
  return key.startsWith('sk-') && !key.toLowerCase().includes('your-') && key.length > 20;
}

function tokenize(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9+#]+/g, ' ')
        .split(/\s+/)
        .map(t => t.trim())
        .filter(t => t.length >= 3 && !STOPWORDS.has(t))
    )
  ).slice(0, 10);
}

function truncate(text: string, max: number): string {
  const clean = text.replace(/\r/g, '').trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

const sourceInclude: any = {
  subject: { select: { subjectCode: true, subjectName: true } },
  topic: { select: { topicCode: true, topicName: true } },
  session: {
    select: {
      sessionNumber: true,
      paper: { select: { paperCode: true, paperName: true, exam: { select: { year: true } } } }
    }
  },
  explanation: true,
  optionExplanations: { orderBy: { optionLabel: 'asc' } },
  options: { orderBy: { optionLabel: 'asc' } },
  answerKeys: true,
  diagram: true
};

function shapeSource(q: any, score: number) {
  const keys = extractKeys(q.answerKeys ?? []);
  const hasConflict = keys.statuses.some(s => s.includes('conflict'));
  return {
    questionId: q.id,
    questionNumber: q.questionNumber,
    year: q.session?.paper?.exam?.year ?? null,
    paperCode: q.session?.paper?.paperCode ?? null,
    sessionNumber: q.session?.sessionNumber ?? null,
    type: q.type,
    marks: q.marks,
    section: q.section,
    questionText: q.questionText,
    options: q.options?.map((o: any) => ({ label: o.optionLabel, text: o.optionText })) ?? [],
    subjectName: q.subject?.subjectName ?? null,
    topicName: q.topic?.topicName ?? null,
    officialAnswers: keys.correctAnswers,
    alternateAnswers: keys.alternateAnswers,
    acceptedAnswers: Array.from(new Set([...keys.correctAnswers, ...keys.alternateAnswers])),
    verificationStatuses: keys.statuses,
    verificationFlagged: hasConflict || keys.statuses.some(s => s.includes('mta') || s.includes('requires_visual')),
    explanation: q.explanation?.explanationText ?? null,
    whyOthersAreWrong: (q.optionExplanations ?? []).map((oe: any) => ({
      optionLabel: oe.optionLabel,
      explanationText: oe.explanationText
    })),
    diagramDescription: q.diagram?.description ?? null,
    matchScore: score,
    provenance: 'verified_source_database' as const
  };
}

function scoreQuestion(q: any, terms: string[]): number {
  if (terms.length === 0) return 0;
  const haystack = `${q.questionText} ${q.topic?.topicName ?? ''} ${q.subject?.subjectName ?? ''} ${q.type}`.toLowerCase();
  let score = 0;
  for (const term of terms) {
    if (haystack.includes(term)) score += term.length >= 6 ? 3 : 2;
  }
  return score;
}

async function findRelevantSources(message: string, department: DepartmentCode, questionId?: string) {
  const terms = tokenize(message);
  const orClauses: any[] = [];
  for (const term of terms) {
    orClauses.push({ questionText: { contains: term, mode: 'insensitive' } });
    orClauses.push({ topic: { topicName: { contains: term, mode: 'insensitive' } } });
    orClauses.push({ subject: { subjectName: { contains: term, mode: 'insensitive' } } });
  }

  const [direct, candidates] = await Promise.all([
    questionId
      ? prisma.question.findFirst({ where: { id: questionId, ...inDepartment(department) }, include: sourceInclude })
      : Promise.resolve(null),
    orClauses.length > 0
      ? prisma.question.findMany({ where: { OR: orClauses, ...inDepartment(department) }, include: sourceInclude, take: 40 })
      : Promise.resolve([])
  ]);

  const scored = candidates
    .map(q => ({ q, score: scoreQuestion(q, terms) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);

  const chosen: Array<{ q: any; score: number }> = [];
  const seen = new Set<string>();
  for (const item of direct ? [{ q: direct, score: 999 }] : []) {
    chosen.push(item);
    seen.add(item.q.id);
  }
  for (const item of scored) {
    if (chosen.length >= MAX_SOURCES) break;
    if (seen.has(item.q.id)) continue;
    chosen.push(item);
    seen.add(item.q.id);
  }

  return { terms, sources: chosen.slice(0, MAX_SOURCES).map(item => shapeSource(item.q, item.score)) };
}

function buildRetrievalAnswer(sources: ReturnType<typeof shapeSource>[], terms: string[], department: DepartmentCode): string {
  if (sources.length === 0) {
    return [
      `I could not find matching questions in the GATE ${department} question bank for that query.`,
      '',
      `Try including a specific technical keyword (for example ${KEYWORD_EXAMPLES[department]}), or ask from a question page so I can ground the response in that exact question.`
    ].join('\n');
  }

  const primary = sources[0];
  const lines: string[] = [];
  lines.push(
    `I found ${sources.length} relevant question${sources.length === 1 ? '' : 's'} in the verified GATE question bank. Here is the source-backed content:`
  );
  lines.push('');
  const refLabel = `${primary.year ?? 'Unknown year'} · ${primary.paperCode ?? 'Paper'} · Session ${primary.sessionNumber ?? '?'} · Q${primary.questionNumber}`;
  lines.push(`Source question (${refLabel}):`);
  lines.push(truncate(primary.questionText, 700));
  lines.push('');
  if (primary.type === 'NAT') {
    lines.push(`Official answer key: ${primary.officialAnswers.join(', ') || 'unavailable'}`);
  } else if (primary.officialAnswers.length > 0) {
    lines.push(`Official answer key: ${primary.officialAnswers.join(', ')}${primary.type === 'MSQ' ? ' (all required for full marks)' : ''}`);
  } else {
    lines.push('Official answer key: unavailable in the source data.');
  }
  if (primary.alternateAnswers.length > 0) {
    lines.push(`Alternate accepted key(s): ${primary.alternateAnswers.join(', ')}`);
  }
  if (primary.verificationStatuses.length > 0) {
    lines.push(`Verification status: ${primary.verificationStatuses.join('; ')}`);
  }
  if (primary.verificationFlagged) {
    lines.push('Note: this question carries a data-quality flag in the source dataset. Check the verification status carefully.');
  }
  lines.push('');
  if (primary.explanation) {
    lines.push('Source explanation:');
    lines.push(truncate(primary.explanation, 1400));
  } else {
    lines.push('No explanation is stored in the source dataset for this question.');
  }
  if (primary.whyOthersAreWrong.length > 0) {
    lines.push('');
    lines.push('Why other options are wrong (from source):');
    for (const oe of primary.whyOthersAreWrong) {
      lines.push(`• ${oe.optionLabel}: ${truncate(oe.explanationText, 400)}`);
    }
  }
  if (primary.diagramDescription) {
    lines.push('');
    lines.push('Diagram description from source:');
    lines.push(truncate(primary.diagramDescription, 500));
  }
  lines.push('');
  lines.push(
    'AI generation is not enabled in this environment (no valid OPENAI_API_KEY configured), so this answer is limited to verified source content retrieved from the question bank. It has not been paraphrased or extended by a language model.'
  );
  if (terms.length > 0) {
    lines.push(`Retrieval keywords used: ${terms.join(', ')}.`);
  }
  return lines.join('\n');
}

async function generateWithLLM(message: string, sources: ReturnType<typeof shapeSource>[], history: Array<{ role: string; content: string }>, department: DepartmentCode) {
  const sourceContext = sources
    .map((s, i) => {
      const parts = [
        `[Source ${i + 1}] ${s.year ?? ''} ${s.paperCode ?? ''} Session ${s.sessionNumber ?? ''} Q${s.questionNumber} (${s.type}, ${s.marks} mark)`,
        `Question: ${truncate(s.questionText, 1200)}`,
        s.options.length ? `Options: ${s.options.map((o: any) => `${o.label}. ${truncate(o.text, 200)}`).join(' | ')}` : '',
        `Official answer key (from database): ${s.acceptedAnswers.join(', ') || 'unavailable'}`,
        `Alternate keys: ${s.alternateAnswers.join(', ') || 'none'}`,
        `Verification: ${s.verificationStatuses.join('; ') || 'unknown'}`,
        `Source explanation: ${truncate(s.explanation ?? 'none', 1400)}`,
        s.whyOthersAreWrong.length
          ? `Option notes: ${s.whyOthersAreWrong.map((o: any) => `${o.optionLabel}: ${truncate(o.explanationText, 240)}`).join(' | ')}`
          : '',
        s.diagramDescription ? `Diagram description (source): ${truncate(s.diagramDescription, 400)}` : ''
      ].filter(Boolean);
      return parts.join('\n');
    })
    .join('\n\n');

  const systemPrompt = [
    `You are GATE QUEST AI Tutor, a study assistant for GATE ${DEPARTMENTS[department]} preparation.`,
    'You are given verified source excerpts retrieved from the question bank. Follow these rules strictly:',
    '1. When explaining a source question, its official answer key and verification status must match the provided source exactly. Never invent or alter an official answer key.',
    '2. Clearly separate content taken from the verified source from any general conceptual explanation you add. Prefix general knowledge with "Concept note:" and make clear it is not from the official source.',
    '3. If a source question is flagged (conflict, MTA, or needing review), say so explicitly and do not resolve the conflict yourself.',
    '4. If the sources are insufficient to answer, say what is missing instead of guessing.',
    '5. Be concise, use short paragraphs or bullet points, and avoid LaTeX unless necessary. Keep formulas readable in plain text.',
    '6. Do not claim any official rank, percentile or cutoff.',
    '',
    sources.length > 0 ? `Retrieved sources:\n${sourceContext}` : 'No matching sources were retrieved from the question bank. Answer only with general study guidance and state clearly that no verified source matched.'
  ].join('\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.openaiApiKey}`
      },
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.2,
        max_tokens: 700,
        messages: [
          { role: 'system', content: systemPrompt },
          ...history.slice(-6).map(h => ({
            role: h.role === 'assistant' ? 'assistant' : 'user',
            content: String(h.content).slice(0, 2000)
          })),
          { role: 'user', content: message }
        ]
      }),
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`OpenAI request failed with status ${response.status}`);
    }
    const data: any = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (!content || typeof content !== 'string') throw new Error('Empty response from OpenAI');
    return content.trim();
  } finally {
    clearTimeout(timeout);
  }
}

export const askAITutor = async (req: AuthRequest, res: Response) => {
  try {
    const rawMessage = typeof req.body?.question === 'string' ? req.body.question : typeof req.body?.message === 'string' ? req.body.message : '';
    const message = rawMessage.trim().slice(0, 1500);
    if (!message) {
      return res.status(400).json({ error: 'Please enter a question for the tutor.' });
    }
    const questionId = typeof req.body?.questionId === 'string' && req.body.questionId.trim() ? req.body.questionId.trim() : undefined;
    const history: Array<{ role: string; content: string }> = Array.isArray(req.body?.history) ? req.body.history : [];

    const department = departmentOf(req);
    const { terms, sources } = await findRelevantSources(message, department, questionId);
    const llmConfigured = isLlmConfigured();

    if (llmConfigured) {
      try {
        const answer = await generateWithLLM(message, sources, history, department);
        return res.json({
          mode: 'llm',
          answer,
          answerSource: 'generated_ai',
          llmConfigured: true,
          sources,
          disclaimer:
            'AI-generated explanation. Source cards show verified content from the GATE question bank; general concept explanations are AI-generated and not official.'
        });
      } catch (error) {
        console.error('AI Tutor LLM call failed, falling back to retrieval:', error);
        return res.json({
          mode: 'retrieval',
          answer: buildRetrievalAnswer(sources, terms, department),
          answerSource: 'verified_source',
          llmConfigured: true,
          llmFallback: true,
          sources,
          disclaimer:
            'The language model request failed, so this response was generated directly from verified source content retrieved from the question bank.'
        });
      }
    }

    return res.json({
      mode: 'retrieval',
      answer: buildRetrievalAnswer(sources, terms, department),
      answerSource: 'verified_source',
      llmConfigured: false,
      sources,
      disclaimer:
        'AI generation is not configured. Responses contain only verified source content retrieved from the question bank, with no generated text.'
    });
  } catch (error) {
    console.error('Error in AI tutor:', error);
    return res.status(500).json({ error: 'Failed to get a tutor response' });
  }
};

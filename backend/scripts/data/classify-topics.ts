/**
 * Gives every non-General-Aptitude question in Data/*.json|txt one subject (a syllabus section) and one topic
 * (a syllabus topic of that section), both taken from the GATE CS syllabus list in TAXONOMY below.
 *
 *   npx ts-node -T scripts/data/classify-topics.ts audit            # report only (default)
 *   npx ts-node -T scripts/data/classify-topics.ts apply            # rewrite subject/topic in place
 *   npx ts-node -T scripts/data/classify-topics.ts audit --unmatched
 *
 * Only the string values of the `"subject"` and `"topic"` keys are replaced (text-level, same technique as
 * normalize-subjects.ts) so nothing else in a file moves (the files are in git, so the old free-text topics
 * stay recoverable). General Aptitude questions are never touched.
 */
import fs from 'fs';
import path from 'path';
import { loadDatasetFile } from '../import/load-dataset';
import { SYLLABUS } from './normalize-subjects';

export type Section = (typeof SYLLABUS)[number];
const [EM, DL, COA, PDS, ALG, TOC, CD, OS, DB, CN] = SYLLABUS;

/** Subject -> topics, in syllabus order. Every question ends up on exactly one of these. */
export const TAXONOMY: Record<Section, readonly string[]> = {
  [EM]: ['Discrete Mathematics', 'Linear Algebra', 'Calculus', 'Probability and Statistics'],
  [DL]: ['Boolean Algebra and Minimization', 'Combinational Circuits', 'Sequential Circuits', 'Number Representation and Arithmetic'],
  [COA]: ['Instruction Set and Addressing Modes', 'Design of ALU and Data Path', 'Design of Control Unit', 'Memory Interfacing and Hierarchy',
    'Cache Memory', 'I/O Interface (Interrupt and DMA)', 'Instruction Pipelining and Hazards'],
  [PDS]: ['Programming in C', 'Recursion', 'Arrays', 'Stacks', 'Queues', 'Linked Lists', 'Trees', 'Binary Search Trees', 'Binary Heaps', 'Graphs'],
  [ALG]: ['Searching', 'Sorting', 'Hashing', 'Asymptotic Analysis', 'Greedy Algorithms', 'Dynamic Programming', 'Divide and Conquer',
    'Graph Traversals', 'Minimum Spanning Trees', 'Shortest Paths'],
  [TOC]: ['Regular Expressions and Finite Automata', 'Context-Free Grammars and Push-Down Automata', 'Regular and Context-Free Languages',
    'Turing Machines and Undecidability'],
  [CD]: ['Lexical Analysis', 'Parsing', 'Syntax-Directed Translation', 'Runtime Environments', 'Intermediate Code Generation', 'Local Optimisation',
    'Data Flow Analysis'],
  [OS]: ['System Calls', 'Processes and Threads', 'Inter-Process Communication', 'Concurrency and Synchronization', 'Deadlock',
    'CPU and I/O Scheduling', 'Memory Management and Virtual Memory', 'File Systems'],
  [DB]: ['ER Model', 'Relational Model', 'Relational Algebra', 'Tuple Relational Calculus', 'SQL', 'Integrity Constraints', 'Normal Forms',
    'File Organization and Indexing', 'Transactions and Concurrency Control'],
  [CN]: ['Layering, Switching and Performance Metrics', 'Data Link Layer: Error Detection and Flow Control', 'Data Link Layer: MAC and Ethernet',
    'Routing (Distance Vector and Link State)', 'IPv4, Fragmentation, CIDR and NAT', 'TCP: Flow Control, Congestion Control and Sockets',
    'Application Layer: DNS and HTTP']
};

/**
 * [pattern on the (old) topic, new topic, subject the question really belongs to (default: its current one), strong].
 * A strong rule is tried against the whole old topic before any ordinary rule, so a decisive phrase in the second
 * half ("Code Optimization - Live Variable Analysis") beats a generic first half.
 */
type Rule = [RegExp, string, Section?, boolean?];

const RULES: Record<Section, Rule[]> = {
  [EM]: [
    [/eigen|determinant|matri|rank|nullity|null space|vector|linear (algebra|system|equation)|trace|lu decomposition/i, 'Linear Algebra'],
    [/probab|bayes|random variable|expect|distribution|variance|covariance|poisson|median|independen|statistic/i, 'Probability and Statistics'],
    [/calculus|limit|integra|differen|derivative|maxima|minima|monoton|continuity|extrema|l.hopital/i, 'Calculus'],
    [/.*/, 'Discrete Mathematics']
  ],
  [DL]: [
    [/number (system|representation)|two.?s complement|1.?s complement|floating|ieee|sign.?magnitude|fixed.?point|radix|base conversion|overflow/i, 'Number Representation and Arithmetic', undefined, true],
    [/sequential|flip.?flop|counter|latch|mealy|moore|state (machine|diagram|transition)|register/i, 'Sequential Circuits'],
    [/combinational|multiplex|decoder|encoder|adder|propagation|hazard|arithmetic circuit/i, 'Combinational Circuits'],
    [/boolean|karnaugh|k-map|minterm|maxterm|minimi|simplif|xor|associativity|gate/i, 'Boolean Algebra and Minimization']
  ],
  [COA]: [
    [/i\/o|dma|interrupt|polling/i, 'I/O Interface (Interrupt and DMA)'],
    [/pipelin|hazard|forwarding|branch prediction|stall/i, 'Instruction Pipelining and Hazards'],
    [/^memory management|tlb/i, 'Memory Interfacing and Hierarchy'],
    [/cache|amat|average memory access/i, 'Cache Memory'],
    [/memory|disk|secondary storage|dram|interleav|address decod|chip select/i, 'Memory Interfacing and Hierarchy'],
    [/control unit|instruction execution cycle|cpi|performance|amdahl|clock|speedup/i, 'Design of Control Unit'],
    [/instruction (set|encoding|format|size)|addressing|opcode|assembly|load-store|risc|cisc|programmer-visible|pc-relative/i, 'Instruction Set and Addressing Modes'],
    [/alu|booth|arithmetic|multiplication|data ?path/i, 'Design of ALU and Data Path']
  ],
  [PDS]: [
    [/sort/i, 'Sorting', ALG],
    [/hash/i, 'Hashing', ALG],
    [/^(?!.*memory layout).*(heap|priority queue)/i, 'Binary Heaps', undefined, true],
    [/binary search tree|\bbst|avl|balanced bst/i, 'Binary Search Trees', undefined, true],
    [/recurs/i, 'Recursion'],
    [/linked list/i, 'Linked Lists'],
    [/^(?!.*memory layout).*stack/i, 'Stacks'],
    [/queue/i, 'Queues'],
    [/\btrees?\b/i, 'Trees'],
    [/^multidimensional arrays/i, 'Arrays'],
    [/.*/, 'Programming in C']
  ],
  [ALG]: [
    [/heap/i, 'Binary Heaps', PDS],
    [/hash/i, 'Hashing'],
    [/topological/i, 'Graph Traversals', undefined, true],
    [/sort|inversion/i, 'Sorting'],
    [/minimum spanning|\bmst\b|spanning tree|cycle property/i, 'Minimum Spanning Trees'],
    [/shortest|floyd|johnson|dijkstra|bellman|all-pairs/i, 'Shortest Paths'],
    [/dfs|bfs|breadth|depth.first|traversal|topological|articulation|edge classification|bipartite|adjacency list|tree diameter/i, 'Graph Traversals'],
    [/knapsack|dynamic programming|rod cutting|matrix chain|subsequence/i, 'Dynamic Programming'],
    [/greedy|huffman/i, 'Greedy Algorithms'],
    [/search/i, 'Searching'],
    [/divide and conquer|order statistics|min and max/i, 'Divide and Conquer'],
    [/asymptotic|recurrence|master theorem|complexity|growth|akra|loop/i, 'Asymptotic Analysis']
  ],
  [TOC]: [
    [/turing|decidab|undecid|computab|rice|reduction|recursively|countab/i, 'Turing Machines and Undecidability', undefined, true],
    [/pumping|closure|chomsky|regular and context-free|regular vs|context-free languages - properties/i, 'Regular and Context-Free Languages', undefined, true],
    [/pushdown|pda|context-free|cfg|cnf|grammar|dcfl/i, 'Context-Free Grammars and Push-Down Automata'],
    [/.*/, 'Regular Expressions and Finite Automata']
  ],
  [CD]: [
    [/lexical|token|thompson/i, 'Lexical Analysis'],
    [/syntax.?directed|sdd|sdt|attribute/i, 'Syntax-Directed Translation'],
    [/runtime|activation/i, 'Runtime Environments'],
    [/intermediate|ssa|triple|backpatch|\bdag\b|three.address/i, 'Intermediate Code Generation'],
    [/data.?flow|live variable|liveness|constant propagation|control flow analysis|reaching/i, 'Data Flow Analysis', undefined, true],
    [/optimi|basic block|common sub|code generation|ershov|register/i, 'Local Optimisation'],
    [/pars|first and follow|ll\(|lr\(|slr|lalr|clr|left recursion|bottom-up|top-down|syntax analysis|operator precedence/i, 'Parsing']
  ],
  [OS]: [
    [/file/i, 'File Systems'],
    [/scheduling|sjf|srtf|round robin|disk|c-look|sstf/i, 'CPU and I/O Scheduling'],
    [/deadlock/i, 'Deadlock'],
    [/process (state|management)|thread|context switch|fork/i, 'Processes and Threads'],
    [/synchroniz|semaphore|race|producer|lamport|bakery|strict alternation|concurrency|mutex/i, 'Concurrency and Synchronization'],
    [/system call|dual-mode|trap|os basics/i, 'System Calls'],
    [/memory|paging|page|tlb|virtual|belady|fragmentation|segment|best-fit/i, 'Memory Management and Virtual Memory']
  ],
  [DB]: [
    [/^er |er model|er modeling|weak entity/i, 'ER Model'],
    [/tuple relational|\btrc\b/i, 'Tuple Relational Calculus'],
    [/relational algebra/i, 'Relational Algebra'],
    [/\bsql\b/i, 'SQL'],
    [/integrity|referential/i, 'Integrity Constraints', undefined, true],
    [/normal|normaliz|functional dependenc|armstrong|bcnf|3nf|decomposition|canonical cover|candidate key|superkey|lossless|relational database design/i, 'Normal Forms'],
    [/^relational model/i, 'Relational Model'],
    [/index|b\+ tree|b-tree|file organization|query optimization|selectivity|scan/i, 'File Organization and Indexing'],
    [/transaction|serializab|2pl|concurrency|recover|rollback|timestamp|acid|conflict|schedule|wound-wait/i, 'Transactions and Concurrency Control']
  ],
  [CN]: [
    [/^network performance|performance|pipelined|\bosi\b|switching/i, 'Layering, Switching and Performance Metrics'],
    [/protocol headers/i, 'Layering, Switching and Performance Metrics', undefined, true],
    [/\barp\b|ip vs mac/i, 'IPv4, Fragmentation, CIDR and NAT', undefined, true],
    [/csma|ethernet|802\.11|\bmac\b|\blan\b/i, 'Data Link Layer: MAC and Ethernet', undefined, true],
    [/crc|hamming|error detection|checksum|sliding window|stop-and-wait|arq|selective repeat|go-back|data link/i, 'Data Link Layer: Error Detection and Flow Control'],
    [/distance vector|link state|\brip\b|ospf|routing (protocol|algorithm)|count-to-infinity/i, 'Routing (Distance Vector and Link State)', undefined, true],
    [/dns|http|dhcp|email|smtp|application|web request|stateful|security|rsa|digital signature|birthday/i, 'Application Layer: DNS and HTTP'],
    [/tcp|transport|congestion|udp|socket|token bucket|sequence number|three-way|slow start/i, 'TCP: Flow Control, Congestion Control and Sockets'],
    [/ipv4|ip addressing|cidr|subnet|fragment|\bnat\b|network address translation|longest prefix|forwarding|network layer|ip vs mac|protocol field|header/i, 'IPv4, Fragmentation, CIDR and NAT']
  ]
};

/**
 * Per-question decisions made by reading the question where the old topic is too vague or misleading.
 * key = `${year}|${paper}|${session}|${number}`  ->  [subject, topic]
 */
export const OVERRIDES: Record<string, [Section, string]> = {
  // data-structure puzzles that the dataset filed under Algorithms
  '2016|CS-1|1|CS-1|41': [PDS, 'Stacks'], // queue Q and stack S moved back and forth
  '2016|CS-1|1|CS-1|34': [PDS, 'Arrays'], // two-index scan of an array
  '2024|CS-2|6|CS-2|42': [PDS, 'Arrays'], // sliding window over an array, fill-in-the-C-expression
  '2026|CS-1|3|CS-1|47': [EM, 'Discrete Mathematics'], // minimum vertex cover: a graph-theory property, no algorithm asked
  '2025|CS-2|2|CS-2|38': [PDS, 'Binary Heaps'], // meld of list / array min-heap / BST: the heap meld is the point
  '2018|CS|1|CS|3': [PDS, 'Queues'], // queue implemented with a singly linked list
  // mixed "match the compiler phases" questions: filed under the phase the question starts from
  '2016|CS-2|2|CS-2|19': [CD, 'Lexical Analysis'],
  '2017|CS-2|2|CS-2|5': [CD, 'Lexical Analysis'],
  '2024|CS-2|6|CS-2|21': [CD, 'Lexical Analysis'],
  '2018|CS|1|CS|8': [CD, 'Parsing'], // CFG for lexical and syntax rules, type checking before parsing, IR, program stack
  '2025|CS-1|1|CS-1|12': [CD, 'Lexical Analysis'], // symbol table: created during lexical analysis, scope tracking
  '2023|CS|1|CS|11': [CD, 'Intermediate Code Generation'], // front end / back end meet at the intermediate representation
  '2021|CS-1|5|CS-1|26': [CD, 'Syntax-Directed Translation'], // type checking through SDT actions
  '2016|CS-2|2|CS-2|46': [CD, 'Parsing'], // two CFGs for an array declaration
  '2017|CS-1|1|CS-1|5': [ALG, 'Greedy Algorithms'], // match Kruskal / Quicksort / Floyd-Warshall to paradigms
  // other
  '2026|CS-2|4|CS-2|15': [DB, 'Relational Model'], // three-schema architecture
  '2025|CS-2|2|CS-2|31': [DL, 'Combinational Circuits'], // output function of a logic circuit diagram
  '2025|CS-2|2|CS-2|16': [CN, 'TCP: Flow Control, Congestion Control and Sockets'], // ARP statement + TCP segment carrying data and ACK
  '2016|CS-1|1|CS-1|24': [CN, 'IPv4, Fragmentation, CIDR and NAT'] // address-resolution protocols (ARP, RARP, DNS, DHCP)
};

export interface Placement { subject: Section; topic: string; rule: string }

const prefixOf = (t: string) => t.split(/\s+[-–—]\s+/)[0] ?? t;

const CATCH_ALL = '.*';

/**
 * Order: strong rules on the whole topic; ordinary rules on the part before " - "; ordinary rules on the whole
 * topic; finally the subject's catch-all rule (if it has one).
 */
function match(subject: Section, oldTopic: string): { rule: Rule; via: string } | null {
  const rules = RULES[subject];
  const specific = rules.filter(r => r[0].source !== CATCH_ALL);
  for (const r of specific) if (r[3] && r[0].test(oldTopic)) return { rule: r, via: 'strong' };
  for (const r of specific) if (r[0].test(prefixOf(oldTopic))) return { rule: r, via: 'prefix' };
  for (const r of specific) if (r[0].test(oldTopic)) return { rule: r, via: 'full' };
  const fallback = rules.find(r => r[0].source === CATCH_ALL);
  return fallback ? { rule: fallback, via: 'default' } : null;
}

export const keyOf = (q: any) => `${q.year}|${q.paper}|${q.session}|${q.section}|${q.question_number}`;

export function classify(q: any): Placement | null {
  if (q.section === 'GA' || /aptitude/i.test(String(q.subject))) return null;
  const subject = q.subject as Section;
  const ov = OVERRIDES[keyOf(q)];
  if (ov) return { subject: ov[0], topic: ov[1], rule: 'override' };
  if (!TAXONOMY[subject]) throw new Error(`${keyOf(q)}: subject "${q.subject}" is not a syllabus section; run normalize-subjects first`);
  // already one of the syllabus topics (a second run, or a hand edit): keep it
  if (TAXONOMY[subject].includes(String(q.topic))) return { subject, topic: String(q.topic), rule: 'kept' };
  const m = match(subject, String(q.topic ?? ''));
  if (!m) return null;
  const [, topic, to] = m.rule;
  const target = to ?? subject;
  return { subject: target, topic, rule: m.via };
}

const jsonString = (s: string) => JSON.stringify(s);

function processFile(file: string, write: boolean, unmatched: any[], placed: Array<{ q: any; p: Placement }>) {
  const text = fs.readFileSync(file, 'utf8');
  const qs: any[] = loadDatasetFile(file) as any;
  const subjRe = /("subject"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
  const topicRe = /("topic"\s*:\s*)"((?:[^"\\]|\\.)*)"/g;
  if ((text.match(subjRe) ?? []).length !== qs.length || (text.match(topicRe) ?? []).length !== qs.length)
    throw new Error(`${file}: subject/topic key count does not match the ${qs.length} questions`);
  const plan = qs.map(q => {
    const p = classify(q);
    if (!p && q.section !== 'GA' && !/aptitude/i.test(String(q.subject))) unmatched.push(q);
    if (p) {
      if (!TAXONOMY[p.subject].includes(p.topic)) throw new Error(`${keyOf(q)}: "${p.topic}" is not a topic of ${p.subject}`);
      placed.push({ q, p });
    }
    return p;
  });
  let i = 0, j = 0, cs = 0, ct = 0;
  let out = text.replace(subjRe, (m, pre) => { const p = plan[i], q = qs[i++]; if (!p || p.subject === q.subject) return m; cs++; return pre + jsonString(p.subject); });
  out = out.replace(topicRe, (m, pre) => { const p = plan[j], q = qs[j++]; if (!p || p.topic === q.topic) return m; ct++; return pre + jsonString(p.topic); });
  console.log(`${path.basename(file)}: ${qs.length} questions, ${cs} subjects and ${ct} topics ${write ? 'rewritten' : 'would change'}`);
  if (write && out !== text) {
    fs.writeFileSync(file, out, 'utf8');
    const after: any[] = loadDatasetFile(file) as any;
    if (after.length !== qs.length) throw new Error(`${file}: question count changed`);
    after.forEach((a, k) => {
      const b = { ...qs[k] };
      if (plan[k]) { b.subject = plan[k]!.subject; b.topic = plan[k]!.topic; }
      if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${file}: unexpected change in question ${qs[k].question_number}`);
    });
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const mode = args.find(a => a === 'audit' || a === 'apply') ?? 'audit';
  const dir = path.join(__dirname, '..', '..', '..', 'Data');
  const files = fs.readdirSync(dir).filter(f => /\.(json|txt)$/.test(f)).sort().map(f => path.join(dir, f));
  const unmatched: any[] = [], placed: Array<{ q: any; p: Placement }> = [];
  for (const f of files) processFile(f, mode === 'apply', unmatched, placed);
  const seen = new Set(placed.map(x => keyOf(x.q)));
  for (const k of Object.keys(OVERRIDES)) if (!seen.has(k)) throw new Error(`override ${k} matches no non-GA question`);
  console.log(`\nunmatched: ${unmatched.length}`);
  for (const q of unmatched) console.log(`  ${keyOf(q)}  [${q.subject}] ${q.topic}`);
  if (args.includes('--table')) {
    const g = new Map<string, Map<string, number>>();
    for (const { q, p } of placed) {
      const k = `${p.subject} :: ${p.topic}`;
      if (!g.has(k)) g.set(k, new Map());
      const o = `${q.subject === p.subject ? '' : `(${q.subject}) `}${q.topic}`;
      g.get(k)!.set(o, (g.get(k)!.get(o) ?? 0) + 1);
    }
    for (const [k, v] of [...g].sort()) {
      console.log(`\n## ${k}  (${[...v.values()].reduce((a, b) => a + b, 0)})`);
      for (const [o, n] of [...v].sort()) console.log(`   ${n} ${o}`);
    }
  }
}

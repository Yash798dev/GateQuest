import {
  Binary,
  BookOpen,
  Brain,
  Cable,
  CircuitBoard,
  Code2,
  Cpu,
  Database,
  Languages,
  Network,
  Radio,
  Server,
  Sigma,
  SlidersHorizontal,
  Waves,
  Workflow,
  Zap,
  type LucideIcon
} from 'lucide-react';

const RULES: Array<[RegExp, LucideIcon]> = [
  [/aptitude/i, Languages],
  [/mathematics/i, Sigma],
  [/programming|data structure/i, Code2],
  [/algorithm/i, Workflow],
  [/computer network/i, Network],
  [/computation/i, Brain],
  [/operating/i, Server],
  [/organi[sz]ation|architecture/i, Cpu],
  [/database/i, Database],
  [/compiler/i, Binary],
  [/digital/i, CircuitBoard],
  [/analog/i, Waves],
  [/communication/i, Radio],
  [/electromagnetic/i, Zap],
  [/electronic/i, Cable],
  [/control/i, SlidersHorizontal],
  [/network|signal|system/i, Waves]
];

/** One icon per syllabus subject, matched on its name. */
export function subjectIcon(name: string): LucideIcon {
  return RULES.find(([pattern]) => pattern.test(name))?.[1] ?? BookOpen;
}

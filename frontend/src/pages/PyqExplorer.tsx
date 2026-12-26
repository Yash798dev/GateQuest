import { useSearchParams } from 'react-router-dom';
import { PyqPapers } from './pyq/PyqPapers';
import { PyqPaper } from './pyq/PyqPaper';
import { PyqQuestion } from './pyq/PyqQuestion';

/**
 * Previous-year questions:
 *   /app/pyq                      → all papers (one card per year)
 *   /app/pyq?year=2026            → one paper with filters and question list
 *   /app/pyq?questionId=<id>      → exam-style single question with palette
 */
export default function PyqExplorer() {
  const [params, setParams] = useSearchParams();
  const questionId = params.get('questionId');
  const year = params.get('year');

  if (questionId) return <PyqQuestion key={questionId} questionId={questionId} />;
  if (year) {
    return <PyqPaper key={year} year={year} params={params} setParams={(p) => setParams(p, { replace: true })} />;
  }
  return <PyqPapers />;
}

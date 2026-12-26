import { useState } from 'react';
import { CheckCircle, XCircle, Lightbulb } from 'lucide-react';

interface Question {
  id: string;
  questionNumber: number;
  questionText: string;
  type: 'MCQ' | 'MSQ' | 'NAT';
  marks: number;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  section: string;
  options?: Array<{ optionLabel: string; optionText: string }>;
  explanation?: { explanationText: string };
  subject?: { subjectName: string };
  topic?: { topicName: string };
}

interface QuestionViewerProps {
  question: Question;
  onAnswer?: (answer: string | string[]) => void;
  showAnswer?: boolean;
  userAnswer?: string | string[];
  result?: { isCorrect: boolean; marksObtained: number };
}

export default function QuestionViewer({ 
  question, 
  onAnswer, 
  showAnswer = false, 
  userAnswer,
  result 
}: QuestionViewerProps) {
  const [selectedOptions, setSelectedOptions] = useState<string[]>([]);
  const [natAnswer, setNatAnswer] = useState('');

  const handleOptionClick = (label: string) => {
    if (question.type === 'MCQ') {
      setSelectedOptions([label]);
      onAnswer?.(label);
    } else if (question.type === 'MSQ') {
      const newSelected = selectedOptions.includes(label)
        ? selectedOptions.filter(o => o !== label)
        : [...selectedOptions, label];
      setSelectedOptions(newSelected);
      onAnswer?.(newSelected);
    }
  };

  const handleNatSubmit = () => {
    onAnswer?.(natAnswer);
  };

  const getDifficultyColor = (difficulty: string) => {
    switch (difficulty) {
      case 'Easy': return 'text-success';
      case 'Medium': return 'text-warning';
      case 'Hard': return 'text-destructive';
      default: return 'text-muted-foreground';
    }
  };

  return (
    <div className="max-w-4xl mx-auto p-6 bg-card rounded-lg shadow-lg">
      {/* Header */}
      <div className="flex items-center justify-between mb-4 pb-4 border-b">
        <div className="flex items-center gap-4">
          <span className="text-sm text-muted-foreground">
            Q{question.questionNumber}
          </span>
          <span className="px-2 py-1 text-xs rounded-full bg-primary/10 text-primary">
            {question.type}
          </span>
          <span className="px-2 py-1 text-xs rounded-full bg-secondary">
            {question.marks} {question.marks === 1 ? 'mark' : 'marks'}
          </span>
          <span className={`text-sm font-medium ${getDifficultyColor(question.difficulty)}`}>
            {question.difficulty}
          </span>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          {question.subject?.subjectName && (
            <span>{question.subject.subjectName}</span>
          )}
          {question.topic?.topicName && (
            <span>• {question.topic.topicName}</span>
          )}
        </div>
      </div>

      {/* Question Text */}
      <div className="mb-6">
        <p className="text-lg leading-relaxed">{question.questionText}</p>
      </div>

      {/* Options for MCQ/MSQ */}
      {question.type !== 'NAT' && question.options && (
        <div className="space-y-3 mb-6">
          {question.options.map((option) => {
            const isSelected = selectedOptions.includes(option.optionLabel);
            const isUserAnswer = Array.isArray(userAnswer) 
              ? userAnswer.includes(option.optionLabel)
              : userAnswer === option.optionLabel;
            
            let optionClass = 'border-border hover:border-primary';
            if (showAnswer && isUserAnswer) {
              optionClass = result?.isCorrect 
                ? 'border-success bg-success/10' 
                : 'border-destructive bg-destructive/10';
            } else if (isSelected) {
              optionClass = 'border-primary bg-primary/5';
            }

            return (
              <button
                key={option.optionLabel}
                onClick={() => !showAnswer && handleOptionClick(option.optionLabel)}
                disabled={showAnswer}
                className={`w-full p-4 text-left rounded-lg border transition-all ${optionClass} ${
                  showAnswer ? 'cursor-not-allowed' : 'cursor-pointer'
                }`}
              >
                <div className="flex items-start gap-3">
                  <span className="flex-shrink-0 w-8 h-8 flex items-center justify-center rounded-full bg-secondary font-semibold">
                    {option.optionLabel}
                  </span>
                  <span className="flex-1">{option.optionText}</span>
                  {showAnswer && isUserAnswer && (
                    result?.isCorrect ? (
                      <CheckCircle className="w-5 h-5 text-success" />
                    ) : (
                      <XCircle className="w-5 h-5 text-destructive" />
                    )
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* NAT Input */}
      {question.type === 'NAT' && (
        <div className="mb-6">
          <div className="flex gap-4">
            <input
              type="text"
              value={natAnswer}
              onChange={(e) => setNatAnswer(e.target.value)}
              disabled={showAnswer}
              placeholder="Enter your answer"
              className="flex-1 p-3 border rounded-lg bg-background"
            />
            {!showAnswer && (
              <button
                onClick={handleNatSubmit}
                disabled={!natAnswer}
                className="px-6 py-3 bg-primary text-primary-foreground rounded-lg disabled:opacity-50"
              >
                Submit
              </button>
            )}
          </div>
        </div>
      )}

      {/* Result */}
      {showAnswer && result && (
        <div className={`p-4 rounded-lg mb-6 ${
          result.isCorrect 
            ? 'bg-success/10 border border-success/30' 
            : 'bg-destructive/10 border border-destructive/30'
        }`}>
          <div className="flex items-center gap-2 font-semibold">
            {result.isCorrect ? (
              <>
                <CheckCircle className="w-5 h-5 text-success" />
                <span className="text-success">Correct!</span>
              </>
            ) : (
              <>
                <XCircle className="w-5 h-5 text-destructive" />
                <span className="text-destructive">Incorrect</span>
              </>
            )}
            <span className="ml-auto text-muted-foreground">
              {result.marksObtained > 0 ? '+' : ''}{result.marksObtained} marks
            </span>
          </div>
        </div>
      )}

      {/* Explanation */}
      {showAnswer && question.explanation && (
        <div className="mt-6 p-4 bg-secondary/50 rounded-lg">
          <div className="flex items-center gap-2 font-semibold mb-3">
            <Lightbulb className="w-5 h-5" />
            <span>Explanation</span>
          </div>
          <p className="text-sm leading-relaxed">{question.explanation.explanationText}</p>
        </div>
      )}
    </div>
  );
}

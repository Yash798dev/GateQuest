import { z } from 'zod';
import { NormalizedQuestion } from './schema-adapters';

const questionSchema = z.object({
  year: z.number().int().min(2021).max(2030),
  department: z.string().length(2),
  paperCode: z.string(),
  session: z.number().int().positive(),
  questionNumber: z.number().int().positive(),
  section: z.enum(['GA', 'CS', 'CS-1', 'CS-2']),
  type: z.enum(['MCQ', 'MSQ', 'NAT']),
  marks: z.union([z.literal(1), z.literal(2)]),
  questionText: z.string().min(1),
  options: z.record(z.enum(['A', 'B', 'C', 'D']), z.string()).nullable(),
  correctAnswers: z.array(z.string()),
  alternateAnswers: z.array(z.string()).nullable(),
  subject: z.string(),
  topic: z.string(),
  explanation: z.string(),
  whyOthersAreWrong: z.record(z.string()),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']),
  diagram: z.object({
    description: z.string().nullable(),
    sourcePage: z.number().nullable(),
    originalPdfPage: z.number().nullable()
  }).nullable(),
  sourcePage: z.number().int().positive().nullable(),
  verification: z.string(),
  schemaVersion: z.string()
});

export interface ValidationResult {
  valid: boolean;
  error?: string;
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

export function validateNormalized(question: NormalizedQuestion): ValidationResult {
  try {
    questionSchema.parse(question);
    return { valid: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { valid: false, error: error.errors[0].message };
    }
    return { valid: false, error: 'Unknown validation error' };
  }
}

export function validateQuestionType(question: NormalizedQuestion): ValidationResult {
  if (question.type === 'NAT') {
    // NAT questions may have null options
    return { valid: true };
  }
  
  // MCQ and MSQ must have options
  if (!question.options || typeof question.options !== 'object') {
    return { valid: false, error: 'MCQ/MSQ must have options object' };
  }
  
  const requiredOptions = ['A', 'B', 'C', 'D'];
  for (const opt of requiredOptions) {
    if (!(opt in question.options)) {
      return { valid: false, error: `Missing option: ${opt}` };
    }
  }
  
  return { valid: true };
}

export function validateAnswers(question: NormalizedQuestion): ValidationResult {
  if (!Array.isArray(question.correctAnswers)) {
    return { valid: false, error: 'correctAnswers must be an array' };
  }
  
  if (question.correctAnswers.length === 0) {
    return { valid: false, error: 'correctAnswers cannot be empty' };
  }
  
  // For MCQ, should have exactly one answer
  if (question.type === 'MCQ' && question.correctAnswers.length > 1) {
    return { valid: false, error: 'MCQ should have exactly one correct answer' };
  }
  
  // Validate answer labels
  for (const answer of question.correctAnswers) {
    if (question.type !== 'NAT' && !['A', 'B', 'C', 'D', 'MTA'].includes(answer)) {
      return { valid: false, error: `Invalid answer label: ${answer}` };
    }
  }
  
  return { valid: true };
}

export function validateFile(json: any): FileValidationResult {
  // Check if array
  if (!Array.isArray(json)) {
    return { valid: false, error: 'File must contain an array of questions' };
  }
  
  // Check if empty
  if (json.length === 0) {
    return { valid: false, error: 'File contains no questions' };
  }
  
  // Check all questions have required fields
  const required = ['year', 'department', 'paper', 'session', 'question_number',
                    'type', 'marks', 'question', 'options'];
  for (const question of json) {
    for (const field of required) {
      if (!(field in question)) {
        return { valid: false, error: `Question missing required field: ${field}` };
      }
    }
  }
  
  return { valid: true };
}

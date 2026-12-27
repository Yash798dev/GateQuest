/** The departments with a question bank. Keep in step with backend/src/services/department.ts. */
export const DEPARTMENTS = [
  { code: 'CS', name: 'Computer Science' },
  { code: 'EC', name: 'Electronics and Communication' }
] as const;

/** Short label for the signed-in user's department; older accounts without one are CS. */
export const departmentLabel = (code: string | null | undefined): 'CS' | 'ECE' => (code === 'EC' ? 'ECE' : 'CS');

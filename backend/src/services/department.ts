/**
 * Each account belongs to exactly one department and only ever sees that department's papers.
 * The department is read from the database with the session on every request (see middleware/auth.ts),
 * never from a query parameter, so one department's questions cannot be requested by the other.
 */
export const DEPARTMENTS = {
  CS: 'Computer Science',
  EC: 'Electronics and Communication'
} as const;

export type DepartmentCode = keyof typeof DEPARTMENTS;

export const isDepartmentCode = (value: unknown): value is DepartmentCode =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(DEPARTMENTS, value);

/** Accounts created before ECE existed (null or anything else) are Computer Science. */
export const toDepartment = (value: unknown): DepartmentCode => (isDepartmentCode(value) ? value : 'CS');

/** The signed-in user's department; anonymous visitors see Computer Science. */
export const departmentOf = (req: { user?: { department?: DepartmentCode } }): DepartmentCode => req.user?.department ?? 'CS';

/** Prisma `where` fragment limiting questions to one department. */
export const inDepartment = (department: DepartmentCode) => ({
  session: { paper: { exam: { departmentCode: department } } }
});

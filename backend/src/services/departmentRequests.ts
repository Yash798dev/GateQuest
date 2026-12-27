import { Prisma } from '@prisma/client';
import prisma from '../config/database';
import { now } from './clock';
import { DEPARTMENTS, DepartmentCode, toDepartment } from './department';
import { DomainError } from './security/deviceAuth';
import { notifyUser, writeAudit } from './security/events';

/** The newest request of an account, as the student sees it. */
export async function latestDepartmentRequest(userId: string) {
  const row = await prisma.departmentChangeRequest.findFirst({ where: { userId }, orderBy: { requestedAt: 'desc' } });
  if (!row) return null;
  const { id, status, fromDepartment, toDepartment: to, requestedAt, reviewedAt, decisionNote } = row;
  return { id, status, fromDepartment, toDepartment: to, requestedAt, reviewedAt, decisionNote };
}

/**
 * Asks an administrator to move an account to another department. Nothing about the account changes
 * until the request is approved. Asking again while one is open keeps the open one.
 */
export async function requestDepartmentChange(userId: string, target: DepartmentCode): Promise<void> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, targetDepartment: true } });
  const current = toDepartment(user.targetDepartment);
  if (current === target) return;
  if (await prisma.departmentChangeRequest.findFirst({ where: { userId, status: 'PENDING' }, select: { id: true } })) return;

  try {
    await prisma.departmentChangeRequest.create({
      data: { userId, fromDepartment: current, toDepartment: target, requestedAt: now() }
    });
  } catch (error) {
    // Two saves at once: the unique index keeps a single open request.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return;
    throw error;
  }
  await prisma.notification
    .create({
      data: {
        audience: 'ADMIN',
        type: 'DEPARTMENT_CHANGE_REQUESTED',
        title: 'Department change requested',
        body: `${user.email} asks to move from ${DEPARTMENTS[current]} to ${DEPARTMENTS[target]}.`
      }
    })
    .catch(error => console.error('Failed to notify admins:', (error as Error).message));
}

export async function decideDepartmentRequest(adminId: string, requestId: string, approve: boolean, note: string | null): Promise<void> {
  const request = await prisma.$transaction(async tx => {
    const row = await tx.departmentChangeRequest.findUnique({ where: { id: requestId } });
    if (!row) throw new DomainError('REQUEST_NOT_FOUND', 404, 'Request not found');
    // Only the first decision on a pending request counts.
    const claimed = await tx.departmentChangeRequest.updateMany({
      where: { id: requestId, status: 'PENDING' },
      data: { status: approve ? 'APPROVED' : 'REJECTED', reviewedById: adminId, reviewedAt: now(), decisionNote: note }
    });
    if (claimed.count !== 1) throw new DomainError('REQUEST_ALREADY_DECIDED', 409, 'This request has already been decided.');
    if (approve) await tx.user.update({ where: { id: row.userId }, data: { targetDepartment: row.toDepartment } });
    await writeAudit(
      {
        actorUserId: adminId,
        targetUserId: row.userId,
        action: approve ? 'DEPARTMENT_CHANGE_APPROVED' : 'DEPARTMENT_CHANGE_REJECTED',
        resourceType: 'department_change_request',
        resourceId: row.id,
        metadata: { from: row.fromDepartment, to: row.toDepartment, note }
      },
      tx
    );
    return row;
  });

  const target = DEPARTMENTS[toDepartment(request.toDepartment)];
  await notifyUser(
    request.userId,
    approve ? 'DEPARTMENT_CHANGE_APPROVED' : 'DEPARTMENT_CHANGE_REJECTED',
    approve ? 'Department change approved' : 'Department change declined',
    approve ? `You now have access to ${target}.` : `Your request to move to ${target} was declined.${note ? ` ${note}` : ''}`
  );
}

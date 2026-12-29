import { z } from 'zod';
import prisma from '../../config/database';
import { DEFAULT_QUOTES, DEFAULT_TIPS } from './content';

const KEY = 'engagement';
const hour = z.number().int().min(0).max(23);
const text = (max: number) => z.string().trim().min(1).max(max);

export const engagementSettingsSchema = z.object({
  /** Master switch for every automated send. Off until an administrator turns it on. */
  automationEnabled: z.boolean(),
  pushEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  inAppEnabled: z.boolean(),
  permissionPromptEnabled: z.boolean(),
  notificationCentreEnabled: z.boolean(),
  inactiveDashboardEnabled: z.boolean(),
  inactiveHeadline: text(120),
  exitPopup: z.object({
    enabled: z.boolean(),
    title: text(120),
    body: text(300),
    cta: text(40),
    cooldownHours: z.number().int().min(1).max(720),
    maxShows: z.number().int().min(1).max(20),
    idleSeconds: z.number().int().min(20).max(600)
  }),
  challengeEnabled: z.boolean(),
  challengeShowExplanation: z.boolean(),
  challengeXp: z.number().int().min(0).max(100),
  quietStartHour: hour,
  quietEndHour: hour,
  dailyPushCap: z.number().int().min(1).max(10),
  dailyEmailCap: z.number().int().min(1).max(5),
  /** Provider quota guard: total emails the platform sends per India-time day. */
  dailyEmailLimit: z.number().int().min(1).max(100000),
  emailFooterAddress: z.string().trim().max(200),
  quotes: z.array(text(200)).min(1).max(50),
  tips: z.array(text(300)).min(1).max(50)
});

export type EngagementSettings = z.infer<typeof engagementSettingsSchema>;

export const DEFAULT_SETTINGS: EngagementSettings = {
  automationEnabled: false,
  pushEnabled: true,
  emailEnabled: true,
  inAppEnabled: true,
  permissionPromptEnabled: true,
  notificationCentreEnabled: true,
  inactiveDashboardEnabled: true,
  inactiveHeadline: 'Your GATE Journey Starts With One Question!',
  exitPopup: {
    enabled: true,
    title: "Wait! Your GATE preparation hasn't started yet!",
    body: 'You joined GateQuest, but your first question is still waiting.',
    cta: 'Attempt My First Question',
    cooldownHours: 24,
    maxShows: 3,
    idleSeconds: 90
  },
  challengeEnabled: true,
  challengeShowExplanation: true,
  challengeXp: 10,
  quietStartHour: 22,
  quietEndHour: 8,
  dailyPushCap: 2,
  dailyEmailCap: 1,
  dailyEmailLimit: 90,
  emailFooterAddress: '',
  quotes: DEFAULT_QUOTES,
  tips: DEFAULT_TIPS
};

/** Read straight from the database: several processes (web, CLI tick) must agree immediately. */
export async function getEngagementSettings(): Promise<EngagementSettings> {
  const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
  const stored = (row?.value ?? {}) as Partial<EngagementSettings>;
  const merged = { ...DEFAULT_SETTINGS, ...stored, exitPopup: { ...DEFAULT_SETTINGS.exitPopup, ...(stored.exitPopup ?? {}) } };
  const parsed = engagementSettingsSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function saveEngagementSettings(patch: unknown, adminId: string): Promise<EngagementSettings> {
  const current = await getEngagementSettings();
  const input = (patch ?? {}) as Partial<EngagementSettings>;
  const next = engagementSettingsSchema.parse({ ...current, ...input, exitPopup: { ...current.exitPopup, ...(input.exitPopup ?? {}) } });
  await prisma.systemSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: next, updatedById: adminId },
    update: { value: next, updatedById: adminId }
  });
  return next;
}

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import config from './config/env';
import { now } from './services/clock';
import { authenticate, optionalAuth, requireAdmin } from './middleware/auth';
import adminEngagement from './api/admin-engagement';
import { emailWebhookHandler, tickHandler } from './api/jobs';
import {
  dismissNotification,
  getChallenge,
  getChallengeHistory,
  getEngagementState,
  getPreferences,
  readOneNotification,
  recordClick,
  recordPermission,
  recordPopup,
  submitChallenge,
  subscribePush,
  unsubscribeEmail,
  unsubscribePush,
  updatePreferences
} from './api/engagement';
import { requireFeature } from './middleware/access';
import { FEATURE_KEYS } from './services/access/featureRegistry';
import {
  aiConcurrencyLimiter,
  aiHourlyLimiter,
  authIpLimiter,
  challengeLimiter,
  feedbackLimiter,
  loginAccountLimiter,
  orderLimiter,
  paymentVerifyLimiter,
  registerLimiter,
  replacementLimiter,
  videoFeedbackLimiter
} from './middleware/rateLimits';
import { createOrder, getBillingStatus, listPayments, reconcileOrder, verifyPayment, webhookRouter } from './api/billing';
import {
  getMyDevices,
  getMyNotifications,
  heartbeat,
  markMyNotificationsRead,
  replacementDevices,
  submitReplacement
} from './api/devices';
import {
  approveReplacementRequest,
  getSecurityEvent,
  getSecuritySummary,
  getUserDevicesAdmin,
  listAdminNotifications,
  listAuditLogs,
  listReplacementRequests,
  listSecurityEvents,
  markAdminNotificationsRead,
  rejectReplacementRequest,
  reviewSecurityEvent
} from './api/admin-security';
import { approveDepartmentRequest, listDepartmentRequests, rejectDepartmentRequest } from './api/admin-departments';
import {
  getBillingOverview,
  getPlanAdmin,
  getSettingsAdmin,
  listAllPayments,
  listFeaturesAdmin,
  listSubscriptions,
  reconcileAllPayments,
  reconcilePayment,
  updateFeature,
  updatePlan,
  updateSettings
} from './api/admin-billing';
import {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  logout,
  deviceChallenge
} from './api/auth';
import {
  getQuestions,
  getQuestionById,
  getRandomQuestion,
  submitAnswer,
  getFilters,
  getPaperProgress,
  getSubjectProgress
} from './api/questions';
import { startPracticeSession, submitPracticeAnswer } from './api/practice';
import { getCatalog } from './api/catalog';
import { getQuestionExplanation } from './api/explanations';
import { getQuestionVideos, submitVideoFeedback } from './api/videos';
import adminVideos from './api/admin-videos';
import { getBookmarks, addBookmark, updateBookmark, removeBookmark } from './api/bookmarks';
import { getMistakes, reviseMistake, addMistake, removeMistake } from './api/mistakes';
import { getNotes, createNote, updateNote, deleteNote } from './api/notes';
import { listFeedback, submitFeedback, updateFeedback } from './api/feedback';
import {
  getPlanner,
  savePlanSettings,
  createTask,
  updateTask,
  deleteTask,
  getSuggestions
} from './api/planner';
import {
  listMockTests,
  createMockTest,
  getMockTest,
  saveMockAnswer,
  submitMockTest,
  getMockResult
} from './api/mock-tests';
import { getMyAnalytics } from './api/analytics';
import { getHomeOverview } from './api/home';
import { getAchievements, getQuests, claimQuests, getXpHistory } from './api/gamification';
import { getLeaderboard } from './api/leaderboard';
import { getProgress } from './api/progress';
import { askAITutor } from './api/ai-tutor';
import {
  getAdminDashboard,
  getAllUsers,
  getUserDetails,
  updateUser,
  getSystemHealth,
  getImportStatus,
  getQualityQuestions,
  validateDataset
} from './api/admin';

const app = express();

app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: config.corsOrigin.split(',').map(o => o.trim()),
    credentials: true,
    exposedHeaders: ['X-Server-Time']
  })
);
// Lets the browser sign requests with the SERVER's clock, so a wrong device date cannot lock anyone out.
app.use((_req, res, next) => {
  res.setHeader('X-Server-Time', String(now().getTime()));
  next();
});
// Razorpay webhook needs the RAW body for signature verification: mount it before the JSON parser.
app.use('/api/billing/webhook', webhookRouter);
// Email provider events are signed over the raw bytes too.
app.post('/api/webhooks/email', express.raw({ type: '*/*', limit: '1mb' }), emailWebhookHandler);
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Generous global API limiter: a normal page load issues several parallel requests.
const limiter = rateLimit({
  windowMs: config.rateLimitWindowMs,
  max: config.rateLimitMaxRequests,
  standardHeaders: true,
  legacyHeaders: false,
  skip: req => req.method === 'OPTIONS',
  message: { error: 'Too many requests from this IP. Please slow down and try again shortly.' }
});
app.use('/api/', limiter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ---------------- Auth ----------------
app.get('/api/auth/device/challenge', challengeLimiter, deviceChallenge);
app.post('/api/auth/register', authIpLimiter, registerLimiter, register);
app.post('/api/auth/login', authIpLimiter, loginAccountLimiter, login);
app.post('/api/auth/device-replacement/devices', replacementLimiter, replacementDevices);
app.post('/api/auth/device-replacement', replacementLimiter, submitReplacement);
app.post('/api/auth/forgot-password', authIpLimiter, forgotPassword);
app.post('/api/auth/reset-password', authIpLimiter, resetPassword);
app.post('/api/auth/logout', logout);
app.get('/api/auth/me', authenticate, getMe);
app.put('/api/auth/profile', authenticate, updateProfile);
app.post('/api/auth/change-password', authenticate, changePassword);

// ---------------- Catalog & Questions ----------------
app.get('/api/catalog', optionalAuth, getCatalog);
app.get('/api/questions/filters', optionalAuth, getFilters);
app.get('/api/questions/paper-progress', authenticate, getPaperProgress);
app.get('/api/questions/subject-progress', authenticate, getSubjectProgress);
app.get('/api/questions/random', optionalAuth, getRandomQuestion);
app.get('/api/questions', optionalAuth, getQuestions);
app.get('/api/questions/:id/explanation', authenticate, requireFeature(FEATURE_KEYS.EXPLANATION_VIEW), getQuestionExplanation);
// Video lessons are free for every signed-in student: YouTube does not allow charging for embedded playback.
app.get('/api/questions/:id/videos', authenticate, getQuestionVideos);
app.post('/api/videos/:id/feedback', authenticate, videoFeedbackLimiter, submitVideoFeedback);
app.get('/api/questions/:id', optionalAuth, getQuestionById);
app.post('/api/questions/:id/answer', optionalAuth, submitAnswer);

// ---------------- Practice ----------------
app.post('/api/practice/start', authenticate, startPracticeSession);
app.post('/api/practice/answer', authenticate, submitPracticeAnswer);

// ---------------- Bookmarks / Mistakes / Notes ----------------
app.get('/api/bookmarks', authenticate, getBookmarks);
app.post('/api/bookmarks', authenticate, addBookmark);
app.put('/api/bookmarks/:questionId', authenticate, updateBookmark);
app.delete('/api/bookmarks/:questionId', authenticate, removeBookmark);

app.get('/api/mistakes', authenticate, getMistakes);
app.patch('/api/mistakes/:questionId', authenticate, reviseMistake);
app.post('/api/mistakes', authenticate, addMistake);
app.delete('/api/mistakes/:questionId', authenticate, removeMistake);

app.get('/api/notes', authenticate, getNotes);
app.post('/api/notes', authenticate, createNote);
app.put('/api/notes/:id', authenticate, updateNote);
app.delete('/api/notes/:id', authenticate, deleteNote);

app.post('/api/feedback', authenticate, feedbackLimiter, submitFeedback);

// ---------------- Study Planner ----------------
app.get('/api/planner', authenticate, getPlanner);
app.put('/api/planner/plan', authenticate, savePlanSettings);
app.get('/api/planner/suggestions', authenticate, getSuggestions);
app.post('/api/planner/tasks', authenticate, createTask);
app.patch('/api/planner/tasks/:id', authenticate, updateTask);
app.delete('/api/planner/tasks/:id', authenticate, deleteTask);

// ---------------- Mock Tests ----------------
app.get('/api/mock-tests', authenticate, listMockTests);
app.post('/api/mock-tests', authenticate, requireFeature(FEATURE_KEYS.MOCK_TEST_START), createMockTest);
app.get('/api/mock-tests/:id/result', authenticate, getMockResult);
app.put('/api/mock-tests/:id/answer', authenticate, saveMockAnswer);
app.post('/api/mock-tests/:id/submit', authenticate, submitMockTest);
app.get('/api/mock-tests/:id', authenticate, getMockTest);

// ---------------- Dashboard / Analytics / Gamification ----------------
app.get('/api/home', authenticate, getHomeOverview);
app.get('/api/analytics/me', authenticate, requireFeature(FEATURE_KEYS.ADVANCED_ANALYTICS_VIEW), getMyAnalytics);
app.get('/api/gamification/achievements', authenticate, getAchievements);
app.get('/api/gamification/quests', authenticate, getQuests);
app.post('/api/gamification/quests/claim', authenticate, claimQuests);
app.get('/api/gamification/xp-history', authenticate, getXpHistory);
app.get('/api/leaderboard', optionalAuth, getLeaderboard);
app.get('/api/progress/:userId', authenticate, getProgress);

// ---------------- AI Tutor ----------------
// Authorization, rate limits and concurrency limits run BEFORE any retrieval or external AI call.
app.post(
  '/api/ai-tutor/ask',
  authenticate,
  requireFeature(FEATURE_KEYS.AI_TUTOR_USE),
  aiHourlyLimiter,
  aiConcurrencyLimiter,
  askAITutor
);

// ---------------- Subscription, devices, notifications ----------------
app.get('/api/billing/status', authenticate, getBillingStatus);
app.post('/api/billing/orders', authenticate, orderLimiter, createOrder);
app.post('/api/billing/verify', authenticate, paymentVerifyLimiter, verifyPayment);
app.post('/api/billing/orders/:orderId/reconcile', authenticate, paymentVerifyLimiter, reconcileOrder);
app.get('/api/billing/payments', authenticate, listPayments);
app.get('/api/devices', authenticate, getMyDevices);
app.post('/api/session/heartbeat', authenticate, heartbeat);
app.get('/api/notifications', authenticate, getMyNotifications);
app.post('/api/notifications/read', authenticate, markMyNotificationsRead);

// ---------------- Engagement ----------------
app.get('/api/engagement/state', authenticate, getEngagementState);
app.post('/api/engagement/permission', authenticate, recordPermission);
app.post('/api/engagement/popup', authenticate, recordPopup);
app.post('/api/engagement/click', recordClick);
app.post('/api/push/subscribe', authenticate, subscribePush);
app.post('/api/push/unsubscribe', authenticate, unsubscribePush);
app.get('/api/preferences', authenticate, getPreferences);
app.put('/api/preferences', authenticate, updatePreferences);
app.post('/api/email/unsubscribe', unsubscribeEmail);
app.post('/api/notifications/:id/read', authenticate, readOneNotification);
app.delete('/api/notifications/:id', authenticate, dismissNotification);
app.get('/api/challenge/history', authenticate, getChallengeHistory);
app.get('/api/challenge/today', authenticate, getChallenge);
app.get('/api/challenge/:id', authenticate, getChallenge);
app.post('/api/challenge/:id/submit', authenticate, submitChallenge);
app.post('/api/jobs/tick', tickHandler);

// ---------------- Admin ----------------
const admin = express.Router();
admin.use(authenticate, requireAdmin);
admin.get('/dashboard', getAdminDashboard);
admin.get('/users', getAllUsers);
admin.get('/users/:userId', getUserDetails);
admin.patch('/users/:userId', updateUser);
admin.get('/health', getSystemHealth);
admin.get('/import-status', getImportStatus);
admin.get('/quality-questions', getQualityQuestions);
admin.post('/validate-dataset', validateDataset);
// Security, devices, replacements, audit
admin.get('/security/summary', getSecuritySummary);
admin.get('/security/events', listSecurityEvents);
admin.get('/security/events/:id', getSecurityEvent);
admin.patch('/security/events/:id', reviewSecurityEvent);
admin.get('/notifications', listAdminNotifications);
admin.post('/notifications/read', markAdminNotificationsRead);
admin.get('/replacements', listReplacementRequests);
admin.post('/replacements/:id/approve', approveReplacementRequest);
admin.post('/replacements/:id/reject', rejectReplacementRequest);
admin.get('/users/:userId/devices', getUserDevicesAdmin);
admin.get('/department-requests', listDepartmentRequests);
admin.post('/department-requests/:id/approve', approveDepartmentRequest);
admin.post('/department-requests/:id/reject', rejectDepartmentRequest);
admin.get('/audit', listAuditLogs);
admin.get('/feedback', listFeedback);
admin.patch('/feedback/:id', updateFeedback);
// Subscriptions, payments, plan, trial and feature configuration
admin.get('/billing/overview', getBillingOverview);
admin.get('/billing/subscriptions', listSubscriptions);
admin.get('/billing/payments', listAllPayments);
admin.post('/billing/payments/:id/reconcile', reconcilePayment);
admin.post('/billing/reconcile', reconcileAllPayments);
admin.get('/billing/plan', getPlanAdmin);
admin.put('/billing/plan', updatePlan);
admin.get('/billing/settings', getSettingsAdmin);
admin.put('/billing/settings', updateSettings);
admin.get('/billing/features', listFeaturesAdmin);
admin.put('/billing/features/:key', updateFeature);
admin.use('/videos', adminVideos);
admin.use('/engagement', adminEngagement);
app.use('/api/admin', admin);

// ---------------- Fallbacks ----------------
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API route not found' });
});

app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  console.error(err?.stack || err);
  return res.status(500).json({ error: 'Something went wrong!' });
});


export default app;

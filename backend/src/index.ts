import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import config from './config/env';
import prisma from './config/database';
import { authenticate, optionalAuth, requireAdmin } from './middleware/auth';
import {
  register,
  login,
  getMe,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  logout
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
import { getBookmarks, addBookmark, updateBookmark, removeBookmark } from './api/bookmarks';
import { getMistakes, reviseMistake, addMistake, removeMistake } from './api/mistakes';
import { getNotes, createNote, updateNote, deleteNote } from './api/notes';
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
    credentials: true
  })
);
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
app.post('/api/auth/register', register);
app.post('/api/auth/login', login);
app.post('/api/auth/forgot-password', forgotPassword);
app.post('/api/auth/reset-password', resetPassword);
app.post('/api/auth/logout', logout);
app.get('/api/auth/me', authenticate, getMe);
app.put('/api/auth/profile', authenticate, updateProfile);
app.post('/api/auth/change-password', authenticate, changePassword);

// ---------------- Catalog & Questions ----------------
app.get('/api/catalog', getCatalog);
app.get('/api/questions/filters', getFilters);
app.get('/api/questions/paper-progress', authenticate, getPaperProgress);
app.get('/api/questions/subject-progress', authenticate, getSubjectProgress);
app.get('/api/questions/random', optionalAuth, getRandomQuestion);
app.get('/api/questions', optionalAuth, getQuestions);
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

// ---------------- Study Planner ----------------
app.get('/api/planner', authenticate, getPlanner);
app.put('/api/planner/plan', authenticate, savePlanSettings);
app.get('/api/planner/suggestions', authenticate, getSuggestions);
app.post('/api/planner/tasks', authenticate, createTask);
app.patch('/api/planner/tasks/:id', authenticate, updateTask);
app.delete('/api/planner/tasks/:id', authenticate, deleteTask);

// ---------------- Mock Tests ----------------
app.get('/api/mock-tests', authenticate, listMockTests);
app.post('/api/mock-tests', authenticate, createMockTest);
app.get('/api/mock-tests/:id/result', authenticate, getMockResult);
app.put('/api/mock-tests/:id/answer', authenticate, saveMockAnswer);
app.post('/api/mock-tests/:id/submit', authenticate, submitMockTest);
app.get('/api/mock-tests/:id', authenticate, getMockTest);

// ---------------- Dashboard / Analytics / Gamification ----------------
app.get('/api/home', authenticate, getHomeOverview);
app.get('/api/analytics/me', authenticate, getMyAnalytics);
app.get('/api/gamification/achievements', authenticate, getAchievements);
app.get('/api/gamification/quests', authenticate, getQuests);
app.post('/api/gamification/quests/claim', authenticate, claimQuests);
app.get('/api/gamification/xp-history', authenticate, getXpHistory);
app.get('/api/leaderboard', optionalAuth, getLeaderboard);
app.get('/api/progress/:userId', authenticate, getProgress);

// ---------------- AI Tutor ----------------
app.post('/api/ai-tutor/ask', optionalAuth, askAITutor);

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

const PORT = config.port;
const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  console.log(`Environment: ${config.nodeEnv}`);
});

async function shutdown(signal: string) {
  console.log(`${signal} signal received: closing HTTP server`);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export default app;

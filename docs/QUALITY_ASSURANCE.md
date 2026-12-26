# GATE QUEST - Quality Assurance Guide

## Overview

This document outlines the quality assurance (QA) strategy for the GATE QUEST platform. QA covers data integrity, application functionality, gamification logic, user experience, and security.

## QA Principles

1. **Data Immutability:** Original question data must never be modified
2. **Academic Accuracy:** All answers and explanations must be correct
3. **User Trust:** Platform must be reliable and consistent
4. **Performance:** Fast response times even under load
5. **Security:** Protect user data and prevent cheating
6. **Accessibility:** Platform must be usable by all students

## Data Quality Assurance

### Data Validation Rules

#### Schema Validation
- All JSON files must pass schema validation before import
- Required fields must be present and non-null
- Data types must match expected formats
- Enumerated values must be from allowed sets

```typescript
// Schema validation example
const questionSchema = z.object({
  year: z.number().int().min(2021).max(2030),
  department: z.string().length(2),
  paper: z.string(),
  session: z.number().int().positive(),
  question_number: z.number().int().positive(),
  section: z.enum(['GA', 'CS']),
  type: z.enum(['MCQ', 'MSQ', 'NAT']),
  marks: z.number().int().in([1, 2]),
  question: z.string().min(1),
  options: z.record(z.enum(['A', 'B', 'C', 'D']), z.string()).nullable(),
  correct_answer: z.array(z.string()),
  subject: z.string(),
  topic: z.string(),
  explanation: z.string(),
  why_others_are_wrong: z.record(z.string()),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']),
  diagram: z.any().nullable(),
  source_page: z.number().int().positive(),
  verification: z.string()
});
```

#### Content Validation

**Question Text:**
- Must not be empty
- Must preserve original wording exactly
- Mathematical notation must be preserved (LaTeX format)
- No truncation or summarization

**Options:**
- MCQ/MSQ: Must have exactly 4 options (A, B, C, D)
- All options must be present and non-empty
- Option labels must be A, B, C, D exactly
- NAT questions may have null options

**Answer Keys:**
- MCQ: Exactly one correct answer
- MSQ: One or more correct answers
- NAT: Numeric answer or range
- MTA status must be properly flagged
- Alternate answers must be clearly marked

**Explanations:**
- Must be present for all questions
- Must be accurate and complete
- Should reference official sources when applicable
- "Why others are wrong" must cover all incorrect options

#### Cross-Validation Checks

```sql
-- Check for duplicate questions
SELECT q1.id, q1.question_number, q1.session_id
FROM questions q1
JOIN questions q2 ON q1.question_text = q2.question_text AND q1.id != q2.id;

-- Check for questions without explanations
SELECT id, question_number, question_text
FROM questions
WHERE id NOT IN (SELECT question_id FROM explanations);

-- Check for MCQ/MSQ without options
SELECT id, question_number, type
FROM questions
WHERE type IN ('MCQ', 'MSQ')
AND id NOT IN (SELECT question_id FROM options);

-- Check for questions without answer keys
SELECT id, question_number, type
FROM questions
WHERE id NOT IN (SELECT question_id FROM answer_keys);

-- Check for inconsistent marks
SELECT id, question_number, marks, type
FROM questions
WHERE (marks = 1 AND type = 'NAT') OR (marks = 2 AND section = 'GA');
```

### Data Integrity Tests

#### Test Suite: Data Import

```typescript
describe('Data Import', () => {
  test('should reject invalid JSON files', async () => {
    const result = await validateFile('invalid.json');
    expect(result.valid).toBe(false);
  });

  test('should detect correct schema version', async () => {
    const adapter = getAdapter({ year: 2021, diagram: null });
    expect(adapter.version).toBe('2021-2023');
  });

  test('should normalize diagram field correctly', async () => {
    const normalized = normalize2021_2023({ diagram: 'Tree diagram' });
    expect(normalized.diagram).toEqual({
      description: 'Tree diagram',
      source_page: null,
      original_pdf_page: null
    });
  });

  test('should preserve original question text', async () => {
    const original = 'What is 2+2?';
    const imported = await importQuestion({ question: original });
    expect(imported.question_text).toBe(original);
  });

  test('should handle MTA status correctly', async () => {
    const question = await importQuestion({
      correct_answer: ['MTA'],
      verification: 'official_key_mta'
    });
    const answerKeys = await getAnswerKeys(question.id);
    expect(answerKeys[0].answer).toBe('MTA');
  });
});
```

#### Test Suite: Answer Validation

```typescript
describe('Answer Validation', () => {
  test('MCQ should have exactly one correct answer', async () => {
    const question = await createQuestion({ type: 'MCQ' });
    const answerKeys = await getAnswerKeys(question.id);
    expect(answerKeys.filter(ak => !ak.is_alternate).length).toBe(1);
  });

  test('MSQ should have at least one correct answer', async () => {
    const question = await createQuestion({ type: 'MSQ' });
    const answerKeys = await getAnswerKeys(question.id);
    expect(answerKeys.filter(ak => !ak.is_alternate).length).toBeGreaterThanOrEqual(1);
  });

  test('NAT should accept numeric answers within tolerance', async () => {
    const result = await validateNATAnswer({ answer: '3.14', expected: '3.14159', tolerance: 0.01 });
    expect(result.is_correct).toBe(true);
  });

  test('should detect alternate answers', async () => {
    const question = await importQuestion({
      correct_answer: ['A'],
      alternate_correct_answer: ['B']
    });
    const answerKeys = await getAnswerKeys(question.id);
    expect(answerKeys.filter(ak => ak.is_alternate).length).toBe(1);
  });
});
```

### Data Consistency Monitoring

#### Automated Checks

Run these checks daily via cron job:

```typescript
async function runDailyDataChecks() {
  const checks = [
    checkForMissingExplanations,
    checkForMissingAnswerKeys,
    checkForInconsistentQuestionNumbers,
    checkForDuplicateQuestions,
    checkForBrokenForeignKeys,
    checkForOrphanedRecords
  ];

  const results = await Promise.all(checks.map(c => c()));
  
  if (results.some(r => r.hasIssues)) {
    await alertAdmin(results.filter(r => r.hasIssues));
  }
}
```

#### Manual Review Process

1. **Weekly Review:**
   - Sample 10 random questions per year
   - Verify answer accuracy
   - Check explanation quality
   - Validate diagram references

2. **Monthly Review:**
   - Review all questions flagged by users
   - Check for disputed answers
   - Update verification status if needed

3. **Quarterly Audit:**
   - Full data integrity check
   - Compare against official GATE keys
   - Review all MTA cases
   - Update documentation

## Application Quality Assurance

### Backend Testing

#### Unit Tests

```typescript
// services/questionService.test.ts
describe('QuestionService', () => {
  describe('getQuestion', () => {
    test('should return question with all relations', async () => {
      const question = await questionService.getQuestion(questionId);
      expect(question).toHaveProperty('options');
      expect(question).toHaveProperty('answer_keys');
      expect(question).toHaveProperty('explanation');
    });

    test('should return 404 for non-existent question', async () => {
      await expect(questionService.getQuestion(nonExistentId))
        .rejects.toThrow(NotFoundError);
    });
  });

  describe('validateAnswer', () => {
    test('should correctly validate MCQ answer', async () => {
      const result = await questionService.validateAnswer(questionId, ['A']);
      expect(result.is_correct).toBe(true);
    });

    test('should correctly validate MSQ answer', async () => {
      const result = await questionService.validateAnswer(questionId, ['A', 'B']);
      expect(result.is_correct).toBe(true);
    });

    test('should apply negative marking for wrong answers', async () => {
      const result = await questionService.validateAnswer(questionId, ['C']);
      expect(result.marks_obtained).toBeLessThan(0);
    });
  });
});
```

#### Integration Tests

```typescript
// api/questions.test.ts
describe('Questions API', () => {
  test('GET /api/questions/:id should return question', async () => {
    const response = await request(app)
      .get(`/api/questions/${questionId}`)
      .expect(200);
    
    expect(response.body).toHaveProperty('id');
    expect(response.body).toHaveProperty('question_text');
  });

  test('POST /api/questions/:id/answer should validate answer', async () => {
    const response = await request(app)
      .post(`/api/questions/${questionId}/answer`)
      .send({ answer: ['A'] })
      .expect(200);
    
    expect(response.body).toHaveProperty('is_correct');
    expect(response.body).toHaveProperty('marks_obtained');
  });
});
```

### Frontend Testing

#### Component Tests

```typescript
// components/QuestionViewer.test.tsx
describe('QuestionViewer', () => {
  test('should render question text', () => {
    render(<QuestionViewer question={mockQuestion} />);
    expect(screen.getByText(mockQuestion.question_text)).toBeInTheDocument();
  });

  test('should render options for MCQ', () => {
    render(<QuestionViewer question={mockMCQ} />);
    expect(screen.getByLabelText('Option A')).toBeInTheDocument();
    expect(screen.getByLabelText('Option B')).toBeInTheDocument();
  });

  test('should render LaTeX correctly', () => {
    render(<QuestionViewer question={questionWithLatex} />);
    expect(screen.getByText('E = mc²')).toBeInTheDocument();
  });
});
```

#### E2E Tests

```typescript
// e2e/practiceMode.spec.ts
describe('Practice Mode', () => {
  test('user can answer a question', async ({ page }) => {
    await page.goto('/practice');
    await page.click('[data-testid="option-A"]');
    await page.click('[data-testid="submit-answer"]');
    await expect(page.locator('[data-testid="result"]')).toBeVisible();
  });

  test('user can see explanation after answering', async ({ page }) => {
    await page.goto('/practice');
    await page.click('[data-testid="option-A"]');
    await page.click('[data-testid="submit-answer"]');
    await expect(page.locator('[data-testid="explanation"]')).toBeVisible();
  });

  test('user can bookmark a question', async ({ page }) => {
    await page.goto('/practice');
    await page.click('[data-testid="bookmark-button"]');
    await expect(page.locator('[data-testid="bookmark-button"]')).toHaveClass(/active/);
  });
});
```

### Performance Testing

#### Load Testing

```typescript
// k6 script for load testing
import http from 'k6/http';
import { check, sleep } from 'k6';

export let options = {
  stages: [
    { duration: '30s', target: 100 },
    { duration: '1m', target: 100 },
    { duration: '30s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
  },
};

export default function () {
  let response = http.get('http://localhost:3000/api/questions/random');
  check(response, {
    'status is 200': (r) => r.status === 200,
    'response time < 500ms': (r) => r.timings.duration < 500,
  });
  sleep(1);
}
```

#### Database Query Performance

```sql
-- Analyze slow queries
SELECT query, mean_exec_time, calls
FROM pg_stat_statements
WHERE mean_exec_time > 100
ORDER BY mean_exec_time DESC
LIMIT 10;

-- Check index usage
SELECT schemaname, tablename, indexname, idx_scan
FROM pg_stat_user_indexes
WHERE idx_scan = 0
AND indexname NOT LIKE '%_pkey';
```

## Gamification QA

### XP Calculation Tests

```typescript
describe('XP Calculation', () => {
  test('should award base XP for correct answer', () => {
    const xp = calculateXP({ is_correct: true, difficulty: 'Medium', time_taken: 30 });
    expect(xp).toBeGreaterThan(0);
  });

  test('should award bonus for streak', () => {
    const xp = calculateXP({ is_correct: true, streak: 5 });
    expect(xp).toBeGreaterThan(calculateXP({ is_correct: true, streak: 0 }));
  });

  test('should award speed bonus', () => {
    const xp = calculateXP({ is_correct: true, time_taken: 10 });
    expect(xp).toBeGreaterThan(calculateXP({ is_correct: true, time_taken: 60 }));
  });

  test('should not award XP for wrong answer', () => {
    const xp = calculateXP({ is_correct: false });
    expect(xp).toBe(0);
  });
});
```

### Level Progression Tests

```typescript
describe('Level Progression', () => {
  test('should level up at correct XP threshold', () => {
    const progress = updateProgress({ current_xp: 900, current_level: 1 });
    expect(progress.level).toBe(2);
  });

  test('should unlock rewards at level milestones', () => {
    const rewards = getUnlockedRewards(5);
    expect(rewards).toContain('custom_avatar');
    expect(rewards).toContain('premium_themes');
  });
});
```

### Streak Logic Tests

```typescript
describe('Streak Logic', () => {
  test('should increment streak for daily activity', () => {
    const streak = updateStreak({ last_active: yesterday, current_streak: 5 });
    expect(streak).toBe(6);
  });

  test('should reset streak after missing day', () => {
    const streak = updateStreak({ last_active: twoDaysAgo, current_streak: 5 });
    expect(streak).toBe(0);
  });

  test('should not reset streak for same-day activity', () => {
    const streak = updateStreak({ last_active: today, current_streak: 5 });
    expect(streak).toBe(5);
  });
});
```

## Security QA

### Authentication Tests

```typescript
describe('Authentication', () => {
  test('should reject invalid credentials', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'test@example.com', password: 'wrong' })
      .expect(401);
  });

  test('should issue valid JWT on successful login', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .send({ email: 'test@example.com', password: 'correct' })
      .expect(200);
    
    expect(response.body).toHaveProperty('token');
    const decoded = jwt.verify(response.body.token, process.env.JWT_SECRET);
    expect(decoded).toHaveProperty('userId');
  });

  test('should reject expired tokens', async () => {
    const expiredToken = jwt.sign({ userId: 1 }, process.env.JWT_SECRET, { expiresIn: '-1h' });
    await request(app)
      .get('/api/protected')
      .set('Authorization', `Bearer ${expiredToken}`)
      .expect(401);
  });
});
```

### Authorization Tests

```typescript
describe('Authorization', () => {
  test('should allow admin to access admin routes', async () => {
    const response = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });

  test('should deny regular user access to admin routes', async () => {
    await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${userToken}`)
      .expect(403);
  });
});
```

### Input Validation Tests

```typescript
describe('Input Validation', () => {
  test('should sanitize HTML in question text', async () => {
    const malicious = '<script>alert("xss")</script>';
    const sanitized = sanitizeInput(malicious);
    expect(sanitized).not.toContain('<script>');
  });

  test('should prevent SQL injection', async () => {
    const malicious = "'; DROP TABLE questions; --";
    await request(app)
      .post('/api/questions/search')
      .send({ query: malicious })
      .expect(400);
  });

  test('should validate answer format', async () => {
    await request(app)
      .post('/api/questions/1/answer')
      .send({ answer: 'invalid' })
      .expect(400);
  });
});
```

### Rate Limiting Tests

```typescript
describe('Rate Limiting', () => {
  test('should limit API requests', async () => {
    const requests = Array(101).fill(null).map(() =>
      request(app).get('/api/questions/random')
    );
    
    const responses = await Promise.all(requests);
    const rateLimited = responses.filter(r => r.status === 429);
    expect(rateLimited.length).toBeGreaterThan(0);
  });
});
```

## User Experience QA

### Accessibility Tests

```typescript
// a11y tests with axe-core
describe('Accessibility', () => {
  test('should have no accessibility violations', async ({ page }) => {
    await page.goto('/practice');
    const results = await axe(page);
    expect(results.violations).toEqual([]);
  });

  test('should be keyboard navigable', async ({ page }) => {
    await page.goto('/practice');
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement.tagName);
    expect(['BUTTON', 'INPUT', 'A']).toContain(focused);
  });
});
```

### Responsive Design Tests

```typescript
describe('Responsive Design', () => {
  const viewports = [
    { name: 'mobile', width: 375, height: 667 },
    { name: 'tablet', width: 768, height: 1024 },
    { name: 'desktop', width: 1920, height: 1080 },
  ];

  viewports.forEach(({ name, width, height }) => {
    test(`should render correctly on ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/practice');
      await expect(page.locator('body')).toBeVisible();
    });
  });
});
```

### Error State Tests

```typescript
describe('Error States', () => {
  test('should show loading state', async ({ page }) => {
    await page.goto('/practice');
    await expect(page.locator('[data-testid="loading"]')).toBeVisible();
  });

  test('should show error state on failure', async ({ page }) => {
    await page.route('**/api/questions/**', route => route.abort());
    await page.goto('/practice');
    await expect(page.locator('[data-testid="error"]')).toBeVisible();
  });

  test('should show empty state when no questions', async ({ page }) => {
    await page.goto('/practice?filter=nonexistent');
    await expect(page.locator('[data-testid="empty"]')).toBeVisible();
  });
});
```

## Mock Test QA

### Timer Tests

```typescript
describe('Mock Test Timer', () => {
  test('should countdown correctly', async ({ page }) => {
    await page.goto('/mock-test');
    const initialTime = await page.textContent('[data-testid="timer"]');
    await page.waitForTimeout(1000);
    const newTime = await page.textContent('[data-testid="timer"]');
    expect(parseInt(newTime)).toBeLessThan(parseInt(initialTime));
  });

  test('should auto-submit when time expires', async ({ page }) => {
    await page.goto('/mock-test?duration=1');
    await page.waitForTimeout(65000); // 1 minute + buffer
    await expect(page.locator('[data-testid="results"]')).toBeVisible();
  });
});
```

### Question Palette Tests

```typescript
describe('Question Palette', () => {
  test('should update status when answering', async ({ page }) => {
    await page.goto('/mock-test');
    await page.click('[data-testid="question-1-option-A"]');
    await page.click('[data-testid="question-1-save"]');
    const status = await page.getAttribute('[data-testid="palette-1"]', 'data-status');
    expect(status).toBe('answered');
  });

  test('should mark for review', async ({ page }) => {
    await page.goto('/mock-test');
    await page.click('[data-testid="question-1-mark-review"]');
    const status = await page.getAttribute('[data-testid="palette-1"]', 'data-status');
    expect(status).toBe('marked');
  });
});
```

### Auto-save Tests

```typescript
describe('Auto-save', () => {
  test('should save draft periodically', async ({ page }) => {
    await page.goto('/mock-test');
    await page.click('[data-testid="question-1-option-A"]');
    await page.waitForTimeout(5000); // Wait for auto-save
    // Reload page
    await page.reload();
    const selected = await page.isChecked('[data-testid="question-1-option-A"]');
    expect(selected).toBe(true);
  });
});
```

## Continuous Integration

### GitHub Actions Workflow

```yaml
name: CI

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    services:
      postgres:
        image: postgres:15
        env:
          POSTGRES_PASSWORD: postgres
        options: >-
          --health-cmd pg_isready
          --health-interval 10s
          --health-timeout 5s
          --health-retries 5
    
    steps:
      - uses: actions/checkout@v3
      
      - name: Setup Node.js
        uses: actions/setup-node@v3
        with:
          node-version: '18'
          cache: 'npm'
      
      - name: Install dependencies
        run: npm ci
      
      - name: Run linter
        run: npm run lint
      
      - name: Run type check
        run: npm run type-check
      
      - name: Run unit tests
        run: npm run test:unit
        env:
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/gate_quest_test
      
      - name: Run integration tests
        run: npm run test:integration
        env:
          DATABASE_URL: postgresql://postgres:postgres@localhost:5432/gate_quest_test
      
      - name: Run E2E tests
        run: npm run test:e2e
      
      - name: Upload coverage
        uses: codecov/codecov-action@v3
```

### Pre-commit Hooks

```json
{
  "husky": {
    "hooks": {
      "pre-commit": "npm run lint-staged",
      "pre-push": "npm run test"
    }
  },
  "lint-staged": {
    "*.{ts,tsx}": [
      "eslint --fix",
      "prettier --write"
    ],
    "*.{json,md}": [
      "prettier --write"
    ]
  }
}
```

## Bug Tracking

### Bug Severity Levels

| Severity | Description | Response Time |
|----------|-------------|---------------|
| Critical | Data corruption, security breach, platform down | 1 hour |
| High | Feature broken, data accuracy issue | 4 hours |
| Medium | Feature degraded, UX issue | 24 hours |
| Low | Minor issue, cosmetic | 1 week |

### Bug Report Template

```markdown
**Description:** Brief description of the bug

**Steps to Reproduce:**
1. Go to ...
2. Click on ...
3. See error

**Expected Behavior:** What should happen

**Actual Behavior:** What actually happens

**Screenshots:** If applicable

**Environment:**
- Browser: 
- OS: 
- User ID: (if applicable)

**Logs:** Error logs or console output
```

## Release Checklist

Before releasing to production:

- [ ] All tests passing (unit, integration, E2E)
- [ ] Code coverage > 80%
- [ ] No critical or high-severity bugs
- [ ] Security audit passed
- [ ] Performance benchmarks met
- [ ] Database migrations tested on staging
- [ ] Data integrity checks passed
- [ ] Documentation updated
- [ ] Rollback plan documented
- [ ] Monitoring configured
- [ ] Backup verified

## Monitoring and Alerting

### Key Metrics

- **Uptime:** Platform availability (target: 99.9%)
- **Response Time:** API response time (target: p95 < 500ms)
- **Error Rate:** Failed requests (target: < 1%)
- **Database Performance:** Query times (target: p95 < 100ms)
- **User Engagement:** Daily active users, questions answered

### Alert Thresholds

```typescript
const alerts = {
  uptime: { threshold: 99.5, severity: 'critical' },
  responseTime: { threshold: 1000, severity: 'high' },
  errorRate: { threshold: 5, severity: 'high' },
  dbQueryTime: { threshold: 500, severity: 'medium' }
};
```

### Monitoring Tools

- **Application:** Sentry (error tracking), Datadog (APM)
- **Database:** pg_stat_statements, slow query log
- **Infrastructure:** CloudWatch, Prometheus
- **Uptime:** Pingdom, UptimeRobot

## Documentation QA

### Documentation Checklist

- [ ] API documentation complete and accurate
- [ ] Database schema documented
- [ ] Import/export procedures documented
- [ ] Troubleshooting guide available
- [ ] User guide for all features
- [ ] Admin documentation complete
- [ ] Code comments for complex logic
- [ ] README up to date

## Summary

Quality assurance for GATE QUEST covers:
1. **Data integrity:** Validation, immutability, consistency checks
2. **Application testing:** Unit, integration, E2E tests
3. **Gamification logic:** XP, levels, streaks validation
4. **Security:** Authentication, authorization, input validation
5. **UX:** Accessibility, responsiveness, error states
6. **Performance:** Load testing, query optimization
7. **Monitoring:** Metrics, alerts, logging
8. **Documentation:** Complete and accurate docs

All QA processes are automated where possible and integrated into CI/CD pipeline.

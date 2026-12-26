# GATE QUEST - Project Architecture

## Overview

**GATE QUEST** is a premium, gamified GATE Previous Year Question Learning Platform designed to make GATE preparation engaging and effective. The platform combines academic accuracy with game-inspired mechanics to create an immersive learning experience.

**Tagline:** Learn. Practice. Level Up. Crack GATE.

## Project Structure

```
GATE_APP/
├── Data/                           # Question paper datasets (JSON format)
│   ├── GATE_2021_CS_dataset_enriched.json
│   ├── GATE_2022_CS_dataset_enriched.json
│   ├── GATE_2023_CS_dataset_enriched (2).json
│   ├── GATE_2024_CS1_Session5_dataset_enriched.json
│   ├── GATE_2024_CS2_dataset_enriched.json
│   ├── GATE_2025_CS1_Session1_dataset_enriched.json
│   ├── GATE_2025_CS2_Session2_dataset_enriched.json
│   └── GATE_2026_CS2_Session2_dataset_enriched.json
├── docs/                           # Documentation
│   ├── PROJECT_ARCHITECTURE.md
│   ├── DATASET_AUDIT.md
│   ├── DATA_DICTIONARY.md
│   ├── IMPORT_GUIDE.md
│   └── QUALITY_ASSURANCE.md
├── backend/                        # Backend application (to be built)
│   ├── api/                        # REST API endpoints
│   ├── models/                     # Database models
│   ├── services/                   # Business logic
│   ├── utils/                      # Utilities and helpers
│   ├── middleware/                 # Express middleware
│   ├── config/                     # Configuration files
│   └── tests/                      # Backend tests
├── frontend/                       # Frontend application (to be built)
│   ├── src/
│   │   ├── components/             # React components
│   │   ├── pages/                  # Page components
│   │   ├── hooks/                  # Custom React hooks
│   │   ├── store/                  # State management
│   │   ├── utils/                  # Frontend utilities
│   │   └── styles/                 # Global styles
│   └── public/                     # Static assets
├── database/                       # Database migrations and seeds
├── scripts/                        # Utility scripts
└── README.md                       # Project documentation
```

## Technology Stack

### Backend
- **Runtime:** Node.js with TypeScript
- **Framework:** Express.js
- **Database:** PostgreSQL with pgvector extension
- **ORM:** Prisma
- **Authentication:** JWT with bcrypt
- **Validation:** Zod
- **Testing:** Jest, Supertest

### Frontend
- **Framework:** React 18 with TypeScript
- **Build Tool:** Vite
- **State Management:** Zustand
- **UI Components:** shadcn/ui
- **Styling:** TailwindCSS
- **Icons:** Lucide React
- **Math Rendering:** KaTeX
- **Testing:** Vitest, Playwright

### Infrastructure
- **Containerization:** Docker
- **Process Management:** PM2
- **Reverse Proxy:** Nginx
- **CI/CD:** GitHub Actions

## Core Architecture Components

### 1. Data Layer

**Database Schema:**
- **Exam:** Year, department, paper code
- **Session:** Paper session (1, 2, etc.)
- **Question:** Immutable question data
- **Options:** Question options (A, B, C, D)
- **AnswerKey:** Official answers with verification status
- **Explanation:** Detailed solutions and explanations
- **Diagram:** Diagram references and metadata
- **TopicTaxonomy:** Hierarchical topic structure
- **SourceDocument:** Original PDF references
- **VerificationHistory:** Data verification tracking

**Key Principles:**
- All original question data is immutable
- Schema adapters normalize different JSON versions
- Separation of concerns between data entities
- Full audit trail for data changes

### 2. Question Engine

**Question Types:**
- **MCQ:** Multiple Choice Questions (single correct)
- **MSQ:** Multiple Select Questions (multiple correct)
- **NAT:** Numerical Answer Type (with tolerance ranges)

**Rendering:**
- Plain text support
- Mathematical expressions (LaTeX/KaTeX)
- Image support for diagrams
- Responsive layout

**Validation:**
- Type-specific validation logic
- Correct marking schemes
- NAT range validation with tolerances
- MTA (Marks to All) handling

### 3. Gamification Engine

**Components:**
- **XP System:** Points for correct answers, streaks, practice
- **Levels:** Progressive difficulty and rewards
- **Streaks:** Daily and weekly streak tracking
- **Quests:** Topic-based challenges
- **Achievements:** Milestone badges
- **Leaderboards:** Competitive rankings

**Mechanics:**
- XP calculation based on difficulty and speed
- Level thresholds with unlockable content
- Streak bonuses and loss conditions
- Achievement criteria and rewards

### 4. Practice Modes

**Available Modes:**
- **Subject-wise:** Practice by subject
- **Topic-wise:** Deep dive into specific topics
- **Random:** Mixed questions across topics
- **Weak-area:** Focus on weak topics
- **Previous-year:** Year-wise practice
- **Custom:** User-defined filters
- **Revision:** Spaced repetition

**Features:**
- Instant feedback with explanations
- Bookmarking questions
- Performance analytics
- Time tracking

### 5. Mock Test Engine

**Features:**
- Realistic GATE exam interface
- Full-screen mode
- Countdown timer
- Question palette with status
- Auto-save drafts
- Mark for review
- Submit with confirmation
- Detailed result analysis

**Scoring:**
- Official GATE marking scheme
- Negative marking for wrong answers
- Section-wise scoring
- Percentile calculation

### 6. Analytics Dashboard

**Metrics:**
- Overall performance trends
- Subject-wise accuracy
- Topic-wise mastery
- Time analysis per question
- Streak and XP tracking
- Comparison with peers

**Visualizations:**
- Performance charts
- Heat maps for topics
- Progress bars
- Leaderboard rankings

### 7. AI GATE Tutor (RAG)

**Architecture:**
- Vector embeddings with pgvector
- Retrieval from verified platform content
- Context-aware question answering
- Step-by-step explanations
- Related topic suggestions

**Features:**
- Ask doubts in natural language
- Get explanations with references
- Practice recommendations
- Concept clarification

### 8. Admin Dashboard

**Data Management:**
- Dataset upload and validation
- Schema verification
- Review and approval workflow
- Publishing controls
- Bulk operations

**User Management:**
- User analytics
- Content moderation
- Support tickets
- System configuration

## Security Architecture

### Authentication & Authorization
- JWT-based authentication
- Role-based access control (RBAC)
- Secure password hashing (bcrypt)
- Session management
- OAuth integration (optional)

### Data Protection
- Input validation (Zod schemas)
- SQL injection prevention (parameterized queries)
- XSS protection (content sanitization)
- CSRF protection (tokens)
- Rate limiting
- Encrypted data at rest (sensitive fields)

### API Security
- API key management
- Request signing
- CORS configuration
- Helmet.js headers
- Request logging and monitoring

## Performance & Scalability

### Database Optimization
- Indexed queries on frequently accessed fields
- Pagination for large datasets
- Connection pooling
- Query optimization
- Read replicas (if needed)

### Caching Strategy
- Redis for session storage
- API response caching
- Static asset caching (CDN)
- Browser caching headers

### Background Processing
- Job queue for heavy operations
- Async data imports
- Email notifications
- Analytics aggregation

### Frontend Optimization
- Code splitting
- Lazy loading
- Image optimization
- Bundle size optimization
- Service workers for offline support

## Development Workflow

### Phase 1: Repository and Dataset Audit ✓
- Inspect existing project structure
- Analyze dataset schemas
- Document findings

### Phase 2: Database Schema Design
- Design normalized database schema
- Create Prisma models
- Define relationships

### Phase 3: Data Ingestion Pipeline
- Build schema adapters
- Create import scripts
- Validate data integrity

### Phase 4: Frontend Foundation
- Set up React + Vite
- Configure TailwindCSS
- Build design system

### Phase 5: Core PYQ Explorer
- Question rendering engine
- Search and filter
- Question viewer

### Phase 6: Practice Modes & Mock Test
- Practice mode implementation
- Mock test engine
- Timer and palette

### Phase 7: Gamification
- XP and levels
- Streaks and achievements
- Leaderboards

### Phase 8: Analytics
- Performance tracking
- Dashboard visualizations
- Revision features

### Phase 9: AI Tutor
- RAG implementation
- Vector embeddings
- Chat interface

### Phase 10: Admin Dashboard
- Data management
- User administration
- System controls

### Phase 11: Testing & QA
- Unit tests
- Integration tests
- E2E tests
- Performance testing

### Phase 12: Deployment
- Docker configuration
- CI/CD pipeline
- Production deployment
- Documentation

## Data Immutability Principles

**CRITICAL:** All original question data is sacred and must never be modified.

**NEVER:**
1. Rewrite or paraphrase original question wording
2. Modify original options or their labels
3. Change MCQ, MSQ, or NAT question types
4. Change official answers
5. Change marks or question numbers
6. Change accepted NAT answer ranges or tolerances
7. Remove mathematical notation, symbols, equations, or units
8. Replace original diagrams with generated approximations
9. Merge separate papers or sessions into a single paper
10. Automatically invent missing explanations, topics, or answers
11. Silently resolve conflicts between official key and independently calculated answer

**ALWAYS:**
- Store original data exactly as provided
- Use schema adapters to normalize different formats
- Flag inconsistencies for manual review
- Maintain verification history
- Document any data quality issues

## API Design Principles

- RESTful architecture
- Consistent response formats
- Comprehensive error handling
- API versioning
- Rate limiting
- Request validation
- OpenAPI documentation

## UX Principles

- Fast and responsive interface
- Keyboard accessibility
- Clear visual hierarchy
- Loading and error states
- Empty states with guidance
- Mobile-first responsive design
- Dark/light mode support
- Consistent design language

## Monitoring & Observability

- Application logging (Winston/Pino)
- Error tracking (Sentry)
- Performance monitoring (APM)
- Database query monitoring
- API response time tracking
- User analytics (privacy-respecting)

## Deployment Architecture

```
┌─────────────┐
│   Nginx     │ (Reverse Proxy, SSL)
└─────────────┘
       │
┌─────────────┐
│   Node.js   │ (Backend API)
└─────────────┘
       │
┌─────────────┐
│ PostgreSQL  │ (Database + pgvector)
└─────────────┘
       │
┌─────────────┐
│   Redis     │ (Cache, Sessions)
└─────────────┘
```

## Future Enhancements

- Mobile applications (iOS/Android)
- PWA with offline support
- Collaborative study groups
- Live mock tests with proctoring
- Advanced AI features
- Multi-language support
- Additional GATE disciplines

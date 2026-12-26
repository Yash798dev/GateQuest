# GATE QUEST - Database Setup Guide

## Overview

This guide provides step-by-step instructions for setting up the PostgreSQL database for the GATE QUEST platform, including the pgvector extension for AI Tutor functionality.

## Prerequisites

- PostgreSQL 15 or higher
- Node.js 18 or higher
- npm or yarn
- Git

## Step 1: Install PostgreSQL

### Windows
1. Download PostgreSQL installer from https://www.postgresql.org/download/windows/
2. Run the installer and follow the setup wizard
3. Note the password you set for the postgres user
4. Ensure PostgreSQL is added to PATH

### macOS
```bash
brew install postgresql@15
brew services start postgresql@15
```

### Linux (Ubuntu/Debian)
```bash
sudo apt update
sudo apt install postgresql-15 postgresql-contrib-15
sudo systemctl start postgresql
sudo systemctl enable postgresql
```

## Step 2: Install pgvector Extension

pgvector is required for the AI Tutor's vector embeddings functionality.

### From Source (Recommended)

```bash
# Clone the repository
git clone --branch v0.5.1 https://github.com/pgvector/pgvector.git
cd pgvector

# Build and install
make
sudo make install
```

### Using Package Manager

**Ubuntu/Debian:**
```bash
# Add pgvector repository
sudo apt install postgresql-15-pgvector
```

**macOS:**
```bash
brew install pgvector
```

**Windows:**
pgvector on Windows requires building from source or using WSL2. See pgvector documentation for details.

## Step 3: Create Database

1. Connect to PostgreSQL:
```bash
psql -U postgres
```

2. Create the database:
```sql
CREATE DATABASE gate_quest;
```

3. Connect to the new database:
```sql
\c gate_quest
```

4. Enable pgvector extension:
```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

5. Verify extension is installed:
```sql
SELECT * FROM pg_extension WHERE extname = 'vector';
```

6. Exit psql:
```sql
\q
```

## Step 4: Configure Environment Variables

Navigate to the backend directory:
```bash
cd backend
```

Copy the example environment file:
```bash
cp .env.example .env
```

Edit `.env` and set the `DATABASE_URL`:
```env
DATABASE_URL="postgresql://postgres:YOUR_PASSWORD@localhost:5432/gate_quest?schema=public"
```

Replace `YOUR_PASSWORD` with the password you set during PostgreSQL installation.

## Step 5: Install Dependencies

```bash
npm install
```

This will install all required packages including Prisma.

## Step 6: Generate Prisma Client

```bash
npm run prisma:generate
```

This generates the Prisma client based on the schema.

## Step 7: Run Database Migrations

```bash
npm run prisma:migrate
```

This will:
1. Create all tables defined in `prisma/schema.prisma`
2. Create indexes
3. Set up relationships
4. Apply constraints

You'll be prompted to name the migration. Enter a descriptive name like `init_schema`.

## Step 8: Verify Database Setup

### Using Prisma Studio (GUI)

```bash
npm run prisma:studio
```

This opens a web-based GUI to view and edit database data. Open http://localhost:5555 in your browser.

### Using psql

```bash
psql -U postgres -d gate_quest
```

List all tables:
```sql
\dt
```

You should see tables like:
- exams
- papers
- sessions
- subjects
- topics
- questions
- options
- answer_keys
- explanations
- users
- user_progress
- etc.

Verify pgvector is enabled:
```sql
SELECT * FROM pg_extension WHERE extname = 'vector';
```

## Step 9: Test Database Connection

Run the development server:
```bash
npm run dev
```

If the server starts successfully without database connection errors, your setup is complete.

## Troubleshooting

### Issue: "extension "vector" does not exist"

**Solution:** Ensure pgvector is installed and the extension is enabled:
```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

### Issue: "password authentication failed"

**Solution:** Verify the password in `DATABASE_URL` matches your PostgreSQL password. You can reset the postgres password:
```bash
psql -U postgres
ALTER USER postgres WITH PASSWORD 'new_password';
```

### Issue: "connection refused"

**Solution:** Ensure PostgreSQL is running:
```bash
# Linux/macOS
sudo systemctl status postgresql

# Windows
# Check PostgreSQL service in Services.msc
```

### Issue: Prisma migration fails

**Solution:** Reset the database (WARNING: This deletes all data):
```bash
npx prisma migrate reset
```

Or manually drop and recreate:
```sql
DROP DATABASE gate_quest;
CREATE DATABASE gate_quest;
\c gate_quest
CREATE EXTENSION IF NOT EXISTS vector;
```

Then run migrations again.

### Issue: Port 5432 already in use

**Solution:** Another PostgreSQL instance may be running. Find and stop it, or use a different port in your `DATABASE_URL`:
```env
DATABASE_URL="postgresql://postgres:password@localhost:5433/gate_quest?schema=public"
```

## Database Schema Overview

The database consists of 22 tables organized into these categories:

### Core Data Tables (13 tables)
- `exams` - Exam years and departments
- `papers` - Paper information
- `sessions` - Paper sessions
- `subjects` - Subject taxonomy
- `topics` - Topic taxonomy
- `questions` - Question data (immutable)
- `options` - Question options
- `answer_keys` - Official answers
- `explanations` - Detailed solutions
- `option_explanations` - Why options are wrong
- `diagrams` - Diagram metadata
- `source_documents` - Original PDF references
- `verification_history` - Data verification audit trail

### User Tables (5 tables)
- `users` - User accounts
- `user_progress` - Gamification progress
- `user_question_attempts` - Question attempts
- `user_achievements` - Badges and achievements
- `user_bookmarks` - Bookmarked questions

### Mock Test Tables (2 tables)
- `mock_tests` - Mock test sessions
- `mock_test_answers` - User answers in tests

### AI Tutor Tables (2 tables)
- `question_embeddings` - Vector embeddings for questions (pgvector)
- `explanation_embeddings` - Vector embeddings for explanations (pgvector)

## Backup and Restore

### Backup Database

```bash
pg_dump -U postgres gate_quest > backup_$(date +%Y%m%d).sql
```

### Restore Database

```bash
psql -U postgres gate_quest < backup_20231215.sql
```

### Using Prisma

```bash
# Push schema changes (development only)
npx prisma db push

# Create migration
npx prisma migrate dev --name migration_name

# Reset database (development only)
npx prisma migrate reset
```

## Production Considerations

### Security

1. **Change default passwords:** Never use default PostgreSQL passwords in production
2. **Use SSL:** Enable SSL for database connections
3. **Restrict access:** Configure pg_hba.conf to restrict connections
4. **Environment variables:** Never commit `.env` files

### Performance

1. **Connection pooling:** Use a connection pooler like PgBouncer for high traffic
2. **Indexing:** Ensure all foreign keys and frequently queried fields are indexed
3. **Monitoring:** Monitor query performance with pg_stat_statements
4. **Backups:** Set up automated daily backups

### Scaling

1. **Read replicas:** Use read replicas for read-heavy workloads
2. **Partitioning:** Consider table partitioning for large datasets
3. **Caching:** Use Redis for caching frequently accessed data

## Next Steps

After database setup:
1. Run the data import scripts to populate questions
2. Start the backend server
3. Set up the frontend application
4. Configure the AI Tutor with OpenAI API key

## Additional Resources

- [Prisma Documentation](https://www.prisma.io/docs)
- [PostgreSQL Documentation](https://www.postgresql.org/docs/)
- [pgvector Documentation](https://github.com/pgvector/pgvector)
- [GATE QUEST Documentation](../docs/)

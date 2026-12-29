# Deployment Guide

This guide covers deploying the GATE QUEST platform using Docker Compose for a production-ready setup.

## Prerequisites

- Docker 20.10 or higher
- Docker Compose 2.0 or higher
- At least 2GB RAM available
- 10GB disk space

## Quick Start with Docker Compose

### 1. Clone the Repository

```bash
git clone <repository-url>
cd GATE_APP
```

### 2. Configure Environment Variables

Create a `.env` file in the root directory:

```bash
# Database
POSTGRES_USER=postgres
POSTGRES_PASSWORD=your-secure-password
POSTGRES_DB=gate_quest

# Backend
JWT_SECRET=your-jwt-secret-key
CORS_ORIGIN=https://yourdomain.com
OPENAI_API_KEY=your-openai-api-key  # Optional, for AI Tutor

# Frontend
VITE_API_URL=https://yourdomain.com/api
```

### 3. Build and Start Services

```bash
docker-compose up -d --build
```

This will:
- Start PostgreSQL with pgvector extension
- Build and start the backend API
- Build and start the frontend with nginx

### 4. Run Database Migrations

```bash
docker-compose exec backend npx prisma migrate deploy
```

### 5. Import Question Data

```bash
docker-compose exec backend npm run import -- --all
```

### 6. Verify Deployment

- Frontend: http://localhost
- Backend API: http://localhost:3001
- Health check: http://localhost:3001/health

For push notifications, email and scheduled reminders, see [ENGAGEMENT.md](ENGAGEMENT.md).

## Manual Deployment

### Backend Deployment

#### 1. Build the Docker Image

```bash
cd backend
docker build -t gate-quest-backend .
```

#### 2. Run the Container

```bash
docker run -d \
  --name gate-quest-backend \
  -p 3001:3001 \
  -e DATABASE_URL="postgresql://user:password@host:5432/dbname" \
  -e JWT_SECRET="your-secret" \
  -e CORS_ORIGIN="https://yourdomain.com" \
  gate-quest-backend
```

### Frontend Deployment

#### 1. Build the Docker Image

```bash
cd frontend
docker build -t gate-quest-frontend .
```

#### 2. Run the Container

```bash
docker run -d \
  --name gate-quest-frontend \
  -p 80:80 \
  gate-quest-frontend
```

## Production Considerations

### Database

- Use a managed PostgreSQL service (AWS RDS, Google Cloud SQL, etc.)
- Enable automated backups
- Configure read replicas for scaling
- Use connection pooling (PgBouncer)

### Backend

- Use a reverse proxy (nginx, Traefik) with SSL/TLS
- Enable rate limiting
- Configure monitoring and logging
- Set up horizontal scaling with a load balancer
- Use environment-specific configuration

### Frontend

- Serve via CDN (Cloudflare, AWS CloudFront)
- Enable HTTP/2
- Configure caching headers
- Use a WAF for security

### Security

- Use strong secrets for JWT and database
- Enable HTTPS/TLS
- Configure firewall rules
- Regular security updates
- Enable audit logging

## Monitoring

### Health Checks

```bash
# Backend health
curl http://localhost:3001/health

# Admin health check (requires authentication)
curl http://localhost:3001/api/admin/health
```

### Logs

```bash
# View all logs
docker-compose logs -f

# View specific service logs
docker-compose logs -f backend
docker-compose logs -f frontend
docker-compose logs -f postgres
```

### Metrics

Consider implementing:
- Application Performance Monitoring (APM)
- Error tracking (Sentry, Rollbar)
- Database query monitoring
- API response time tracking

## Scaling

### Horizontal Scaling

```yaml
# docker-compose.yml
services:
  backend:
    deploy:
      replicas: 3
```

### Load Balancing

Use nginx or a cloud load balancer to distribute traffic across backend instances.

## Backup and Recovery

### Database Backup

```bash
# Backup
docker-compose exec postgres pg_dump -U postgres gate_quest > backup.sql

# Restore
docker-compose exec -T postgres psql -U postgres gate_quest < backup.sql
```

### Automated Backups

Set up cron jobs or use managed database backup solutions.

## Troubleshooting

### Container Won't Start

```bash
# Check logs
docker-compose logs backend

# Check container status
docker-compose ps

# Rebuild without cache
docker-compose build --no-cache backend
```

### Database Connection Issues

- Verify DATABASE_URL is correct
- Check PostgreSQL is running
- Ensure pgvector extension is installed
- Check network between containers

### Frontend Not Loading

- Check nginx configuration
- Verify API proxy settings
- Check CORS configuration
- Review browser console for errors

## CI/CD Integration

### GitHub Actions Example

```yaml
name: Deploy

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Build and Deploy
        run: |
          docker-compose up -d --build
          docker-compose exec backend npx prisma migrate deploy
```

## Maintenance

### Updating the Application

```bash
# Pull latest code
git pull

# Rebuild and restart
docker-compose up -d --build

# Run migrations
docker-compose exec backend npx prisma migrate deploy
```

### Cleaning Up

```bash
# Stop all services
docker-compose down

# Remove volumes (WARNING: deletes data)
docker-compose down -v

# Remove unused images
docker image prune -a
```

## Support

For issues or questions:
- Check the main README.md
- Review documentation in docs/
- Open an issue on GitHub

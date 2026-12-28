# Video lessons

Reviewed YouTube lectures shown under a question's explanation.

## How it fits the existing app

| Area | What changed |
|---|---|
| Database | New tables only: `video_concepts`, `question_video_concepts`, `videos`, `video_mappings`, `video_review_logs`, `video_feedback`, `video_api_usage`. No existing column is altered. |
| Backend | `services/videos/` (YouTube client, rules, recommendation, library), `api/videos.ts`, `api/admin-videos.ts`. Same auth, admin, rate-limit and department rules as the rest of the API. |
| Student UI | `VideoLessons` under the solution in PYQ, practice and mock results. Nothing loads from YouTube's player until a student taps a video. Thumbnails load lazily from YouTube. |
| Admin UI | Admin console → **Video lessons**. |

## Automatic filling

Runs when `YOUTUBE_API_KEY` and `GEMINI_API_KEY` are both set (`VIDEO_AUTO=false` stops it). One step a minute:
check a waiting video, else search for a concept that needs one, else sort more questions into concepts.

- Gemini watches each candidate through its YouTube link (a [preview feature](https://ai.google.dev/gemini-api/docs/video-understanding)).
- Publishes at `VIDEO_AUTO_PUBLISH_SCORE` (85) or more with no error found. Aims for two videos per concept.
- Students see these as **AI-checked**. Two students reporting one takes it down.
- Free tier: at most `VIDEO_AUTO_DAILY_MINUTES` (420) of video a day, and Google may use the content to improve its products.
  Paid: about 100 tokens per second of video.
- General Aptitude is skipped. Render's free plan sleeps, so run `npm run videos:auto` from a computer to push it along.
- An AI check can miss mistakes. Spot-check published videos in the admin console.

## Rules that decide what students see

- A video is approved **for one concept or one question**, never in general.
- Automatic screening reads title and description only. It can filter and warn, never approve.
- Approval needs an admin who ticks: watched, teaches the concept, correct, not misleading.
- Score out of 100: concept 30, content 25, syllabus 15, teaching 15, channel 10 (all reviewer), technical 5 (automatic). 90+ publishes, 80–89 needs a confirmation, lower is rejected. A failed check or blocker rejects whatever the score.
- Hidden at once if removed, unavailable, not embeddable, or not re-checked for 30 days.
- At most three shown, spread across the question's concepts and the three categories. Never padded.

## Where this differs from the original brief

| Brief | What was built | Why |
|---|---|---|
| Transcript verification | None. The reviewer watches. | The API's `captions.download` needs edit permission on the video. Scraping is against YouTube's policies. |
| Separate topic and question mapping tables | One `video_mappings` table with a target that is either a concept or a question | Same rules and history for both. |
| Subject → topic → subtopic | Subject → topic → **concept**, created and tagged by an admin | The question data has no subtopic field. |
| Automated educational-correctness check | Gemini watches the video (automatic filling) | Helpful but not proof; such videos are labelled AI-checked. |

## Configuration (backend only)

| Variable | Default | Meaning |
|---|---|---|
| `YOUTUBE_API_KEY` | none | Without it, students still see published videos (until their data is 30 days old); discovery, adding and re-checking are off. |
| `YOUTUBE_SEARCH_DAILY_LIMIT` | 90 | Google's default is 100 `search.list` calls a day. |
| `VIDEO_PUBLISH_SCORE` / `VIDEO_REVIEW_SCORE` | 90 / 80 | Thresholds. |
| `VIDEO_SECOND_REVIEWER` | false | `true` requires a different admin to confirm 80–89 scores. |

Key: Google Cloud console → new project → enable **YouTube Data API v3** → create an API key → restrict it to that API. Put it in the Render dashboard of the backend service. Never in the frontend.

## Admin workflow

1. **Concepts & discovery**: create a concept under a topic. List other names, and neighbouring concepts it must not be confused with.
2. **Tag questions**: tick the questions that test it. "Names the concept" is only a hint.
3. **Add by link** (1 quota unit) for lectures you already trust, or **Discover** (2 of the day's searches).
4. **Review queue**: watch, score, tick the checks, submit.
5. Regularly look at the **Reported**, **Unavailable**, **Needs re-verification** and **Due for re-review** filters.

A question shows nothing until it is tagged (or has a video assigned to it directly through `POST /api/admin/videos/add` with `questionId`; the screen has no button for that yet).

## API

Student: `GET /api/questions/:id/videos`, `POST /api/videos/:id/feedback`.
Admin, under `/api/admin/videos`: `summary`, `topics`, `concepts`, `concepts/:id/questions`, `discover`, `add`, `queue`, `mappings/:id` (+ `review`, `confirm`), `videos/:id/block`, `videos/:id/feedback/resolve`, `maintenance`.

## Deploying

1. Take a database backup.
2. Deploy the backend. `render.yaml` already runs `prisma migrate deploy`, which applies `20261230000000_video_lessons`.
3. Set `YOUTUBE_API_KEY`, then deploy the frontend.

## Measuring quality

`npm run videos:evaluate -- export sheet.csv`, have someone who did not approve the videos fill `reviewer1` (and a second person `reviewer2`) with `yes`, `no` or `wrong`, then `npm run videos:evaluate -- score sheet.csv`. **Nothing has been measured yet: there are no real videos in the system.**

## Before calling it production-ready

- **No real YouTube call has been made.** Tests use an in-memory YouTube.
- No content: concepts, tags and approved videos all have to be created.
- YouTube's API terms require your site to publish a privacy policy and terms that mention YouTube. Check the current [Developer Policies](https://developers.google.com/youtube/terms/developer-policies).
- Do not put videos behind Premium: the policies bar charging to watch embedded playback. Also check the 30-day data rule there; the code assumes it.
- The recommendation cache and the maintenance timer live in one process. With several backend instances, others can serve a removed video for up to 60 seconds, and each runs its own sweep.
- Render's free plan sleeps when idle, so scheduled checks mostly run at start-up. For a large audience, move to paid web and database plans and load-test; no load test was run beyond 25 concurrent requests in the tests.
- Not tested on a physical phone, or in Safari or Firefox.

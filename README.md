# LTE Learn-to-Earn

LTE Learn-to-Earn is a responsive quiz-learning prototype for children, educators, and families. Complete quizzes, collect points, and get closer to a reward. It includes a React learning experience, a starter quiz library, and an ASP.NET Core API backed by a local SQLite database.

## Portfolio links

- **Live demo:** https://jaybhuiyan.github.io/Quiz-/
- **Source code:** https://github.com/Jaybhuiyan/Quiz-

The live GitHub Pages site is a static React preview. Learner profiles, email/password preview verifiers, quizzes created in the teacher studio, and points are stored in the browser on the device using the demo. The ASP.NET API and SQLite database are available for local development only and are not connected to the public demo.

## Run the learner preview

From `Quiz-`:

```powershell
npm install
npm run dev
```

Open the address printed by Vite (normally `http://127.0.0.1:5173`). The preview supports color-coded topic navigation, optional grade-band filters, quiz search, timed quiz play, answer explanations, local points/reward progress, email/password profile screens, and a local teacher studio. Regular quizzes have a 30-minute overall limit; Canadian citizenship reading practice allows 90 seconds per question. History quizzes can be retaken by guests or learners, and the most recent scores are recorded on this device. Faster correct answers earn a small time bonus.

The current React preview saves profiles, the optional learning level, PBKDF2 password verifiers, quiz edits, and points in the browser's local storage. It does not collect a birth date and is not connected to the API's account or persistence endpoints or production authentication. Google/Gmail, Facebook, Snapchat, and X buttons are clearly marked as not connected until OAuth applications and a secure backend are configured. Use made-up names, email addresses, and passwords only.

## Run the ASP.NET Core API

In another PowerShell terminal:

```powershell
cd server\BrightSteps.Api
dotnet run --urls http://127.0.0.1:5042
```

The API initializes `App_Data\brightsteps.db` and seeds the reviewed starter quizzes from `content\quizzes.json` on first run. Vite proxies `/api` and `/health` to this local server.

The API provides:

- Learner registration and sign-in using an HttpOnly cookie; only a display name, username, and password are collected.
- Optional instructor/admin registration gated by `BRIGHTSTEPS_INSTRUCTOR_CODE` and `BRIGHTSTEPS_ADMIN_CODE` environment variables. Never commit invite codes.
- Public quiz discovery that omits correct-answer keys.
- Educator-owned quiz drafts, editing and deletion; admin-only review/publishing.
- Server-timed quiz attempts, server-side scoring, a one-completed-quiz guest limit per browser cookie, and persistent learner points.
- Role-gated learner points reports.

To register an educator locally, set a private invite code in the API process environment before starting the server, then register through the API with the matching role and code. No default administrator or instructor credentials are included.
The guest limit is cookie-based and can be reset by clearing browser data; it is a basic free-play gate, not abuse prevention.

## Starter content and rewards

The library contains 45 original quizzes across 11 subject areas. English grammar and beginner ESL have expanded practice for verb tense and spelling, sentence correction, parts of speech, conjunctions, fragments, and everyday vocabulary. Canadian History includes food and traditions plus three original reading-comprehension citizenship practice quizzes linked to the official Canada.ca *Discover Canada* guide. These short practice quizzes are not official citizenship tests; Canada.ca describes its test as 20 questions in 45 minutes. Canadian history and citizenship answer explanations link to the relevant official guide chapters. The answer keys and explanations are in `content\quizzes.json`; educators should review content for their curriculum before public use. Anime/TV quizzes cover general storytelling and animation concepts rather than reproducing show scripts, characters, or artwork.

Points and gift milestones are illustrative. No paid subscription, payment processing, physical gift fulfillment, or cloud resource is configured.

## Before public use

This is a local prototype, not a production service for children. The React teacher controls are browser-only and do not enforce roles. The ASP.NET API has role checks for privileged endpoints, but deployment still needs a security review, HTTPS/reverse-proxy cookie configuration, CSRF and rate-limit protections, account recovery, monitoring, backups, and a real educator/admin onboarding process. Add privacy notices and age-appropriate parental-consent and data-retention workflows before collecting data from children. Do not deploy the local SQLite database without evaluating backup, scale, and hosting costs.

## Stack

- React 18 and Vite 6
- ASP.NET Core 10 minimal API
- SQLite via Microsoft.Data.Sqlite

No Azure resources are provisioned. Hosting and a production database should be selected after comparing current cost and privacy requirements.

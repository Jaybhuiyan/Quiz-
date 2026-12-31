# BrightSteps Quiz — approved project plan

## Goal

Build a responsive, child-friendly quiz learning app where learners can discover and play reviewed quizzes, track points toward rewards, and access a larger library after creating a free account. Instructors and administrators can manage quizzes and view learner progress.

## Approved scope

- React and JavaScript frontend, building on the existing React workspace.
- ASP.NET Core Web API in C#.
- SQLite for local development; evaluate the least-cost appropriate hosted database and hosting option before deployment. Do not provision cloud resources as part of this work.
- Guests may complete one quiz. Creating a free account unlocks the quiz library and persists points and progress.
- Learner sign-in surfaces accumulated points and progress toward a reward milestone.
- Instructor and administrator workflows for creating, editing, reviewing, publishing, and deleting quizzes, plus viewing learner lists and points.
- Seed starter quizzes across grades 1–8 English and Math, Canadian and US History, French, Spanish, ESL/TEFL/LINC, college grammar, basic computer skills, basic IT, and children's animation/anime topics. Aim for three quizzes per topic; keep questions original and fact-checked before publishing.
- Use a simple, accessible, mobile-first visual system and keep the public landing page lightweight.

## Implementation boundaries

- Local development only; no Azure deployment, payment processing, or third-party account integration.
- Treat child privacy as a design constraint: collect only the data needed for learning, do not expose credentials, and keep privileged authoring/reporting controls role-gated in the API.
- Clearly mark demo/local authentication and any unimplemented production controls; do not present client-only access checks as security.
- Keep the data and hosting layers replaceable so deployment cost can be evaluated later.

## Acceptance criteria

- The React app installs and builds with documented local commands.
- Learners can browse and complete a starter quiz, see feedback, and see points/reward progress.
- A guest's first completion is allowed; later guest attempts are blocked with a free-account sign-up path.
- Free-account progress persists across sign-ins in the local development setup.
- Quiz authoring/review/publishing and learner reporting are represented in the app, with backend authorization required for privileged operations.
- Starter content has checked answer keys and is not published as educator-verified unless it has passed review.
- Layout works at desktop, tablet, and phone widths.

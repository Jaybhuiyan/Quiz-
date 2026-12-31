import { useEffect, useMemo, useState } from 'react';
import { starterQuizzes, topicIcons, topicNames } from './quizData';

const PROFILE_KEY = 'brightsteps.profile';
const LEARNERS_KEY = 'brightsteps.learners';
const CREDENTIALS_KEY = 'brightsteps.credentials';
const ATTEMPTS_KEY = 'brightsteps.attempts';
const CUSTOM_KEY = 'brightsteps.customQuizzes';
const HIDDEN_KEY = 'brightsteps.hiddenQuizzes';
const GUEST_KEY = 'brightsteps.guestUsed';
const GIFTS = [500, 1000, 2500];
const QUIZ_DURATION_SECONDS = 30 * 60;
const DEFAULT_LEARNING_LEVEL = 'All levels';
const LEARNING_LEVELS = ['All levels', 'Grades 1–2', 'Grades 3–5', 'Grades 6–8', 'ESL / Adult'];
const RETAKE_ANYTIME_TOPICS = ['Canadian History', 'US History'];

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

function matchesLearningLevel(quiz, level) {
  if (level === DEFAULT_LEARNING_LEVEL || quiz.level === 'All ages') return true;
  if (level === 'ESL / Adult') {
    return quiz.citizenshipPractice === true
      || (['ESL · TEFL · LINC', 'College Grammar'].includes(quiz.topic)
        && ['Beginner', 'Intermediate', 'College prep', 'ESL / Adult'].includes(quiz.level));
  }
  return quiz.level === level;
}

function readStorage(key, fallback) {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? fallback : JSON.parse(stored);
  } catch {
    return fallback;
  }
}

function saveStorage(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

async function derivePasswordHash(password, saltBytes) {
  const key = await window.crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await window.crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: saltBytes, iterations: 310000, hash: 'SHA-256' },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function toBase64(bytes) {
  return window.btoa(String.fromCharCode(...bytes));
}

function fromBase64(value) {
  return Uint8Array.from(window.atob(value), (character) => character.charCodeAt(0));
}

async function createPasswordVerifier(password) {
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const hash = await derivePasswordHash(password, salt);
  return { salt: toBase64(salt), hash: toBase64(hash) };
}

function getNextGift(points) {
  return GIFTS.find((gift) => points < gift) ?? null;
}

function App() {
  const [activePage, setActivePage] = useState('learn');
  const [profile, setProfile] = useState(() => readStorage(PROFILE_KEY, null));
  const [levelFilter, setLevelFilter] = useState(() => readStorage(PROFILE_KEY, null)?.learningLevel ?? DEFAULT_LEARNING_LEVEL);
  const [learners, setLearners] = useState(() => readStorage(LEARNERS_KEY, []));
  const [credentials, setCredentials] = useState(() => readStorage(CREDENTIALS_KEY, []));
  const [attempts, setAttempts] = useState(() => readStorage(ATTEMPTS_KEY, []));
  const [customQuizzes, setCustomQuizzes] = useState(() => readStorage(CUSTOM_KEY, []));
  const [hiddenQuizzes, setHiddenQuizzes] = useState(() => readStorage(HIDDEN_KEY, []));
  const [guestUsed, setGuestUsed] = useState(() => readStorage(GUEST_KEY, false));
  const [topicFilter, setTopicFilter] = useState('All topics');
  const [showAllQuizzes, setShowAllQuizzes] = useState(false);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState('');
  const [activeQuiz, setActiveQuiz] = useState(null);
  const [completedQuiz, setCompletedQuiz] = useState(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState(null);
  const [answered, setAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(QUIZ_DURATION_SECONDS);
  const [questionStartedAt, setQuestionStartedAt] = useState(0);
  const [runScore, setRunScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [notice, setNotice] = useState('');
  const [editingQuiz, setEditingQuiz] = useState(null);

  useEffect(() => saveStorage(PROFILE_KEY, profile), [profile]);
  useEffect(() => saveStorage(LEARNERS_KEY, learners), [learners]);
  useEffect(() => saveStorage(CREDENTIALS_KEY, credentials), [credentials]);
  useEffect(() => saveStorage(ATTEMPTS_KEY, attempts), [attempts]);
  useEffect(() => saveStorage(CUSTOM_KEY, customQuizzes), [customQuizzes]);
  useEffect(() => saveStorage(HIDDEN_KEY, hiddenQuizzes), [hiddenQuizzes]);
  useEffect(() => saveStorage(GUEST_KEY, guestUsed), [guestUsed]);

  useEffect(() => {
    if (!activeQuiz || answered || secondsLeft <= 0) return undefined;
    const timer = window.setTimeout(() => setSecondsLeft((remaining) => remaining - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [activeQuiz, answered, secondsLeft]);

  const quizzes = useMemo(() => {
    const replacements = new Map(customQuizzes.map((item) => [item.id, item]));
    const seeded = starterQuizzes
      .filter((item) => !hiddenQuizzes.includes(item.id))
      .map((item) => replacements.get(item.id) ?? item);
    const newQuizzes = customQuizzes.filter((item) => !starterQuizzes.some((seed) => seed.id === item.id));
    return [...seeded, ...newQuizzes].filter((item) => !hiddenQuizzes.includes(item.id));
  }, [customQuizzes, hiddenQuizzes]);

  const matchingQuizzes = useMemo(() => {
    const searchTerm = search.trim().toLowerCase();
    return quizzes.filter((item) => {
      const matchesTopic = topicFilter === 'All topics' || item.topic === topicFilter;
      const matchesLevel = matchesLearningLevel(item, levelFilter);
      const matchesSearch = !searchTerm || `${item.title} ${item.topic} ${item.summary}`.toLowerCase().includes(searchTerm);
      return matchesTopic && matchesLevel && matchesSearch && item.isPublished !== false;
    });
  }, [levelFilter, quizzes, search, topicFilter]);
  const visibleQuizzes = showAllQuizzes ? matchingQuizzes : matchingQuizzes.slice(0, 6);

  const points = profile?.points ?? 0;
  const nextGift = getNextGift(points);
  const progressPercent = nextGift === null ? 100 : Math.min(100, Math.round((points / nextGift) * 100));

  function showNotice(message) {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 3500);
  }

  function startQuiz(item) {
    if (!profile && guestUsed && !RETAKE_ANYTIME_TOPICS.includes(item.topic)) {
      setModal('account');
      showNotice('Your guest quiz is complete. Create a free profile to keep learning.');
      return;
    }
    setActiveQuiz(item);
    setCompletedQuiz(null);
    setQuestionIndex(0);
    setSelectedChoice(null);
    setAnswered(false);
    setSecondsLeft(item.secondsPerQuestion ?? item.durationSeconds ?? QUIZ_DURATION_SECONDS);
    setQuestionStartedAt(Date.now());
    setRunScore(0);
    setCorrectCount(0);
  }

  function submitAnswer() {
    if (selectedChoice === null || answered || secondsLeft === 0) return;
    const correct = selectedChoice === activeQuiz.questions[questionIndex].answer;
    setWasCorrect(correct);
    setAnswered(true);
    if (correct) {
      const timeBonus = activeQuiz.secondsPerQuestion
        ? Math.floor((secondsLeft / activeQuiz.secondsPerQuestion) * 90)
        : Math.max(0, 30 - Math.floor((Date.now() - questionStartedAt) / 1000)) * 3;
      setRunScore((score) => score + 100 + timeBonus);
      setCorrectCount((count) => count + 1);
    }
  }

  function finishQuiz() {
    const result = {
      quizId: activeQuiz.id,
      title: activeQuiz.title,
      learner: profile?.name ?? 'Guest',
      learnerId: profile?.id ?? 'guest',
      score: runScore,
      totalQuestions: activeQuiz.questions.length,
      correctAnswers: correctCount,
      finishedAt: new Date().toISOString(),
    };
    setCompletedQuiz(result);
    setAttempts((current) => [result, ...current]);

    if (profile) {
      setLearners((current) => current.map((learner) => (
        learner.id === profile.id
          ? { ...learner, points: learner.points + runScore, quizzesCompleted: (learner.quizzesCompleted ?? 0) + 1 }
          : learner
      )));
      setProfile((current) => ({ ...current, points: current.points + runScore }));
    } else {
      setGuestUsed(true);
    }
    setActiveQuiz(null);
    setModal('result');
  }

  function continueQuiz() {
    if (secondsLeft === 0 && !activeQuiz.secondsPerQuestion) {
      finishQuiz();
      return;
    }
    if (questionIndex < activeQuiz.questions.length - 1) {
      setQuestionIndex((index) => index + 1);
      setSelectedChoice(null);
      setAnswered(false);
      if (activeQuiz.secondsPerQuestion) setSecondsLeft(activeQuiz.secondsPerQuestion);
      setQuestionStartedAt(Date.now());
      return;
    }

    finishQuiz();
  }

  function updateLearningLevel(level) {
    setLevelFilter(level);
    setShowAllQuizzes(false);
    if (profile) {
      setProfile((current) => ({ ...current, learningLevel: level }));
      setLearners((current) => current.map((learner) => (
        learner.id === profile.id ? { ...learner, learningLevel: level } : learner
      )));
    }
  }

  async function createProfile(name, email, password, learningLevel) {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      showNotice('Choose a name with at least two characters.');
      return false;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      showNotice('Enter a valid email address.');
      return false;
    }
    if (password.length < 8) {
      showNotice('Use a password with at least 8 characters.');
      return false;
    }
    if (learners.some((learner) => learner.email === cleanEmail)) {
      showNotice('An account already uses that email. Sign in instead.');
      return false;
    }

    const learner = { id: crypto.randomUUID(), name: cleanName, email: cleanEmail, learningLevel, points: 0, quizzesCompleted: 0 };
    const verifier = await createPasswordVerifier(password);
    setLearners((current) => [learner, ...current]);
    setCredentials((current) => [{ learnerId: learner.id, email: cleanEmail, ...verifier }, ...current]);
    setProfile(learner);
    setLevelFilter(learningLevel);
    setModal('');
    showNotice(`Your local preview account is ready, ${cleanName}!`);
    return true;
  }

  async function signInWithEmail(email, password) {
    const cleanEmail = email.trim().toLowerCase();
    const credential = credentials.find((item) => item.email === cleanEmail);
    if (!credential) {
      showNotice('We couldn’t find an account with that email. Check it or create a free account.');
      return false;
    }
    const hash = await derivePasswordHash(password, fromBase64(credential.salt));
    if (toBase64(hash) !== credential.hash) {
      showNotice('That password doesn’t match this local preview account.');
      return false;
    }
    const learner = learners.find((item) => item.id === credential.learnerId);
    if (!learner) {
      showNotice('This local account is missing its learner profile. Create a new profile to continue.');
      return false;
    }
    setProfile(learner);
    setLevelFilter(learner.learningLevel ?? DEFAULT_LEARNING_LEVEL);
    setModal('');
    showNotice(`Welcome back, ${learner.name}!`);
    return true;
  }

  function chooseTopic(topic) {
    setTopicFilter(topic);
    setShowAllQuizzes(false);
  }

  function explainProviderPreview(provider) {
    showNotice(`${provider} sign-in needs OAuth setup and a connected server. Use email and password in this preview.`);
  }

  function signOut() {
    setProfile(null);
    setLevelFilter(DEFAULT_LEARNING_LEVEL);
    setActivePage('learn');
    showNotice('You are signed out. Your guest quiz is still available if unused.');
  }

  function removeQuiz(id) {
    if (!window.confirm('Remove this quiz from the local preview?')) return;
    setHiddenQuizzes((current) => [...new Set([...current, id])]);
    setCustomQuizzes((current) => current.filter((item) => item.id !== id));
  }

  function saveQuiz(quizDraft) {
    const saved = {
      ...quizDraft,
      isPublished: false,
      reviewed: false,
      updatedAt: new Date().toISOString(),
    };
    setCustomQuizzes((current) => {
      const without = current.filter((item) => item.id !== saved.id);
      return [saved, ...without];
    });
    setHiddenQuizzes((current) => current.filter((id) => id !== saved.id));
    setEditingQuiz(null);
    showNotice('Saved as a draft. Review the answers before publishing.');
  }

  function reviewAndPublish(item) {
    const reviewed = { ...item, reviewed: true, isPublished: true };
    setCustomQuizzes((current) => [reviewed, ...current.filter((quizItem) => quizItem.id !== item.id)]);
    showNotice('Quiz marked reviewed and published in this local preview.');
  }

  function beginEdit(item) {
    setEditingQuiz(item);
    setActivePage('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function closeQuiz() {
    setActiveQuiz(null);
    setCompletedQuiz(null);
    setModal('');
  }

  const currentQuestion = activeQuiz?.questions[questionIndex];

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#top" onClick={() => setActivePage('learn')} aria-label="LTE Learn-to-Earn home">
          <span className="brand-mark" aria-hidden="true">LTE</span>
          <span className="brand-name">Learn-to-Earn</span>
          <span className="brand-bulb" aria-hidden="true">💡</span>
        </a>
        <nav className="main-nav" aria-label="Main navigation">
          <button className={activePage === 'learn' ? 'nav-link active' : 'nav-link'} onClick={() => setActivePage('learn')}>Explore</button>
          <button className={activePage === 'studio' ? 'nav-link active' : 'nav-link'} onClick={() => { setEditingQuiz(null); setActivePage('studio'); }}>Teacher studio</button>
          <button className={activePage === 'learners' ? 'nav-link active' : 'nav-link'} onClick={() => setActivePage('learners')}>Learners</button>
        </nav>
        <div className="header-account">
          {profile ? (
            <>
              <span className="avatar">{profile.name.slice(0, 1).toUpperCase()}</span>
              <span className="account-name">{profile.name}</span>
              <button className="text-button" onClick={signOut}>Sign out</button>
            </>
          ) : (
            <button className="button button-outline button-small" onClick={() => setModal('account')}>Sign in</button>
          )}
        </div>
      </header>

      <main id="top">
        {activePage === 'learn' && (
          <>
            <section className="hero">
              <div className="hero-copy">
                <p className="eyebrow"><span className="eyebrow-dot" /> YOUR NEXT LITTLE REWARD</p>
                <h1>You are closer<br /><span>to your gift!</span></h1>
                <p className="hero-description">Complete a quiz, collect points, and get one step closer to your next surprise.</p>
                <div className="hero-actions">
                  <a className="button button-primary" href="#quiz-library"><span aria-hidden="true">🎁</span> COMPLETE A QUIZ <span aria-hidden="true">→</span></a>
                  {!profile && <button className="button button-soft" onClick={() => setModal('account')}>Join for free</button>}
                </div>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="hero-sparkle sparkle-one">✦</div>
                <div className="hero-mascot"><span>🎁</span><b>✦</b></div>
                <div className="hero-sticker sticker-one">🌈</div>
                <div className="hero-sticker sticker-two">⭐</div>
                <div className="hero-caption">COMPLETE A QUIZ<br />unwrap a little joy!</div>
              </div>
            </section>

            <section className="progress-wrap" aria-label="Your learning progress">
              <div className={`progress-card${profile ? ' has-reward' : ''}`}>
                <div className="progress-icon">✦</div>
                <div className="progress-copy">
                  <p className="eyebrow">{profile ? 'YOUR LITTLE WINS ADD UP' : 'ONE QUIZ AT A TIME'}</p>
                  <h2>{profile ? `${points.toLocaleString()} points` : 'Play as a guest or join for free'}</h2>
                  <p>{profile ? (nextGift === null ? 'You’ve reached every reward milestone!' : `You're ${(nextGift - points).toLocaleString()} points away from your next reward.`) : (guestUsed ? 'You’ve used your guest quiz. Make a free profile to unlock more and save your points.' : 'Try one quiz as a guest, or make a free profile to unlock the library and save your points.')}</p>
                  {profile && <>
                    <div className="progress-track" role="progressbar" aria-label="Progress toward your next reward" aria-valuenow={progressPercent} aria-valuemin="0" aria-valuemax="100">
                      <span style={{ width: `${progressPercent}%` }} />
                    </div>
                    <div className="progress-labels"><span>0 pts</span><span>{nextGift === null ? 'All milestones reached' : `${nextGift.toLocaleString()} pts · next reward`}</span></div>
                  </>}
                </div>
                {profile && <div className="reward-badge"><span aria-hidden="true">🎁</span><strong>{nextGift?.toLocaleString() ?? 'All'}</strong><small>{nextGift === null ? 'rewards' : 'points'}</small></div>}
              </div>
            </section>

            <section className="content-section" id="quiz-library">
              <div className="section-heading">
                <div><p className="eyebrow">YOUR CURIOSITY, YOUR WAY</p><h2>What sounds fun today?</h2></div>
                <div className="quiz-tools">
                  <label className="level-filter"><span>Level</span><select aria-label="Filter quizzes by learning level" value={levelFilter} onChange={(event) => updateLearningLevel(event.target.value)}>{LEARNING_LEVELS.map((level) => <option key={level}>{level}</option>)}</select></label>
                  <div className="quiz-search"><span aria-hidden="true">⌕</span><input aria-label="Search quizzes" placeholder="Search quizzes..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
                </div>
              </div>
              <div className="library-layout">
                <aside className="topic-sidebar" aria-label="Browse quiz topics">
                  <div className="sidebar-heading"><span>🌟</span><strong>Pick a subject</strong></div>
                  <button className={`topic-row topic-all${topicFilter === 'All topics' ? ' selected' : ''}`} onClick={() => chooseTopic('All topics')} aria-pressed={topicFilter === 'All topics'}>
                    <span className="topic-icon">✨</span><span>All topics</span><span className="topic-count">{quizzes.length}</span>
                  </button>
                  {topicNames.map((topic, index) => (
                    <button
                      key={topic}
                      className={`topic-row${topicFilter === topic ? ' selected' : ''}`}
                      style={{ '--topic-tint': `var(--topic-${index})` }}
                      onClick={() => chooseTopic(topic)}
                      aria-pressed={topicFilter === topic}
                    >
                      <span className="topic-icon">{topicIcons[topic]}</span><span>{topic}</span><span className="topic-count">{quizzes.filter((item) => item.topic === topic).length}</span>
                    </button>
                  ))}
                </aside>
                <div className="quiz-results">
                  <div className="results-heading">
                    <div><h3>{topicFilter === 'All topics' ? 'A few favorites to start' : topicFilter}</h3><p>{matchingQuizzes.length} fun {matchingQuizzes.length === 1 ? 'quiz' : 'quizzes'} ready to play</p></div>
                    {topicFilter !== 'All topics' && <button className="text-button clear-filter" onClick={() => chooseTopic('All topics')}>All topics</button>}
                  </div>
                  <div className="quiz-grid">
                    {visibleQuizzes.map((item, index) => (
                      <article className={`quiz-card color-${index % 4}`} key={item.id}>
                        <div className="quiz-card-top"><span className="quiz-icon">{topicIcons[item.topic] ?? '✦'}</span><span className="question-count">{item.questions.length} questions</span></div>
                        <p className="quiz-topic">{item.topic}</p>
                        <h3>{item.title}</h3>
                        <p className="quiz-summary">{item.summary}</p>
                        <div className="quiz-card-bottom"><span className="grade-pill">{item.level}</span><button className="play-button" onClick={() => startQuiz(item)} aria-label={`Play ${item.title}`}>Play <span aria-hidden="true">↗</span></button></div>
                      </article>
                    ))}
                  </div>
                  {matchingQuizzes.length === 0 && <div className="empty-state"><span>🔎</span><h3>No quizzes found</h3><p>Try another search, subject, or learning level.</p></div>}
                  {matchingQuizzes.length > 6 && <button className="show-more-button" onClick={() => setShowAllQuizzes((value) => !value)}>{showAllQuizzes ? 'Show fewer quizzes' : `Show all ${matchingQuizzes.length} quizzes`} <span aria-hidden="true">{showAllQuizzes ? '↑' : '↓'}</span></button>}
                </div>
              </div>
            </section>
          </>
        )}

        {activePage === 'studio' && (
          <TeacherStudio
            quizzes={quizzes}
            customQuizzes={customQuizzes}
            editingQuiz={editingQuiz}
            onEdit={beginEdit}
            onDelete={removeQuiz}
            onPublish={reviewAndPublish}
            onSave={saveQuiz}
            onCancelEdit={() => setEditingQuiz(null)}
          />
        )}

        {activePage === 'learners' && <LearnerDashboard learners={learners} attempts={attempts} />}
      </main>

      <footer className="site-footer">
        <a className="brand footer-brand" href="#top" onClick={() => setActivePage('learn')} aria-label="LTE Learn-to-Earn home"><span className="brand-mark">LTE</span><span className="brand-name">Learn-to-Earn</span><span className="brand-bulb" aria-hidden="true">💡</span></a>
        <p>Learning should feel like a little adventure.</p>
        <span className="footer-note">Local preview · Progress is saved on this device</span>
      </footer>

      {notice && <div className="toast" role="status">{notice}</div>}

      {activeQuiz && currentQuestion && (
        <div className="modal-backdrop" role="presentation">
          <section className="quiz-modal" role="dialog" aria-modal="true" aria-labelledby="question-title">
            <div className="quiz-modal-header"><span className="quiz-topic">{activeQuiz.topic}</span><button className="icon-button" onClick={closeQuiz} aria-label="Close quiz">×</button></div>
            <div className="quiz-progress-line"><span style={{ width: `${((questionIndex + 1) / activeQuiz.questions.length) * 100}%` }} /></div>
            <div className="question-meta"><span>QUESTION {questionIndex + 1} OF {activeQuiz.questions.length}</span><span className={`timer${secondsLeft <= (activeQuiz.secondsPerQuestion ?? 60) ? ' urgent' : ''}`}>◷ {activeQuiz.secondsPerQuestion ? `${secondsLeft}s · this question` : `${formatTime(secondsLeft)} · quiz time`}</span></div>
            {(activeQuiz.readingPassage || activeQuiz.sourceLinks?.length > 0) && <section className="reading-passage" aria-label={activeQuiz.readingPassage ? 'Reading passage and sources' : 'Learning sources'}>
              <h3>{activeQuiz.readingPassage ? 'Read this first' : 'Learning sources'}</h3>
              {activeQuiz.readingPassage && <p>{activeQuiz.readingPassage}</p>}
              {activeQuiz.citizenshipPractice && <p className="practice-note">Original practice based on the official guide—not an official test. Canada.ca’s citizenship test has 20 questions and a 45-minute limit.</p>}
              {activeQuiz.sourceLinks?.map((source) => <a href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.label} ↗</a>)}
              {activeQuiz.sourceUrl && <a href={activeQuiz.sourceUrl} target="_blank" rel="noreferrer">{activeQuiz.sourceLabel ?? 'Open the study source'} ↗</a>}
            </section>}
            <h2 id="question-title">{currentQuestion.prompt}</h2>
            <div className="answer-list">
              {currentQuestion.choices.map((choice, index) => (
                <button
                  key={choice}
                  className={`answer-option answer-option-${index % 5}${selectedChoice === index ? ' selected' : ''}${answered && index === currentQuestion.answer ? ' correct' : ''}${answered && selectedChoice === index && !wasCorrect ? ' incorrect' : ''}`}
                  onClick={() => !answered && secondsLeft > 0 && setSelectedChoice(index)}
                  disabled={answered || secondsLeft === 0}
                >
                  <span className="answer-letter">{String.fromCharCode(65 + index)}</span>{choice}
                </button>
              ))}
            </div>
            {answered && <div className={wasCorrect ? 'answer-feedback right' : 'answer-feedback wrong'}><strong>{wasCorrect ? <><span className="feedback-celebration" aria-hidden="true">🌟🎉</span> You got it!</> : 'Good try!'}</strong><span>{currentQuestion.explanation}</span></div>}
            {!answered && secondsLeft === 0 && <div className="answer-feedback wrong"><strong>Time’s up!</strong><span>{activeQuiz.secondsPerQuestion ? 'Take a breath, then continue to the next question.' : 'Your quiz time is over. You can finish and see your score.'}</span></div>}
            <div className="quiz-modal-footer"><span>{RETAKE_ANYTIME_TOPICS.includes(activeQuiz.topic) ? '↻ Retake anytime. Your latest score is saved on this device.' : '✦ Correct answers earn points. Quick thinking earns a little extra.'}</span>{answered || secondsLeft === 0 ? <button className="button button-primary" onClick={continueQuiz}>{secondsLeft === 0 && !activeQuiz.secondsPerQuestion ? 'Finish quiz' : questionIndex === activeQuiz.questions.length - 1 ? 'See my score' : 'Next question'} <span aria-hidden="true">→</span></button> : <button className="button button-primary" onClick={submitAnswer} disabled={selectedChoice === null}>Check answer <span aria-hidden="true">→</span></button>}</div>
          </section>
        </div>
      )}

      {modal === 'account' && <ProfileModal learners={learners} onClose={() => setModal('')} onCreate={createProfile} onSignIn={signInWithEmail} onProviderClick={explainProviderPreview} />}
      {modal === 'result' && completedQuiz && <ResultModal result={completedQuiz} onClose={closeQuiz} onCreateProfile={() => { setModal('account'); setCompletedQuiz(null); }} />}
    </div>
  );
}

function ProfileModal({ learners, onClose, onCreate, onSignIn, onProviderClick }) {
  const [mode, setMode] = useState(learners.length > 0 ? 'signin' : 'signup');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [learningLevel, setLearningLevel] = useState(DEFAULT_LEARNING_LEVEL);
  const [errorMessage, setErrorMessage] = useState('');
  const isSignup = mode === 'signup';

  async function submit(event) {
    event.preventDefault();
    setErrorMessage('');
    if (isSignup && password !== confirmPassword) {
      setErrorMessage('Those passwords don’t match yet.');
      return;
    }

    try {
      const succeeded = isSignup
        ? await onCreate(name, email, password, learningLevel)
        : await onSignIn(email, password);
      if (succeeded) {
        setPassword('');
        setConfirmPassword('');
      }
    } catch {
      setErrorMessage('We couldn’t complete that in this browser. Please try again.');
    }
  }

  function chooseProvider(provider) {
    setErrorMessage(`${provider} sign-in isn’t connected in this preview. Use email and password here.`);
    onProviderClick(provider);
  }

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close">×</button>
        <div className="account-illustration">✦</div>
        <p className="eyebrow">YOUR LTE LEARN-TO-EARN PROFILE</p>
        <h2 id="account-title">{isSignup ? 'Let’s get you started!' : 'Welcome back!'}</h2>
        <p className="modal-description">{isSignup ? 'Create a free profile to save points and open every quiz.' : 'Sign in to pick up where you left off.'}</p>
        <div className="auth-tabs" role="tablist" aria-label="Account options">
          <button type="button" role="tab" aria-selected={isSignup} className={isSignup ? 'auth-tab selected' : 'auth-tab'} onClick={() => { setMode('signup'); setErrorMessage(''); }}>Create account</button>
          <button type="button" role="tab" aria-selected={!isSignup} className={!isSignup ? 'auth-tab selected' : 'auth-tab'} onClick={() => { setMode('signin'); setErrorMessage(''); }}>Sign in</button>
        </div>
        <div className="social-login" aria-label="Sign in with a social account">
          <p>Continue with</p>
          <div className="social-grid">
            {[
              ['Google / Gmail', 'G', 'google'],
              ['Facebook', 'f', 'facebook'],
              ['Snapchat', '👻', 'snapchat'],
              ['X', '𝕏', 'x'],
            ].map(([label, icon, provider]) => (
              <button type="button" className={`social-button social-${provider}`} key={provider} onClick={() => chooseProvider(label)}>
                <span aria-hidden="true">{icon}</span>{label}
              </button>
            ))}
          </div>
        </div>
        <div className="form-divider"><span>or use email</span></div>
        <form onSubmit={submit}>
          {isSignup && <>
            <label className="field-label" htmlFor="learner-name">Name or nickname</label>
            <input id="learner-name" className="field-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="What should we call you?" maxLength="32" autoComplete="nickname" required />
            <label className="field-label" htmlFor="learner-level">Learning level <span>(optional)</span></label>
            <select id="learner-level" className="field-input" value={learningLevel} onChange={(event) => setLearningLevel(event.target.value)}>{LEARNING_LEVELS.map((level) => <option key={level}>{level}</option>)}</select>
            <p className="field-help">Choose a grade band for age-appropriate suggestions. No birth date is collected.</p>
          </>}
          <label className="field-label" htmlFor="learner-email">Email address</label>
          <input id="learner-email" className="field-input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" maxLength="254" required />
          <label className="field-label" htmlFor="learner-password">Password</label>
          <input id="learner-password" className="field-input" type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={isSignup ? 'At least 8 characters' : 'Your password'} autoComplete={isSignup ? 'new-password' : 'current-password'} minLength="8" maxLength="128" required />
          {isSignup && <>
            <label className="field-label" htmlFor="learner-confirm-password">Confirm password</label>
            <input id="learner-confirm-password" className="field-input" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Type your password again" autoComplete="new-password" minLength="8" maxLength="128" required />
          </>}
          {errorMessage && <p className="auth-error" role="alert">{errorMessage}</p>}
          <button className="button button-primary modal-submit" type="submit">{isSignup ? 'Create free account' : 'Sign in'} <span aria-hidden="true">→</span></button>
        </form>
        <p className="privacy-note">Preview only: accounts and progress stay in this browser. Don’t use a real password or a child’s personal email here. Grade band is optional; no birth date is collected. Social sign-in needs secure provider setup before launch.</p>
      </section>
    </div>
  );
}

function ResultModal({ result, onClose, onCreateProfile }) {
  return (
    <div className="modal-backdrop" role="presentation">
      <section className="result-modal" role="dialog" aria-modal="true" aria-labelledby="result-title">
        <div className="result-confetti">✦</div><p className="eyebrow">QUIZ COMPLETE</p>
        <h2 id="result-title">Look at you go!</h2><p className="modal-description">{result.title}</p>
        <div className="result-score"><strong>+{result.score}</strong><span>points earned</span></div>
        <p className="result-message">{result.correctAnswers} of {result.totalQuestions} correct. Your latest score is saved on this device. Ready for another adventure?</p>
        {result.learner === 'Guest' && <button className="button button-primary modal-submit" onClick={onCreateProfile}>Save progress with a free profile →</button>}
        <button className={result.learner === 'Guest' ? 'text-button' : 'button button-primary modal-submit'} onClick={onClose}>{result.learner === 'Guest' ? 'Keep exploring' : 'Back to quizzes'} <span aria-hidden="true">→</span></button>
      </section>
    </div>
  );
}

function TeacherStudio({ quizzes, customQuizzes, editingQuiz, onEdit, onDelete, onPublish, onSave, onCancelEdit }) {
  const blankQuestion = () => ({ prompt: '', choices: ['', '', '', ''], answer: 0, explanation: '' });
  const [title, setTitle] = useState(editingQuiz?.title ?? '');
  const [topic, setTopic] = useState(editingQuiz?.topic ?? topicNames[0]);
  const [level, setLevel] = useState(editingQuiz?.level ?? 'All ages');
  const [summary, setSummary] = useState(editingQuiz?.summary ?? '');
  const [questions, setQuestions] = useState(() => editingQuiz?.questions?.map((item) => ({
    ...item, choices: [...item.choices],
  })) ?? [blankQuestion()]);

  useEffect(() => {
    setTitle(editingQuiz?.title ?? '');
    setTopic(editingQuiz?.topic ?? topicNames[0]);
    setLevel(editingQuiz?.level ?? 'All ages');
    setSummary(editingQuiz?.summary ?? '');
    setQuestions(editingQuiz?.questions?.map((item) => ({
      ...item, choices: [...item.choices],
    })) ?? [blankQuestion()]);
  }, [editingQuiz]);

  function updateQuestion(questionIndex, key, value) {
    setQuestions((current) => current.map((item, index) => (
      index === questionIndex ? { ...item, [key]: value } : item
    )));
  }

  function updateChoice(questionIndex, choiceIndex, value) {
    setQuestions((current) => current.map((item, index) => (
      index === questionIndex
        ? { ...item, choices: item.choices.map((choice, optionIndex) => optionIndex === choiceIndex ? value : choice) }
        : item
    )));
  }

  function submit(event) {
    event.preventDefault();
    const savedQuestions = questions.map((item) => ({
      ...item,
      prompt: item.prompt.trim(),
      choices: item.choices.map((choice) => choice.trim()),
      answer: Number(item.answer),
      explanation: item.explanation?.trim() || 'Review this answer and add a clear explanation before publishing.',
    }));
    if (savedQuestions.some((item) => !item.prompt || item.choices.some((choice) => !choice))) return;
    const item = {
      ...(editingQuiz ?? {}),
      id: editingQuiz?.id ?? `teacher-${crypto.randomUUID()}`,
      topic,
      title: title.trim(),
      level: level.trim() || 'All ages',
      summary: summary.trim(),
      questions: savedQuestions,
      isPublished: false,
      reviewed: false,
    };
    onSave(item);
    setTitle(''); setSummary(''); setQuestions([blankQuestion()]);
  }

  const customIds = new Set(customQuizzes.map((item) => item.id));

  return (
    <section className="studio-page">
      <div className="studio-heading"><div><p className="eyebrow">FOR THE GROWN-UPS WHO TEACH</p><h1>Teacher studio <span>✦</span></h1><p>Create a quiz, check every answer, then publish it for learners.</p></div><div className="studio-badge">Local preview</div></div>
      <div className="studio-warning"><span>ⓘ</span><p>This studio saves to this browser only. Its role controls are not security boundaries; the ASP.NET API separately enforces privileged actions. Use sample information only.</p></div>
      <div className="studio-layout">
        <form className="editor-card" onSubmit={submit}>
          <div className="editor-title"><span className="editor-icon">✎</span><div><h2>{editingQuiz ? 'Edit quiz draft' : 'Create a quiz'}</h2><p>Add up to 20 questions, then review every answer before publishing.</p></div></div>
          <label className="field-label" htmlFor="quiz-title">Quiz title</label><input id="quiz-title" className="field-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Fractions in the Garden" maxLength="80" required />
          <div className="field-row"><div><label className="field-label" htmlFor="quiz-topic">Topic</label><select id="quiz-topic" className="field-input" value={topic} onChange={(event) => setTopic(event.target.value)}>{topicNames.map((name) => <option key={name}>{name}</option>)}</select></div><div><label className="field-label" htmlFor="quiz-level">Level</label><input id="quiz-level" className="field-input" value={level} onChange={(event) => setLevel(event.target.value)} maxLength="32" /></div></div>
          <label className="field-label" htmlFor="quiz-summary">Short description</label><input id="quiz-summary" className="field-input" value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="What will learners explore?" maxLength="120" required />
          {questions.map((question, questionIndex) => (
            <fieldset className="question-editor" key={questionIndex}>
              <legend className="question-legend"><span>Question {questionIndex + 1}</span>{questions.length > 1 && <button type="button" className="mini-action delete-action" onClick={() => setQuestions((current) => current.filter((_, index) => index !== questionIndex))} aria-label={`Remove question ${questionIndex + 1}`}>×</button>}</legend>
              <label className="field-label" htmlFor={`quiz-question-${questionIndex}`}>Question prompt</label>
              <textarea id={`quiz-question-${questionIndex}`} className="field-input field-textarea" value={question.prompt} onChange={(event) => updateQuestion(questionIndex, 'prompt', event.target.value)} placeholder="Write one clear question" maxLength="240" required />
              <label className="field-label" htmlFor={`quiz-explanation-${questionIndex}`}>Answer explanation</label>
              <textarea id={`quiz-explanation-${questionIndex}`} className="field-input field-textarea explanation-input" value={question.explanation ?? ''} onChange={(event) => updateQuestion(questionIndex, 'explanation', event.target.value)} placeholder="Explain why the selected answer is correct" maxLength="240" required />
              <fieldset className="answer-editor"><legend className="field-label">Answer choices <span>· choose the correct one</span></legend>{question.choices.map((choice, choiceIndex) => <label className={`choice-input${Number(question.answer) === choiceIndex ? ' chosen' : ''}`} key={choiceIndex}><input type="radio" name={`correct-answer-${questionIndex}`} checked={Number(question.answer) === choiceIndex} onChange={() => updateQuestion(questionIndex, 'answer', choiceIndex)} aria-label={`Mark choice ${choiceIndex + 1} correct for question ${questionIndex + 1}`} /><span>{String.fromCharCode(65 + choiceIndex)}</span><input className="field-input" value={choice} onChange={(event) => updateChoice(questionIndex, choiceIndex, event.target.value)} placeholder={`Choice ${choiceIndex + 1}`} maxLength="100" required /></label>)}</fieldset>
            </fieldset>
          ))}
          {questions.length < 20 && <button type="button" className="add-question-button" onClick={() => setQuestions((current) => [...current, blankQuestion()])}>＋ Add another question</button>}
          <div className="editor-actions"><button type="submit" className="button button-primary">{editingQuiz ? 'Save changes' : 'Save as draft'} <span aria-hidden="true">→</span></button>{editingQuiz && <button type="button" className="button button-outline" onClick={onCancelEdit}>Cancel</button>}</div>
        </form>
        <div className="manage-card"><div className="manage-heading"><div><p className="eyebrow">YOUR LIBRARY</p><h2>Review & manage</h2></div><span className="manage-count">{quizzes.length}</span></div>
          <div className="manage-list">{quizzes.map((item) => {
            const isCustom = customIds.has(item.id);
            const isPublished = item.isPublished !== false;
            return <article className="manage-item" key={item.id}><span className="manage-item-icon">{topicIcons[item.topic] ?? '✦'}</span><div className="manage-item-copy"><strong>{item.title}</strong><small>{item.topic} · {isCustom ? (isPublished ? 'Published' : 'Draft · needs review') : 'Starter quiz · reviewed'}</small></div><div className="manage-item-actions"><button className="mini-action" onClick={() => onEdit(item)} aria-label={`Edit ${item.title}`}>Edit</button>{isCustom && !isPublished && <button className="mini-action publish-action" onClick={() => onPublish(item)}>Review</button>}<button className="mini-action delete-action" onClick={() => onDelete(item.id)} aria-label={`Delete ${item.title}`}>×</button></div></article>;
          })}</div>
        </div>
      </div>
    </section>
  );
}

function LearnerDashboard({ learners, attempts }) {
  return (
    <section className="learners-page">
      <div className="studio-heading"><div><p className="eyebrow">CELEBRATE EVERY LITTLE WIN</p><h1>Learner progress <span>✦</span></h1><p>See who’s learning and the points they’ve earned in this local preview.</p></div><div className="studio-badge">Local preview</div></div>
      <div className="studio-warning"><span>ⓘ</span><p>These are profiles created in this browser only. Real instructor/admin access needs a secured ASP.NET account system before launch.</p></div>
      {learners.length === 0 ? <div className="empty-state"><span>🌱</span><h3>Your learner list is growing</h3><p>Create a free learner profile to see it here.</p></div> : <div className="learner-table-wrap"><table className="learner-table"><thead><tr><th>Learner</th><th>Quizzes completed</th><th>Points earned</th><th>Next reward</th></tr></thead><tbody>{learners.map((learner) => { const next = getNextGift(learner.points); return <tr key={learner.id}><td><span className="table-avatar">{learner.name.slice(0, 1).toUpperCase()}</span>{learner.name}</td><td>{learner.quizzesCompleted ?? 0}</td><td><strong>{learner.points.toLocaleString()}</strong></td><td>{next === null ? 'All milestones reached' : `${(next - learner.points).toLocaleString()} pts to go`}</td></tr>; })}</tbody></table></div>}
      <div className="recent-attempts"><div className="manage-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Quiz completions</h2></div><span className="manage-count">{attempts.length}</span></div>{attempts.length === 0 ? <p className="muted-copy">Completed quizzes will appear here.</p> : attempts.slice(0, 8).map((attempt, index) => <div className="attempt-row" key={`${attempt.quizId}-${attempt.finishedAt}-${index}`}><span className="attempt-check">✓</span><span><strong>{attempt.learner}</strong><small>{attempt.title} · {attempt.correctAnswers}/{attempt.totalQuestions} correct</small></span><b>+{attempt.score} pts</b></div>)}</div>
    </section>
  );
}

export default App;

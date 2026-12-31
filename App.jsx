import { useEffect, useMemo, useState } from 'react';
import { starterQuizzes, topicIcons, topicNames } from './quizData';

const PROFILE_KEY = 'brightsteps.profile';
const LEARNERS_KEY = 'brightsteps.learners';
const ATTEMPTS_KEY = 'brightsteps.attempts';
const CUSTOM_KEY = 'brightsteps.customQuizzes';
const HIDDEN_KEY = 'brightsteps.hiddenQuizzes';
const GUEST_KEY = 'brightsteps.guestUsed';
const GIFTS = [500, 1000, 2500];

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

function getNextGift(points) {
  return GIFTS.find((gift) => points < gift) ?? null;
}

function App() {
  const [activePage, setActivePage] = useState('learn');
  const [profile, setProfile] = useState(() => readStorage(PROFILE_KEY, null));
  const [learners, setLearners] = useState(() => readStorage(LEARNERS_KEY, []));
  const [attempts, setAttempts] = useState(() => readStorage(ATTEMPTS_KEY, []));
  const [customQuizzes, setCustomQuizzes] = useState(() => readStorage(CUSTOM_KEY, []));
  const [hiddenQuizzes, setHiddenQuizzes] = useState(() => readStorage(HIDDEN_KEY, []));
  const [guestUsed, setGuestUsed] = useState(() => readStorage(GUEST_KEY, false));
  const [topicFilter, setTopicFilter] = useState('All topics');
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState('');
  const [activeQuiz, setActiveQuiz] = useState(null);
  const [completedQuiz, setCompletedQuiz] = useState(null);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [selectedChoice, setSelectedChoice] = useState(null);
  const [answered, setAnswered] = useState(false);
  const [wasCorrect, setWasCorrect] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(20);
  const [runScore, setRunScore] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [notice, setNotice] = useState('');
  const [editingQuiz, setEditingQuiz] = useState(null);

  useEffect(() => saveStorage(PROFILE_KEY, profile), [profile]);
  useEffect(() => saveStorage(LEARNERS_KEY, learners), [learners]);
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

  const visibleQuizzes = useMemo(() => {
    const searchTerm = search.trim().toLowerCase();
    return quizzes.filter((item) => {
      const matchesTopic = topicFilter === 'All topics' || item.topic === topicFilter;
      const matchesSearch = !searchTerm || `${item.title} ${item.topic} ${item.summary}`.toLowerCase().includes(searchTerm);
      return matchesTopic && matchesSearch && item.isPublished !== false;
    });
  }, [quizzes, search, topicFilter]);

  const points = profile?.points ?? 0;
  const nextGift = getNextGift(points);
  const progressPercent = nextGift === null ? 100 : Math.min(100, Math.round((points / nextGift) * 100));

  function showNotice(message) {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 3500);
  }

  function startQuiz(item) {
    if (!profile && guestUsed) {
      setModal('account');
      showNotice('Your guest quiz is complete. Create a free profile to keep learning.');
      return;
    }
    setActiveQuiz(item);
    setCompletedQuiz(null);
    setQuestionIndex(0);
    setSelectedChoice(null);
    setAnswered(false);
    setSecondsLeft(20);
    setRunScore(0);
    setCorrectCount(0);
  }

  function submitAnswer() {
    if (selectedChoice === null || answered || secondsLeft === 0) return;
    const correct = selectedChoice === activeQuiz.questions[questionIndex].answer;
    setWasCorrect(correct);
    setAnswered(true);
    if (correct) {
      setRunScore((score) => score + 100 + secondsLeft * 3);
      setCorrectCount((count) => count + 1);
    }
  }

  function continueQuiz() {
    if (questionIndex < activeQuiz.questions.length - 1) {
      setQuestionIndex((index) => index + 1);
      setSelectedChoice(null);
      setAnswered(false);
      setSecondsLeft(20);
      return;
    }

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

  function createProfile(name) {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      showNotice('Choose a name with at least two characters.');
      return false;
    }
    const existing = learners.find((learner) => learner.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      setProfile(existing);
      setModal('');
      showNotice(`Welcome back, ${existing.name}!`);
      return true;
    }
    const learner = { id: crypto.randomUUID(), name: cleanName, points: 0, quizzesCompleted: 0 };
    setLearners((current) => [learner, ...current]);
    setProfile(learner);
    setModal('');
    showNotice(`Your free learner profile is ready, ${cleanName}!`);
    return true;
  }

  function signOut() {
    setProfile(null);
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
        <a className="brand" href="#top" onClick={() => setActivePage('learn')} aria-label="BrightSteps home">
          <span className="brand-mark" aria-hidden="true">b</span>
          <span className="brand-name">brightsteps<span>.</span></span>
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
            <button className="button button-outline button-small" onClick={() => setModal('account')}>Free profile</button>
          )}
        </div>
      </header>

      <main id="top">
        {activePage === 'learn' && (
          <>
            <section className="hero">
              <div className="hero-copy">
                <p className="eyebrow"><span className="eyebrow-dot" /> A brighter way to learn</p>
                <h1>Small steps.<br /><span>Big “I got it!”</span></h1>
                <p className="hero-description">Pick a quick quiz, explore something new, and watch your confidence grow—one fun question at a time.</p>
                <div className="hero-actions">
                  <a className="button button-primary" href="#quiz-library">Explore quizzes <span aria-hidden="true">↘</span></a>
                  {!profile && <button className="button button-soft" onClick={() => setModal('account')}>Create free profile</button>}
                </div>
                <div className="hero-proof"><span className="avatar-stack"><i>J</i><i>A</i><i>M</i></span><span>Curiosity lives here <b>✳</b></span></div>
              </div>
              <div className="hero-art" aria-label="Illustration of books, a star, and a growing plant">
                <div className="art-sun" />
                <div className="art-star">✦</div>
                <div className="art-card art-card-top"><span>✨</span><strong>You're doing<br />great!</strong><small>keep it up</small></div>
                <div className="art-book art-book-one" />
                <div className="art-book art-book-two" />
                <div className="art-plant"><i /><i /><i /><b /></div>
                <div className="art-dot art-dot-one" /><div className="art-dot art-dot-two" />
              </div>
            </section>

            <section className="progress-wrap" aria-label="Your learning progress">
              <div className="progress-card">
                <div className="progress-icon">✦</div>
                <div className="progress-copy">
                  <p className="eyebrow">YOUR LITTLE WINS ADD UP</p>
                  <h2>{profile ? `${points.toLocaleString()} points` : 'Your next big win starts here'}</h2>
                  <p>{profile ? (nextGift === null ? 'You’ve reached every reward milestone!' : `You're ${(nextGift - points).toLocaleString()} points away from your next reward.`) : (guestUsed ? 'You’ve used your guest quiz. Make a free profile to unlock more and save your points.' : 'Try one quiz as a guest, or make a free profile to unlock the library and save your points.')}</p>
                  <div className="progress-track" role="progressbar" aria-label="Progress toward your next reward" aria-valuenow={profile ? progressPercent : 0} aria-valuemin="0" aria-valuemax="100">
                    <span style={{ width: `${profile ? progressPercent : 0}%` }} />
                  </div>
                  <div className="progress-labels"><span>0 pts</span><span>{nextGift === null ? 'All milestones reached' : `${nextGift.toLocaleString()} pts · next reward`}</span></div>
                </div>
                <div className="reward-badge"><span aria-hidden="true">🎁</span><strong>{nextGift?.toLocaleString() ?? 'All'}</strong><small>{nextGift === null ? 'rewards' : 'points'}</small></div>
              </div>
            </section>

            <section className="content-section" id="quiz-library">
              <div className="section-heading">
                <div><p className="eyebrow">YOUR CURIOSITY, YOUR WAY</p><h2>Find your next favorite</h2></div>
                <div className="quiz-search"><span aria-hidden="true">⌕</span><input aria-label="Search quizzes" placeholder="Search quizzes..." value={search} onChange={(event) => setSearch(event.target.value)} /></div>
              </div>
              <div className="topic-filters" aria-label="Filter by topic">
                {['All topics', ...topicNames].map((topic) => (
                  <button key={topic} className={topicFilter === topic ? 'topic-chip selected' : 'topic-chip'} onClick={() => setTopicFilter(topic)}>
                    {topic !== 'All topics' && <span aria-hidden="true">{topicIcons[topic]}</span>}{topic}
                  </button>
                ))}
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
              {visibleQuizzes.length === 0 && <div className="empty-state"><span>🔎</span><h3>No quizzes found</h3><p>Try a different search or topic.</p></div>}
              <p className="library-note"><span>✦</span> More quizzes are on the way. Teachers can add and review new ones in the studio.</p>
            </section>

            <section className="reward-section">
              <div><p className="eyebrow">A LITTLE MOTIVATION</p><h2>Keep collecting<br />those good vibes.</h2><p>Every completed quiz brings you closer to a little surprise. Learning is its own reward—and the points are a fun bonus.</p></div>
              <div className="reward-steps">{GIFTS.map((gift, index) => <div className="reward-step" key={gift}><span className={`reward-step-icon reward-${index}`}>{['🌱', '⭐', '🎁'][index]}</span><div><strong>{gift.toLocaleString()} points</strong><small>{['First little win', 'Super learner', 'BrightSteps star'][index]}</small></div>{points >= gift && <b className="earned-tag">Earned</b>}</div>)}</div>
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
        <a className="brand footer-brand" href="#top" onClick={() => setActivePage('learn')}><span className="brand-mark">b</span><span className="brand-name">brightsteps<span>.</span></span></a>
        <p>Learning should feel like a little adventure.</p>
        <span className="footer-note">Local preview · Progress is saved on this device</span>
      </footer>

      {notice && <div className="toast" role="status">{notice}</div>}

      {activeQuiz && currentQuestion && (
        <div className="modal-backdrop" role="presentation">
          <section className="quiz-modal" role="dialog" aria-modal="true" aria-labelledby="question-title">
            <div className="quiz-modal-header"><span className="quiz-topic">{activeQuiz.topic}</span><button className="icon-button" onClick={closeQuiz} aria-label="Close quiz">×</button></div>
            <div className="quiz-progress-line"><span style={{ width: `${((questionIndex + 1) / activeQuiz.questions.length) * 100}%` }} /></div>
            <div className="question-meta"><span>QUESTION {questionIndex + 1} OF {activeQuiz.questions.length}</span><span className={secondsLeft <= 5 ? 'timer urgent' : 'timer'}>◷ {secondsLeft}s</span></div>
            <h2 id="question-title">{currentQuestion.prompt}</h2>
            <div className="answer-list">
              {currentQuestion.choices.map((choice, index) => (
                <button
                  key={choice}
                  className={`answer-option${selectedChoice === index ? ' selected' : ''}${answered && index === currentQuestion.answer ? ' correct' : ''}${answered && selectedChoice === index && !wasCorrect ? ' incorrect' : ''}`}
                  onClick={() => !answered && secondsLeft > 0 && setSelectedChoice(index)}
                  disabled={answered || secondsLeft === 0}
                >
                  <span className="answer-letter">{String.fromCharCode(65 + index)}</span>{choice}
                </button>
              ))}
            </div>
            {answered && <div className={wasCorrect ? 'answer-feedback right' : 'answer-feedback wrong'}><strong>{wasCorrect ? 'You got it!' : 'Good try!'}</strong><span>{currentQuestion.explanation}</span></div>}
            {!answered && secondsLeft === 0 && <div className="answer-feedback wrong"><strong>Time’s up!</strong><span>Take a breath, then continue to the next question.</span></div>}
            <div className="quiz-modal-footer"><span>✦ Correct answers earn points. Quick thinking earns a little extra.</span>{answered || secondsLeft === 0 ? <button className="button button-primary" onClick={continueQuiz}>{questionIndex === activeQuiz.questions.length - 1 ? 'See my score' : 'Next question'} <span aria-hidden="true">→</span></button> : <button className="button button-primary" onClick={submitAnswer} disabled={selectedChoice === null}>Check answer <span aria-hidden="true">→</span></button>}</div>
          </section>
        </div>
      )}

      {modal === 'account' && <ProfileModal learners={learners} onClose={() => setModal('')} onCreate={createProfile} onSignIn={(learner) => { setProfile(learner); setModal(''); showNotice(`Welcome back, ${learner.name}!`); }} />}
      {modal === 'result' && completedQuiz && <ResultModal result={completedQuiz} onClose={closeQuiz} onCreateProfile={() => { setModal('account'); setCompletedQuiz(null); }} />}
    </div>
  );
}

function ProfileModal({ learners, onClose, onCreate, onSignIn }) {
  const [name, setName] = useState('');
  const [existingId, setExistingId] = useState(learners[0]?.id ?? '');
  const [showCreate, setShowCreate] = useState(learners.length === 0);

  return (
    <div className="modal-backdrop" role="presentation">
      <section className="account-modal" role="dialog" aria-modal="true" aria-labelledby="account-title">
        <button className="icon-button modal-close" onClick={onClose} aria-label="Close">×</button>
        <div className="account-illustration">✦</div>
        <p className="eyebrow">YOUR BRIGHTSTEPS PROFILE</p>
        <h2 id="account-title">{showCreate ? 'Make it yours.' : 'Welcome back!'}</h2>
        <p className="modal-description">A free profile saves your points and opens the full quiz library on this device.</p>
        {!showCreate && learners.length > 0 && (
          <>
            <label className="field-label" htmlFor="saved-profile">Choose your learner profile</label>
            <select id="saved-profile" className="field-input" value={existingId} onChange={(event) => setExistingId(event.target.value)}>
              {learners.map((learner) => <option value={learner.id} key={learner.id}>{learner.name} · {learner.points.toLocaleString()} points</option>)}
            </select>
            <button className="button button-primary modal-submit" onClick={() => onSignIn(learners.find((learner) => learner.id === existingId))}>Sign in <span aria-hidden="true">→</span></button>
            <button className="text-button modal-switch" onClick={() => setShowCreate(true)}>Create a new free profile</button>
          </>
        )}
        {showCreate && (
          <form onSubmit={(event) => { event.preventDefault(); onCreate(name); }}>
            <label className="field-label" htmlFor="learner-name">What should we call you?</label>
            <input id="learner-name" className="field-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your first name or nickname" maxLength="32" autoComplete="nickname" required />
            <button className="button button-primary modal-submit" type="submit">Create free profile <span aria-hidden="true">→</span></button>
            {learners.length > 0 && <button type="button" className="text-button modal-switch" onClick={() => setShowCreate(false)}>Back to sign in</button>}
          </form>
        )}
        <p className="privacy-note">This local preview stores profile names and points in your browser only. Don’t use real children’s personal information yet.</p>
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
        <p className="result-message">Every question is a step forward. Ready for another adventure?</p>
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
      <div className="recent-attempts"><div className="manage-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Quiz completions</h2></div><span className="manage-count">{attempts.length}</span></div>{attempts.length === 0 ? <p className="muted-copy">Completed quizzes will appear here.</p> : attempts.slice(0, 8).map((attempt, index) => <div className="attempt-row" key={`${attempt.quizId}-${attempt.finishedAt}-${index}`}><span className="attempt-check">✓</span><span><strong>{attempt.learner}</strong><small>{attempt.title}</small></span><b>+{attempt.score} pts</b></div>)}</div>
    </section>
  );
}

export default App;

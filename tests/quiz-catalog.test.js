import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const starterQuizzes = JSON.parse(await readFile(new URL('../content/quizzes.json', import.meta.url), 'utf8'));
const topicNames = [...new Set(starterQuizzes.map((quiz) => quiz.topic))];

test('starter library keeps its topics and adds English and Canadian learning paths', () => {
  assert.equal(topicNames.length, 11);
  for (const topic of topicNames) {
    assert.ok(starterQuizzes.filter((quiz) => quiz.topic === topic).length >= 3, topic);
  }

  assert.ok(starterQuizzes.some((quiz) => quiz.title === 'Verb Time Trails'));
  assert.ok(starterQuizzes.some((quiz) => quiz.title === 'Everyday English Words'));
  assert.ok(starterQuizzes.some((quiz) => quiz.title === 'Canadian Food & Traditions'));
  assert.ok(starterQuizzes.some((quiz) => quiz.topic === 'Canadian History' && quiz.citizenshipPractice));
});

test('every starter question has 3–5 usable choices, a valid answer, and an explanation', () => {
  const ids = new Set();
  const choiceCounts = new Set();
  for (const quiz of starterQuizzes) {
    assert.ok(quiz.id && !ids.has(quiz.id), `quiz id must be unique: ${quiz.id}`);
    ids.add(quiz.id);
    assert.ok(quiz.questions.length >= 3 && quiz.questions.length <= 20, quiz.title);
    for (const question of quiz.questions) {
      assert.ok(question.prompt.trim(), `${quiz.title} has a blank prompt`);
      assert.ok(question.choices.length >= 3 && question.choices.length <= 5, `${quiz.title} choice count is outside the colored MCQ range`);
      choiceCounts.add(question.choices.length);
      assert.ok(question.choices.every((choice) => choice.trim()), `${quiz.title} has a blank choice`);
      assert.ok(question.answer >= 0 && question.answer < question.choices.length, `${quiz.title} has an invalid answer key`);
      assert.ok(question.explanation.trim(), `${quiz.title} has no answer explanation`);
    }
  }
  assert.deepEqual([...choiceCounts].sort(), [3, 4, 5]);
});

test('citizenship practice is timed per question and links to the official Canada.ca guide', () => {
  const practiceQuizzes = starterQuizzes.filter((quiz) => quiz.citizenshipPractice);
  assert.equal(practiceQuizzes.length, 3);

  for (const quiz of practiceQuizzes) {
    assert.equal(quiz.secondsPerQuestion, 90, quiz.title);
    assert.ok(quiz.readingPassage.trim(), `${quiz.title} needs a reading passage`);
    assert.ok(quiz.questions.length >= 5, `${quiz.title} needs several practice questions`);
    assert.ok(quiz.sourceLinks.some((source) => source.url.includes('canada.ca')), `${quiz.title} needs an official source`);
  }
});

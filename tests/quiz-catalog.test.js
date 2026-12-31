import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const starterQuizzes = JSON.parse(await readFile(new URL('../content/quizzes.json', import.meta.url), 'utf8'));
const topicNames = [...new Set(starterQuizzes.map((quiz) => quiz.topic))];

test('starter library has three short quizzes in every topic', () => {
  assert.equal(topicNames.length, 11);
  assert.equal(starterQuizzes.length, 33);
  for (const topic of topicNames) {
    assert.equal(starterQuizzes.filter((quiz) => quiz.topic === topic).length, 3, topic);
  }
});

test('every starter question has usable choices, a valid answer, and an explanation', () => {
  const ids = new Set();
  for (const quiz of starterQuizzes) {
    assert.ok(quiz.id && !ids.has(quiz.id), `quiz id must be unique: ${quiz.id}`);
    ids.add(quiz.id);
    assert.equal(quiz.questions.length, 3, quiz.title);
    for (const question of quiz.questions) {
      assert.ok(question.prompt.trim(), `${quiz.title} has a blank prompt`);
      assert.ok(question.choices.length >= 2, `${quiz.title} has too few choices`);
      assert.ok(question.choices.every((choice) => choice.trim()), `${quiz.title} has a blank choice`);
      assert.ok(question.answer >= 0 && question.answer < question.choices.length, `${quiz.title} has an invalid answer key`);
      assert.ok(question.explanation.trim(), `${quiz.title} has no answer explanation`);
    }
  }
});

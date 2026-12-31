import quizzes from './content/quizzes.json';

export const starterQuizzes = quizzes;
export const topicNames = [...new Set(starterQuizzes.map((item) => item.topic))];

export const topicIcons = {
  'English · Grades 1–8': '✏️',
  'Math · Grades 1–8': '🔢',
  'Canadian History': '🍁',
  'US History': '🗽',
  'French Basics': '🥐',
  'Spanish Basics': '🌞',
  'ESL · TEFL · LINC': '💬',
  'College Grammar': '📚',
  'Computer Skills': '💻',
  'Basic IT': '🧩',
  'Anime & TV': '🎬',
};

function hasText(value) {
  return String(value || '').trim().length > 0;
}

function calculateProfileCompletion(user = {}) {
  const checks = [
    {
      key: 'contact',
      label: 'contact',
      done: Boolean(hasText(user.location) || hasText(user.phone) || hasText(user.linkedin) || hasText(user.github))
    },
    {
      key: 'summary',
      label: 'summary',
      done: String(user.about || '').trim().length >= 30
    },
    {
      key: 'skills',
      label: 'skills',
      done: Array.isArray(user.skills) && user.skills.length >= 3
    },
    {
      key: 'experience',
      label: 'experience',
      done: Array.isArray(user.experiences) && user.experiences.length >= 1
    },
    {
      key: 'education',
      label: 'education',
      done: Array.isArray(user.educations) && user.educations.length >= 1
    },
    {
      key: 'languages',
      label: 'languages',
      done: Array.isArray(user.languages) && user.languages.length >= 1
    },
    {
      key: 'projects',
      label: 'projects',
      done: Array.isArray(user.projects) && user.projects.length >= 1
    }
  ];

  const completed = checks.filter((item) => item.done).length;
  const percent = Math.round((completed / checks.length) * 100);
  const missing = checks.filter((item) => !item.done).map((item) => item.label);

  return {
    percent,
    completed,
    total: checks.length,
    missing
  };
}

module.exports = {
  calculateProfileCompletion
};

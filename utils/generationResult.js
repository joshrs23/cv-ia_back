const Ajv2020 = require('ajv/dist/2020');
const schema = require('../schemas/schema-strict-core.v1.json');

const ajv = new Ajv2020({
  allErrors: true,
  strict: false
});

const validate = ajv.compile(schema);

function normalizeGenerationResult(payload) {
  const source = payload || {};
  const resume = source.resume || {};
  const coverLetter = source.coverLetter || {};

  return {
    schemaVersion: source.schemaVersion || '1.0',
    resume: {
      personalInformation: {
        name: resume.personalInformation?.name || '',
        email: resume.personalInformation?.email || '',
        phone: resume.personalInformation?.phone || '',
        location: resume.personalInformation?.location || '',
        linkedin: resume.personalInformation?.linkedin || '',
        github: resume.personalInformation?.github || ''
      },
      professionalHeadline: resume.professionalHeadline || '',
      summary: resume.summary || '',
      skills: resume.skills && typeof resume.skills === 'object' ? resume.skills : {},
      professionalExperience: Array.isArray(resume.professionalExperience) ? resume.professionalExperience : [],
      additionalExperience: Array.isArray(resume.additionalExperience) ? resume.additionalExperience : [],
      education: Array.isArray(resume.education) ? resume.education : [],
      awards: Array.isArray(resume.awards) ? resume.awards : [],
      languages: Array.isArray(resume.languages) ? resume.languages : [],
      projects: Array.isArray(resume.projects) ? resume.projects : []
    },
    coverLetter: {
      date: coverLetter.date || '',
      recipient: coverLetter.recipient || '',
      body: Array.isArray(coverLetter.body) ? coverLetter.body : [],
      closing: coverLetter.closing || ''
    }
  };
}

function formatAjvErrors(errors = []) {
  return errors.map((error) => {
    const path = error.instancePath || error.schemaPath || '(root)';
    return `${path} ${error.message}`;
  });
}

function validateGenerationResult(payload) {
  const normalized = normalizeGenerationResult(payload);
  const valid = validate(normalized);

  return {
    valid: Boolean(valid),
    data: normalized,
    errors: valid ? [] : formatAjvErrors(validate.errors)
  };
}

const RETRY_PROMPT_TEMPLATE = `
Your previous response did not match the required JSON contract.
Return ONLY valid raw JSON with no markdown, comments, or extra text.

Validation errors:
{{validation_errors}}

Rules:
- Keep the same top-level structure.
- Do not add extra keys.
- Keep arrays as arrays.
- Keep required fields present.
`;

module.exports = {
  normalizeGenerationResult,
  validateGenerationResult,
  RETRY_PROMPT_TEMPLATE
};

const Ajv2020 = require('ajv/dist/2020');
const schema = require('../schemas/profile-import.v1.json');

const ajv = new Ajv2020({
  allErrors: true,
  strict: false
});

const validate = ajv.compile(schema);

function formatErrors(errors = []) {
  return errors.map((error) => {
    const path = error.instancePath || error.schemaPath || '(root)';
    return `${path} ${error.message}`;
  });
}

function validateProfileImportResult(payload) {
  const valid = validate(payload);
  return {
    valid: Boolean(valid),
    errors: valid ? [] : formatErrors(validate.errors),
    data: valid ? payload : null
  };
}

module.exports = {
  validateProfileImportResult
};

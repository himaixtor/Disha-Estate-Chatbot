const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chatOfficeArea, chatFurnishing } = require('../src/validators/schemas');

test('accepts a positive square-foot office area', () => {
  assert.equal(chatOfficeArea.safeParse({ squareFeet: 1250 }).success, true);
});

test('rejects an invalid office area', () => {
  assert.equal(chatOfficeArea.safeParse({ squareFeet: 0 }).success, false);
  assert.equal(chatOfficeArea.safeParse({ squareFeet: '1250' }).success, false);
});

test('accepts only furnished or unfurnished office choices', () => {
  assert.equal(chatFurnishing.safeParse({ furnishing: 'Furnished' }).success, true);
  assert.equal(chatFurnishing.safeParse({ furnishing: 'Unfurnished' }).success, true);
  assert.equal(chatFurnishing.safeParse({ furnishing: 'Semi-furnished' }).success, false);
});

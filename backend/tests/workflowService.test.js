const { test } = require('node:test');
const assert = require('node:assert/strict');

const sessionsRepo = require('../src/db/repositories/sessionsRepo');
const messagesRepo = require('../src/db/repositories/messagesRepo');
const categoriesRepo = require('../src/db/repositories/categoriesRepo');
const subcategoriesRepo = require('../src/db/repositories/subcategoriesRepo');
const serviceSectorsRepo = require('../src/db/repositories/serviceSectorsRepo');
const cmsFilters = require('../src/services/cmsFiltersSyncService');

let cmsConfigurations = [];
cmsFilters.getCmsPropertyConfigurations = async () => cmsConfigurations;
const workflow = require('../src/services/workflowService');

const category = { id: 1, name: 'Residential', cms_slug: 'residential' };

async function withWorkflowStubs(session, action, selectedCategory = category, propertyOptions = []) {
  const originals = [
    [sessionsRepo, 'findById', sessionsRepo.findById],
    [sessionsRepo, 'updateFields', sessionsRepo.updateFields],
    [messagesRepo, 'add', messagesRepo.add],
    [categoriesRepo, 'findById', categoriesRepo.findById],
    [subcategoriesRepo, 'findById', subcategoriesRepo.findById],
    [subcategoriesRepo, 'listActiveLeafOptionsByCategory', subcategoriesRepo.listActiveLeafOptionsByCategory],
    [serviceSectorsRepo, 'listActive', serviceSectorsRepo.listActive],
  ];
  const messages = [];
  sessionsRepo.findById = async () => session;
  sessionsRepo.updateFields = async (_sessionId, fields) => {
    Object.assign(session, fields);
    if (fields.propertyFor !== undefined) session.property_for = fields.propertyFor;
  };
  messagesRepo.add = async (message) => messages.push(message);
  categoriesRepo.findById = async () => selectedCategory;
  subcategoriesRepo.findById = async (id) => propertyOptions.find((option) => option.id === Number(id)) || null;
  subcategoriesRepo.listActiveLeafOptionsByCategory = async () => propertyOptions;
  serviceSectorsRepo.listActive = async () => [];

  try {
    return await action(messages);
  } finally {
    for (const [repository, method, original] of originals) repository[method] = original;
  }
}

function createPropertyForSession() {
  return {
    session_id: 'test-session',
    state: workflow.STATES.PROPERTY_FOR,
    lead_generated: 1,
    category_id: category.id,
    category_ids: [category.id],
    property_for: null,
  };
}

function createBudgetSession(propertyFor) {
  return {
    session_id: 'test-session',
    state: workflow.STATES.BUDGET,
    lead_generated: 1,
    property_for: propertyFor,
  };
}

test('rent skips construction status when there are no subcategory or configuration options', async () => {
  cmsConfigurations = [];
  const session = createPropertyForSession();

  await withWorkflowStubs(session, async (messages) => {
    const result = await workflow.selectPropertyFor(session.session_id, 'Rent');

    assert.equal(result.session.state, workflow.STATES.BUDGET);
    assert.equal(result.reply.text, 'What is your monthly rent budget range?');
    assert.equal(result.reply.options, null);
    assert.equal(messages.some((message) => message.messageText === 'What is the construction status you prefer?'), false);
  });
});

test('buy still asks construction status when no configuration options are available', async () => {
  cmsConfigurations = [];
  const session = createPropertyForSession();

  await withWorkflowStubs(session, async (messages) => {
    const result = await workflow.selectPropertyFor(session.session_id, 'Buy');

    assert.equal(result.session.state, workflow.STATES.CONSTRUCTION_STATUS);
    assert.equal(result.reply.text, 'What is the construction status you prefer?');
    assert.ok(result.reply.options.length > 0);
    assert.equal(messages.at(-1).messageText, 'What is the construction status you prefer?');
  });
});

test('rent skips construction status after selecting a property configuration', async () => {
  cmsConfigurations = [{ category_id: category.id, name: '2 BHK', slug: '2-bhk' }];
  const session = createPropertyForSession();

  await withWorkflowStubs(session, async (messages) => {
    await workflow.selectPropertyFor(session.session_id, 'Rent');
    assert.equal(session.state, workflow.STATES.PROPERTY_CONFIGURATION);

    const result = await workflow.selectConfiguration(session.session_id, ['1:2-bhk']);

    assert.equal(result.session.state, workflow.STATES.BUDGET);
    assert.equal(result.reply.text, 'What is your monthly rent budget range?');
    assert.equal(messages.some((message) => message.messageText === 'What is the construction status you prefer?'), false);
  });
});

test('commercial rent restores its budget options when reconnected', async () => {
  const commercialCategory = { id: 2, name: 'Commercial', cms_slug: 'commercial' };
  const session = createBudgetSession('Rent');
  session.category_id = commercialCategory.id;
  session.category_ids = [commercialCategory.id];

  await withWorkflowStubs(session, async () => {
    const resumed = await workflow.reconnectSession(session.session_id);

    assert.equal(resumed.reply.budgetType, 'commercial');
  }, commercialCategory);
});

test('commercial buy asks construction status, office area, then budget', async () => {
  cmsConfigurations = [];
  const commercialCategory = { id: 2, name: 'Commercial', cms_slug: 'commercial' };
  const propertyOption = {
    id: 20,
    name: 'Office',
    is_active: 1,
    parent_id: commercialCategory.id,
    root_category_id: commercialCategory.id,
    path: 'Office',
    cms_slug: 'office',
  };
  const session = createPropertyForSession();
  session.category_id = commercialCategory.id;
  session.category_ids = [commercialCategory.id];

  await withWorkflowStubs(session, async () => {
    await workflow.selectPropertyFor(session.session_id, 'Buy');
    const propertySelected = await workflow.selectSubcategory(session.session_id, [propertyOption.id]);
    assert.equal(propertySelected.session.state, workflow.STATES.CONSTRUCTION_STATUS);
    assert.equal(propertySelected.reply.text, 'What is the construction status you prefer?');

    const constructionSelected = await workflow.selectConstructionStatus(session.session_id, ['Ready to move']);
    assert.equal(constructionSelected.session.state, workflow.STATES.OFFICE_AREA);
    assert.equal(constructionSelected.reply.text, 'How many square feet of office space are you looking for?');

    const areaSubmitted = await workflow.submitOfficeArea(session.session_id, 1250);
    assert.equal(areaSubmitted.session.officeAreaSqft, 1250);
    assert.equal(areaSubmitted.session.state, workflow.STATES.BUDGET);
    assert.equal(areaSubmitted.reply.text, 'What is your budget range in Indian rupees?');
  }, commercialCategory, [propertyOption]);
});

test('commercial rent asks office area, furnishing, then budget', async () => {
  cmsConfigurations = [];
  const commercialCategory = { id: 2, name: 'Commercial', cms_slug: 'commercial' };
  const propertyOption = {
    id: 20,
    name: 'Office',
    is_active: 1,
    parent_id: commercialCategory.id,
    root_category_id: commercialCategory.id,
    path: 'Office',
    cms_slug: 'office',
  };
  const session = createPropertyForSession();
  session.category_id = commercialCategory.id;
  session.category_ids = [commercialCategory.id];

  await withWorkflowStubs(session, async () => {
    await workflow.selectPropertyFor(session.session_id, 'Rent');
    const propertySelected = await workflow.selectSubcategory(session.session_id, [propertyOption.id]);
    assert.equal(propertySelected.session.state, workflow.STATES.OFFICE_AREA);
    assert.equal(propertySelected.reply.text, 'How many square feet of office space are you looking for?');

    const areaSubmitted = await workflow.submitOfficeArea(session.session_id, 1500);
    assert.equal(areaSubmitted.session.state, workflow.STATES.FURNISHING);
    assert.equal(areaSubmitted.reply.text, 'Would you prefer a furnished or unfurnished office?');
    assert.deepEqual(areaSubmitted.reply.options.map((option) => option.label), ['Furnished', 'Unfurnished']);

    const furnishingSelected = await workflow.submitFurnishing(session.session_id, 'Furnished');
    assert.equal(furnishingSelected.session.furnishing, 'Furnished');
    assert.equal(furnishingSelected.session.state, workflow.STATES.BUDGET);
    assert.equal(furnishingSelected.reply.text, 'What is your budget range in Indian rupees?');
    assert.equal(furnishingSelected.reply.budgetType, 'commercial');
  }, commercialCategory, [propertyOption]);
});

test('rent accepts an open-ended maximum budget', async () => {
  const session = createBudgetSession('Rent');

  await withWorkflowStubs(session, async (messages) => {
    const result = await workflow.submitBudget(session.session_id, 300000, null);

    assert.equal(session.minBudget, 300000);
    assert.equal(session.maxBudget, null);
    assert.equal(result.session.state, workflow.STATES.LOCATION);
    assert.equal(messages[0].messageText, '₹300000+');
  });
});

test('buy requires a maximum budget', async () => {
  const session = createBudgetSession('Buy');

  await withWorkflowStubs(session, async () => {
    await assert.rejects(
      workflow.submitBudget(session.session_id, 300000, null),
      (error) => error.code === 'INVALID_BUDGET'
    );
  });
});

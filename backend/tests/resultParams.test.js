const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildResultParams, extractProperties, propertyDetailUrl } = require('../src/modules/inventory/DishaInventoryProvider');

test('bhk has no spaces, property_type and localities are lower-case', () => {
  const p = buildResultParams({ category: 'Residential', configuration: '2 BHK', location: 'SG Highway' });
  assert.equal(p.get('property_type'), 'residential');
  assert.equal(p.get('bhk'), '2BHK');
  assert.equal(p.get('localities'), 'sg highway');
});

test('Other / General Inquiry are left out of the link', () => {
  const p = buildResultParams({ category: 'Other', configuration: 'General Inquiry', location: 'Satellite' });
  assert.equal(p.has('property_type'), false);
  assert.equal(p.has('bhk'), false);
  assert.equal(p.toString(), 'localities=satellite');
});

test('multiple property types and options are included as comma-separated filters', () => {
  const p = buildResultParams({
    category: ['Residential', 'Commercial'],
    propertyCategory: ['residential-flat', 'commercial-office', 'residential-flat'],
    configuration: ['2 BHK', '3 BHK', '2 BHK'],
    location: 'SG Highway',
  });
  assert.equal(p.get('property_type'), 'residential,commercial');
  assert.equal(p.get('category'), 'residential-flat,commercial-office');
  assert.equal(p.get('bhk'), '2BHK,3BHK');
  assert.equal(p.get('localities'), 'sg highway');
});

test('multiple no-preference choices are omitted without dropping other selections', () => {
  const p = buildResultParams({
    category: ['Other', 'Residential'],
    propertyCategory: ['other-inquiry'],
    configuration: ['General Inquiry', '3 BHK'],
    location: 'Satellite',
  });
  assert.equal(p.get('property_type'), 'residential');
  assert.equal(p.get('category'), 'other-inquiry');
  assert.equal(p.get('bhk'), '3BHK');
});

test('multiple localities are included as one comma-separated filter', () => {
  const p = buildResultParams({ location: ['south-bopal', 'sg-highway', 'south-bopal'] });
  assert.equal(p.get('localities'), 'south-bopal,sg-highway');
});

test('preserves CMS filter labels such as Flat and property slugs', () => {
  const params = buildResultParams({
    category: ['residential'],
    propertyCategory: ['residential-flat'],
    configuration: ['2BHK'],
    location: ['gujarat-ahmedabad-shela'],
  });
  assert.equal(params.toString(), 'property_type=residential&category=residential-flat&bhk=2BHK&localities=gujarat-ahmedabad-shela');
});

test('builds the requested residential property search query', () => {
  const params = buildResultParams({
    category: 'residential',
    propertyCategory: 'residential-flat',
    configuration: '2BHK',
    location: 'gujarat-ahmedabad-bopal',
  });
  assert.equal(
    params.toString(),
    'property_type=residential&category=residential-flat&bhk=2BHK&localities=gujarat-ahmedabad-bopal'
  );
});

test('includes rent/buy and construction status search filters', () => {
  const params = buildResultParams({
    category: 'residential',
    propertyFor: 'Rent',
    constructionStatus: 'Ready to move',
  });
  assert.equal(params.get('property_for'), 'rent');
  assert.equal(params.get('construction_status'), 'ready_to_move');
});

test('includes minimum and maximum budget filters', () => {
  const params = buildResultParams({
    category: 'Residential',
    location: 'gujarat-ahmedabad',
    minBudget: 5000000,
    maxBudget: 35000000,
  });
  assert.equal(params.get('min_price'), '50.00 Lac');
  assert.equal(params.get('max_price'), '3.50 Cr');
  assert.equal(
    params.toString(),
    'property_type=residential&localities=gujarat-ahmedabad&min_price=50.00+Lac&max_price=3.50+Cr'
  );
});

test('formats budgets below one crore in lakhs and larger budgets in crores', () => {
  const params = buildResultParams({ minBudget: 250000, maxBudget: 10000000 });
  assert.equal(params.get('min_price'), '2.50 Lac');
  assert.equal(params.get('max_price'), '1.00 Cr');
});

test('omits the maximum price for an open-ended rent budget', () => {
  const params = buildResultParams({
    propertyFor: 'Rent',
    minBudget: 300000,
    maxBudget: null,
  });
  assert.equal(params.get('min_price'), '3.00 Lac');
  assert.equal(params.has('max_price'), false);
});

test('includes commercial office area and furnishing filters', () => {
  const params = buildResultParams({
    propertyFor: 'Rent',
    officeAreaSqft: 1250,
    furnishing: 'Furnished',
  });
  assert.equal(params.get('property_for'), 'rent');
  assert.equal(params.get('office_area_sqft'), '1250');
  assert.equal(params.get('furnishing'), 'furnished');
});

test('extracts display-safe property fields and featured image URLs', () => {
  const properties = extractProperties({ data: [{
    id: 42,
    title: 'Property title',
    property_name: 'Sarathya West',
    featured_image: { url: 'https://cms.example/image.webp', alt: 'Exterior' },
    price: '83.50 Lac',
    location: 'Shela',
    contact_details: { phone: 'not exposed' },
  }] });
  assert.deepEqual(properties[0], {
    id: 42,
    slug: '',
    name: 'Sarathya West',
    image: 'https://cms.example/image.webp',
    imageAlt: 'Exterior',
    price: '83.50 Lac',
    propertyType: '',
    configuration: '',
    location: 'Shela',
  });
});

test('builds the property detail link from the API slug', () => {
  assert.equal(propertyDetailUrl('sarathya-west-4'), 'https://uat.dishaestate.com/property/sarathya-west-4');
});

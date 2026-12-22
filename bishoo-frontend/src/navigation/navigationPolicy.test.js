import { evaluateDestination, historyEntryFor, isHistoryEntryValid } from './navigationPolicy';
const context = (roleType, extra = {}) => ({ isAuthenticated: true, roleType, capabilities: [], ...extra });
test('presentation metadata cannot grant operational authority', () => {
  expect(evaluateDestination({ ...context('transport_provider'), page: 'SellerDashboard', activeProfile: { type: 'business' } })).toMatchObject({ allowed: false, reason: 'WRONG_CONTEXT', page: 'TransportProviderDashboard' });
});
test('seller and transport operational pages are isolated', () => {
  expect(evaluateDestination({ ...context('seller'), page: 'TransportProviderDashboard' }).allowed).toBe(false);
  expect(evaluateDestination({ ...context('transport_provider'), page: 'SellerOrders' }).allowed).toBe(false);
});
test('admin navigation is centralized and context restricted', () => {
  expect(evaluateDestination({ ...context('buyer'), page: 'Dashboard' }).allowed).toBe(false);
  expect(evaluateDestination({ ...context('manager'), page: 'Dashboard' }).allowed).toBe(true);
});
test('seller recruitment landing page is public to signed-out visitors', () => {
  expect(evaluateDestination({ page: 'StartSelling', isAuthenticated: false, roleType: null, capabilities: [] })).toMatchObject({
    allowed: true, page: 'StartSelling', destination: { kind: 'public' },
  });
});
test('public deep links remain functional', () => {
  expect(evaluateDestination({ ...context('seller'), page: 'ProductDetail-42' }).allowed).toBe(true);
  expect(evaluateDestination({ ...context('transport_provider'), page: 'TrackParcel-KTX-1' }).allowed).toBe(true);
});
test('unknown destinations fail closed to role home', () => expect(evaluateDestination({ ...context('seller'), page: 'MadeUpPage' })).toMatchObject({ allowed: false, reason: 'UNKNOWN_DESTINATION', page: 'SellerDashboard' }));
test('old operational history cannot cross context epoch', () => {
  const entry = historyEntryFor({ page: 'SellerOrders', contextEpoch: 4, accountRoleId: 38 });
  expect(isHistoryEntryValid(entry, { contextEpoch: 5, accountRoleId: 45 })).toBe(false);
});
test('personal Classified creation is account-scoped while Business Classified management stays operational', () => {
  expect(evaluateDestination({ ...context('buyer'), page: 'MyClassifieds' }).allowed).toBe(true);
  expect(evaluateDestination({ ...context('buyer'), page: 'CreateClassified' })).toMatchObject({
    allowed: true, page: 'CreateClassified', destination: { kind: 'account' },
  });
  expect(evaluateDestination({ ...context('buyer'), page: 'SellerClassifieds' })).toMatchObject({ allowed: false, reason: 'WRONG_CONTEXT' });
  expect(evaluateDestination({ ...context('seller'), page: 'SellerClassifieds' }).allowed).toBe(true);
});

test('Business integrations is reachable from the seller inbox and dashboard in seller context', () => {
  expect(evaluateDestination({ ...context('seller'), page: 'BusinessIntegrations' })).toMatchObject({
    allowed: true, page: 'BusinessIntegrations', destination: { kind: 'account' },
  });
});

test('Ester guide is a reachable private account destination', () => {
  expect(evaluateDestination({ ...context('buyer'), page: 'KentexaGuide' })).toMatchObject({
    allowed: true, page: 'KentexaGuide', destination: { kind: 'account' },
  });
  expect(evaluateDestination({ page: 'KentexaGuide', isAuthenticated: false, roleType: null, capabilities: [] })).toMatchObject({
    allowed: false, reason: 'AUTHENTICATION_REQUIRED', page: 'PublicLogin',
  });
});


test('any signed-in account can open service posting; identity verification controls publication in the service flow', () => {
  for (const roleType of ['buyer', 'seller', 'service_provider', 'agent', 'transport_provider']) {
    expect(evaluateDestination({ ...context(roleType), page: 'PostService' })).toMatchObject({
      allowed: true, page: 'PostService', destination: { kind: 'account' },
    });
  }
  expect(evaluateDestination({ page: 'PostService', isAuthenticated: false, roleType: null, capabilities: [] })).toMatchObject({
    allowed: false, reason: 'AUTHENTICATION_REQUIRED', page: 'PublicLogin',
  });
});

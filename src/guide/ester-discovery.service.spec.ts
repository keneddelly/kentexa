import { EsterDiscoveryService } from './ester-discovery.service';

describe('EsterDiscoveryService', () => {
  const parser = { parse: jest.fn() };
  const products = { search: jest.fn() };
  const classifieds = { search: jest.fn() };
  const services = { browse: jest.fn() };
  const searchIndex = { similaritySearch: jest.fn() };
  let discovery: EsterDiscoveryService;

  beforeEach(() => {
    jest.clearAllMocks();
    discovery = new EsterDiscoveryService(parser as any, products as any, classifieds as any, services as any, searchIndex as any);
    parser.parse.mockResolvedValue({ domain: 'product', keywords: 'security camera', minPrice: null, maxPrice: null, location: null, category: null });
    products.search.mockResolvedValue([{
      id: 81,
      name: 'Home security camera',
      basePrice: 85000,
      displayPrice: 80000,
      images: ['https://example.com/camera.jpg'],
      description: 'Indoor camera with night vision.',
      features: ['Night vision'],
      specs: { resolution: '2K' },
      seller: { storeName: 'Example Store' },
    }]);
    classifieds.search.mockResolvedValue([]);
    services.browse.mockResolvedValue({ ads: [], total: 0 });
    searchIndex.similaritySearch.mockResolvedValue([]);
  });

  it('searches live products and returns grounded cards with a real detail destination', async () => {
    const result = await discovery.discover('I need to buy a camera for home security');

    expect(products.search).toHaveBeenCalledWith('security camera', {
      minPrice: undefined, maxPrice: undefined, location: undefined, category: undefined,
    });
    expect(result?.answered).toBe(true);
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 81,
        type: 'product',
        title: 'Home security camera',
        price: 80000,
        sellerName: 'Example Store',
        imageUrl: 'https://example.com/camera.jpg',
        destination: 'ProductDetail-81',
        facts: expect.arrayContaining(['Night vision', 'resolution: 2K']),
      }),
    ]));
  });

  it.each([
    'looking for camera',
    'looking for a camera',
    'camera for home',
    'need camera',
    'voice recorder',
    'dictaphone',
    'audio recorder',
    'kinasa sauti',
    'portable document scanner',
    'looking for a voice recorder',
  ])('treats a product phrase, including an unfamiliar category, as live discovery: %s', async (question) => {
    const result = await discovery.discover(question);
    expect(parser.parse).toHaveBeenCalledWith(question);
    expect(products.search).toHaveBeenCalled();
    expect(result?.featureKeys).toContain('live_discovery');
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'product', title: 'Home security camera' }),
    ]));
  });

  it('answers an English voice-recorder search in English', async () => {
    const result = await discovery.discover('voice recorder');
    expect(result?.text).toMatch(/^I found /);
  });

  it.each([
    'What is a voice recorder?',
    'How does a camera work?',
    'Hello',
    'Asante',
  ])('does not treat ordinary conversation or an information question as discovery: %s', async (question) => {
    expect(await discovery.discover(question)).toBeNull();
    expect(parser.parse).not.toHaveBeenCalled();
    expect(products.search).not.toHaveBeenCalled();
  });

  it('does not query other listing types when the search intent is specifically a product', async () => {
    await discovery.discover('I need to buy a camera for home security');
    expect(classifieds.search).not.toHaveBeenCalled();
    expect(services.browse).not.toHaveBeenCalled();
  });

  it('uses semantic matches only to expand queries, then rechecks the live product catalogue', async () => {
    products.search.mockResolvedValueOnce([]).mockResolvedValueOnce([{
      id: 92, name: 'Digital voice recorder', description: 'Portable audio recording device',
      basePrice: 45000, stock: 2, images: [],
    }]);
    searchIndex.similaritySearch.mockResolvedValue([{
      entityType: 'product', entityId: 700, score: 0.81,
      sourceText: 'Digital voice recorder portable audio recording device',
    }]);

    const result = await discovery.discover('dictaphone');

    expect(searchIndex.similaritySearch).toHaveBeenCalledWith('security camera', 18, 0.42);
    expect(products.search).toHaveBeenCalledTimes(2);
    expect(products.search).toHaveBeenLastCalledWith(
      'Digital voice recorder portable audio recording device',
      expect.any(Object),
    );
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 92, title: 'Digital voice recorder' }),
    ]));
  });

  it('returns a truthful no-results answer instead of inventing a listing', async () => {
    products.search.mockResolvedValue([]);
    const result = await discovery.discover('I need to buy a camera for home security');
    expect(result?.answered).toBe(false);
    expect(result?.recommendations).toEqual([]);
    expect(result?.text).toMatch(/could not find/i);
  });

  it('leaves ordinary customer-care questions to the approved knowledge base', async () => {
    expect(await discovery.discover('How do I change my password?')).toBeNull();
    expect(parser.parse).not.toHaveBeenCalled();
  });
});

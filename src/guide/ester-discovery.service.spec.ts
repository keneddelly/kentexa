import { EsterDiscoveryService } from './ester-discovery.service';

describe('EsterDiscoveryService', () => {
  const parser = { parse: jest.fn() };
  const unifiedSearch = { semanticSearch: jest.fn() };
  const products = { search: jest.fn() };
  const classifieds = { search: jest.fn() };
  const services = { browse: jest.fn() };
  let discovery: EsterDiscoveryService;

  beforeEach(() => {
    jest.clearAllMocks();
    discovery = new EsterDiscoveryService(
      parser as any, unifiedSearch as any, products as any,
      classifieds as any, services as any,
    );
    parser.parse.mockResolvedValue({ domain: 'product', keywords: 'security camera', minPrice: null, maxPrice: null, location: null, category: null });
    products.search.mockResolvedValue([{
      id: 81, name: 'Home security camera', basePrice: 85000, displayPrice: 80000,
      images: ['https://example.com/camera.jpg'], description: 'Indoor camera with night vision.',
      features: ['Night vision'], specs: { resolution: '2K' }, seller: { storeName: 'Example Store' },
    }]);
    classifieds.search.mockResolvedValue([]);
    services.browse.mockResolvedValue({ ads: [], total: 0 });
    unifiedSearch.semanticSearch.mockResolvedValue([]);
  });

  it('returns grounded product cards and preserves the live catalogue search', async () => {
    const result = await discovery.discover('I need to buy a camera for home security');
    expect(products.search).toHaveBeenCalledWith('security camera', {
      minPrice: undefined, maxPrice: undefined, location: undefined, category: undefined,
    });
    expect(result?.answered).toBe(true);
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 81, type: 'product', title: 'Home security camera', price: 80000,
        sellerName: 'Example Store', imageUrl: 'https://example.com/camera.jpg',
        destination: 'ProductDetail-81',
        facts: expect.arrayContaining(['Night vision', 'resolution: 2K']),
      }),
    ]));
  });

  it.each([
    'looking for camera', 'looking for a camera', 'camera for home', 'need camera',
    'voice recorder', 'dictaphone', 'audio recorder', 'kinasa sauti',
    'portable document scanner', 'looking for a voice recorder',
  ])('treats a product phrase as live discovery: %s', async (question) => {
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

  it.each(['What is a voice recorder?', 'How does a camera work?', 'Hello', 'Asante'])(
    'does not treat ordinary conversation or information questions as discovery: %s',
    async (question) => {
      expect(await discovery.discover(question)).toBeNull();
      expect(parser.parse).not.toHaveBeenCalled();
      expect(products.search).not.toHaveBeenCalled();
    },
  );

  it('does not query unrelated lexical catalogues for a product-specific search', async () => {
    await discovery.discover('I need to buy a camera for home security');
    expect(classifieds.search).not.toHaveBeenCalled();
    expect(services.browse).not.toHaveBeenCalled();
  });

  it('uses viewer-aware shared semantic retrieval alongside lexical catalogue search', async () => {
    products.search.mockResolvedValue([]);
    unifiedSearch.semanticSearch.mockResolvedValue([{
      id: 92, _type: 'product', name: 'Digital voice recorder',
      description: 'Portable audio recording device', stock: 2,
    }]);
    const result = await discovery.discover('I need a voice recorder', 44);
    expect(unifiedSearch.semanticSearch).toHaveBeenCalledWith('security camera', 44);
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 92, title: 'Digital voice recorder', type: 'product' }),
    ]));
  });

  it.each([
    {
      domain: 'people', type: 'profile', row: { id: 31, ownerId: 77, displayName: 'Asha Services', location: 'Dar es Salaam', intentRef: { destination: 'CommerceProfile-77' } },
      destination: 'CommerceProfile-77',
    },
    {
      domain: 'moment', type: 'moment', row: { id: 32, caption: 'Community clean-up this weekend', text: 'Join our neighbourhood clean-up.' , intentRef: { destination: 'Home' } },
      destination: 'Home',
    },
    {
      domain: 'transport', type: 'transport_route', row: { id: 33, routeName: 'Kariakoo to Mbagala', fromCity: 'Kariakoo', toCity: 'Mbagala', intentRef: { destination: 'Search' } },
      destination: 'Search',
    },
  ])('renders shared semantic $type results as recommendations', async ({ domain, type, row, destination }) => {
    parser.parse.mockResolvedValue({ domain, keywords: 'find it', minPrice: null, maxPrice: null, location: null, category: null });
    unifiedSearch.semanticSearch.mockResolvedValue([{ ...row, _type: type }]);
    const result = await discovery.discover('find it', 12);
    expect(unifiedSearch.semanticSearch).toHaveBeenCalledWith('find it', 12);
    expect(result?.answered).toBe(true);
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: row.id, type, destination }),
    ]));
    if (type === 'profile') expect(result?.recommendations?.[0].sellerName).toBe('Asha Services');
    if (type === 'transport_route') expect(result?.recommendations?.[0].facts).toContain('Kariakoo → Mbagala');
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

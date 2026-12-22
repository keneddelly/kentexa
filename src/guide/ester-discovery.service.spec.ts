import { EsterDiscoveryService } from './ester-discovery.service';

describe('EsterDiscoveryService', () => {
  const parser = { parse: jest.fn() };
  const categorySuggestion = { suggest: jest.fn(), suggestService: jest.fn() };
  const commerceProfiles = { search: jest.fn() };
  const unifiedSearch = { semanticSearch: jest.fn() };
  const products = { search: jest.fn() };
  const classifieds = { search: jest.fn() };
  const services = { browse: jest.fn() };
  const db = { query: jest.fn() };
  let discovery: EsterDiscoveryService;

  beforeEach(() => {
    jest.clearAllMocks();
    discovery = new EsterDiscoveryService(
      parser as any, unifiedSearch as any, products as any,
      classifieds as any, services as any, db as any, categorySuggestion as any,
      commerceProfiles as any,
    );
    parser.parse.mockResolvedValue({ domain: 'product', keywords: 'security camera', minPrice: null, maxPrice: null, location: null, category: null });
    categorySuggestion.suggest.mockImplementation(({ title }: { title: string }) => {
      const q = title.toLowerCase();
      if (/camera|kamera/.test(q)) return Promise.resolve({ category: 'electronics', subcategory: 'cameras', confidence: 'high' });
      if (/voice recorder|dictaphone|audio recorder|kinasa sauti/.test(q)) return Promise.resolve({ category: 'electronics', subcategory: 'voice_recorders', confidence: 'high' });
      if (/simu|smartphone|\bphone\b/.test(q)) return Promise.resolve({ category: 'electronics', subcategory: 'smartphones', confidence: 'high' });
      if (/laptop/.test(q)) return Promise.resolve({ category: 'electronics', subcategory: 'laptops', confidence: 'high' });
      if (/saa|watch/.test(q)) return Promise.resolve({ category: 'fashion', subcategory: 'watches', confidence: 'high' });
      return Promise.resolve({ category: 'general', subcategory: '', confidence: 'low' });
    });
    categorySuggestion.suggestService.mockResolvedValue({ category: 'ufundi', subcategory: 'umeme', confidence: 'high' });
    products.search.mockResolvedValue([{
      id: 81, name: 'Home security camera', basePrice: 85000, displayPrice: 80000,
      images: ['https://example.com/camera.jpg'], description: 'Indoor camera with night vision.',
      features: ['Night vision'], specs: { resolution: '2K' }, commerceProfile: { id: 900, displayName: 'Example Store' }, seller: { id: 21, storeName: 'Example Store' },
    }]);
    classifieds.search.mockResolvedValue([]);
    services.browse.mockResolvedValue({ ads: [], total: 0 });
    unifiedSearch.semanticSearch.mockResolvedValue([]);
    commerceProfiles.search.mockResolvedValue([]);
    db.query.mockResolvedValue([]);
  });

  it('returns grounded product cards and preserves the live catalogue search', async () => {
    const result = await discovery.discover('I need to buy a camera for home security');
    expect(categorySuggestion.suggest).toHaveBeenCalledWith({ title: 'I need to buy a camera for home security' });
    expect(products.search).toHaveBeenCalledWith('security camera', {
      minPrice: undefined, maxPrice: undefined, location: undefined, category: 'electronics', subcategory: 'cameras',
    });
    expect(result?.answered).toBe(true);
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: 81, type: 'product', title: 'Home security camera', price: 80000,
        sellerName: 'Example Store', sellerDestination: 'CommerceProfile-21', sellerCommerceProfileId: 900, sellerViewLabel: 'Visit Store', imageUrl: 'https://example.com/camera.jpg',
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
    expect(categorySuggestion.suggest).toHaveBeenCalledWith({ title: question });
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

  it('routes service searches correctly when the AI search parser is unavailable', async () => {
    parser.parse.mockRejectedValue(new Error('parser unavailable'));

    await discovery.discover('I need an electrician');

    expect(services.browse).toHaveBeenCalledWith(expect.objectContaining({ q: 'I need an electrician' }));
    expect(products.search).not.toHaveBeenCalled();
  });

  it('routes seller searches to business profiles when the AI search parser is unavailable', async () => {
    parser.parse.mockRejectedValue(new Error('parser unavailable'));

    await discovery.discover('find camera sellers');

    expect(commerceProfiles.search).toHaveBeenCalled();
    expect(products.search).not.toHaveBeenCalled();
  });

  it('uses viewer-aware shared semantic retrieval alongside lexical catalogue search', async () => {
    products.search.mockResolvedValue([]);
    unifiedSearch.semanticSearch.mockResolvedValue([{
      id: 92, _type: 'product', name: 'Digital voice recorder', category: 'electronics',
      subcategory: 'voice_recorders', description: 'Portable audio recording device', stock: 2,
    }]);
    const result = await discovery.discover('I need a voice recorder', 44);
    expect(unifiedSearch.semanticSearch).toHaveBeenCalledWith('voice recorder', 44);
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


  it('discovers published series and links to the real series page', async () => {
    parser.parse.mockResolvedValue({ domain: 'all', keywords: 'business leadership', minPrice: null, maxPrice: null, location: null, category: null });
    db.query
      .mockResolvedValueOnce([{ id: 51, title: 'Business Leadership', description: 'Lessons for founders', imageUrl: 'https://example.com/series.jpg', publisher: 'Kentexa', episodes: 8, followers: 24, views: 310 }])
      .mockResolvedValueOnce([]);
    const result = await discovery.discover('recommend a series about business leadership');
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 51, type: 'series', title: 'Business Leadership', destination: 'Series-51', imageUrl: 'https://example.com/series.jpg', viewLabel: 'Read series' }),
    ]));
  });

  it('discovers public articles and links to the actual post page', async () => {
    parser.parse.mockResolvedValue({ domain: 'all', keywords: 'personal finance', minPrice: null, maxPrice: null, location: null, category: null });
    db.query
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 62, title: 'Managing Personal Finance', body: 'A practical guide to saving and budgeting.', imageUrl: 'https://example.com/article.jpg', publisher: 'Kentexa', viewCount: 190, topic: 'finance' }]);
    const result = await discovery.discover('recommend an article about personal finance');
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 62, type: 'article', title: 'Managing Personal Finance', destination: 'PostDetail-62', imageUrl: 'https://example.com/article.jpg', viewLabel: 'Read article' }),
    ]));
  });

  it('keeps a phone request inside Kentexa smartphones even when AI misclassifies it', async () => {
    parser.parse.mockResolvedValue({
      domain: 'product', keywords: 'security camera', minPrice: null,
      maxPrice: null, location: null, category: 'security',
    });
    products.search.mockResolvedValue([]);
    unifiedSearch.semanticSearch.mockResolvedValue([{
      id: 91, _type: 'product', name: 'Security camera',
      category: 'electronics', subcategory: 'cameras',
    }]);

    const result = await discovery.discover('Nataka simu');
    expect(categorySuggestion.suggest).toHaveBeenCalledWith({ title: 'Nataka simu' });
    expect(products.search).toHaveBeenCalledWith('simu', expect.objectContaining({
      category: 'electronics', subcategory: 'smartphones',
    }));
    expect(classifieds.search).not.toHaveBeenCalled();
    expect(services.browse).not.toHaveBeenCalled();
    expect(result?.recommendations).toEqual([]);
  });

  it('maps Swahili and English category phrases to the real Kentexa subcategories', async () => {
    for (const [question, category, subcategory] of [
      ['Nataka simu', 'electronics', 'smartphones'],
      ['I need a laptop', 'electronics', 'laptops'],
      ['Natafuta kinasa sauti', 'electronics', 'voice_recorders'],
      ['Nataka saa', 'fashion', 'watches'],
    ]) {
      products.search.mockClear();
      await discovery.discover(question);
      expect(products.search).toHaveBeenCalledWith(question.replace(/^(Nataka|Natafuta|I need a)\s+/i, ''), expect.objectContaining({ category, subcategory }));
    }
  });

  it('uses the shared listing classifier for secondhand classifieds', async () => {
    parser.parse.mockResolvedValue({ domain: 'classified', keywords: 'used car', minPrice: null, maxPrice: null, location: null, category: null });
    categorySuggestion.suggest.mockResolvedValue({ category: 'vehicles', subcategory: 'cars', confidence: 'high' });
    products.search.mockResolvedValue([]);
    classifieds.search.mockResolvedValue([{ id: 121, title: 'Used Toyota', category: 'vehicles', subcategory: 'cars', description: 'Used car' }]);
    const result = await discovery.discover('Natafuta gari used');
    expect(classifieds.search).toHaveBeenCalledWith('gari used', expect.objectContaining({
      category: 'vehicles', subcategory: 'cars',
    }));
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 121, type: 'classified' }),
    ]));
  });

  it('classifies service requests using Kentexa service categories and filters subcategory', async () => {
    parser.parse.mockResolvedValue({ domain: 'service', keywords: 'electrician', minPrice: null, maxPrice: null, location: 'Dar es Salaam', category: null });
    categorySuggestion.suggestService.mockResolvedValue({ category: 'ufundi', subcategory: 'umeme', confidence: 'high' });
    services.browse.mockResolvedValue({ ads: [{ id: 131, title: 'Fundi umeme', category: 'ufundi', subcategory: 'umeme', description: 'Electrical installation and repair' }], total: 1 });
    const result = await discovery.discover('Nahitaji fundi wa umeme');
    expect(categorySuggestion.suggestService).toHaveBeenCalledWith({ title: 'Nahitaji fundi wa umeme' });
    expect(services.browse).toHaveBeenCalledWith(expect.objectContaining({
      q: 'fundi umeme', category: 'ufundi', subcategory: 'umeme',
    }));
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 131, type: 'service' }),
    ]));
  });

  it('restricts business discovery to actual business profiles', async () => {
    parser.parse.mockResolvedValue({ domain: 'business', keywords: 'transport companies', minPrice: null, maxPrice: null, location: null, category: null });
    unifiedSearch.semanticSearch.mockResolvedValue([
      { id: 141, ownerId: 10, type: 'business', displayName: 'Kariakoo Transport Ltd', bio: 'Cargo transport company', _type: 'profile' },
      { id: 142, ownerId: 11, type: 'personal', displayName: 'Asha', bio: 'Transport enthusiast', _type: 'profile' },
    ]);
    const result = await discovery.discover('Natafuta kampuni za usafirishaji');
    expect(result?.recommendations).toEqual([
      expect.objectContaining({ id: 141, type: 'profile', title: 'Kariakoo Transport Ltd' }),
    ]);
  });

  it('routes clear product, service, and business requests when the AI parser returns all', async () => {
    parser.parse.mockResolvedValue({
      domain: 'all', keywords: 'camera', minPrice: null,
      maxPrice: null, location: null, category: null,
    });
    products.search.mockResolvedValue([]);
    const productResult = await discovery.discover('I need a camera');
    expect(categorySuggestion.suggest).toHaveBeenCalledWith({ title: 'I need a camera' });
    expect(products.search).toHaveBeenCalledWith('camera', expect.objectContaining({
      category: 'electronics', subcategory: 'cameras',
    }));
    expect(productResult?.featureKeys).toContain('live_discovery');

    jest.clearAllMocks();
    parser.parse.mockResolvedValue({
      domain: 'all', keywords: 'fundi umeme', minPrice: null,
      maxPrice: null, location: null, category: null,
    });
    categorySuggestion.suggestService.mockResolvedValue({
      category: 'ufundi', subcategory: 'umeme', confidence: 'high',
    });
    services.browse.mockResolvedValue({ ads: [], total: 0 });
    await discovery.discover('Nahitaji fundi wa umeme');
    expect(categorySuggestion.suggestService).toHaveBeenCalledWith({ title: 'Nahitaji fundi wa umeme' });
    expect(services.browse).toHaveBeenCalledWith(expect.objectContaining({
      q: 'fundi umeme', category: 'ufundi', subcategory: 'umeme',
    }));
    expect(products.search).not.toHaveBeenCalled();

    jest.clearAllMocks();
    parser.parse.mockResolvedValue({
      domain: 'all', keywords: 'kampuni usafirishaji', minPrice: null,
      maxPrice: null, location: null, category: null,
    });
    unifiedSearch.semanticSearch.mockResolvedValue([{
      id: 151, ownerId: 12, type: 'business', displayName: 'Dar Transport',
      bio: 'Transport company', _type: 'profile',
    }]);
    const businessResult = await discovery.discover('Natafuta kampuni za usafirishaji');
    expect(businessResult?.recommendations).toEqual([
      expect.objectContaining({ id: 151, type: 'profile', title: 'Dar Transport' }),
    ]);
  });

  it('searches real business profiles directly and preserves the exact profile identity', async () => {
    parser.parse.mockResolvedValue({
      domain: 'business', keywords: 'camera suppliers', minPrice: null,
      maxPrice: null, location: 'Kariakoo', category: null,
    });
    commerceProfiles.search.mockResolvedValue([{
      id: 701, ownerId: 44, type: 'business', displayName: 'Kariakoo Camera House',
      username: 'kariakoo_cameras', bio: 'Wholesale and retail security cameras',
      category: 'Electronics', location: 'Kariakoo, Dar es Salaam',
      photoUrl: 'https://example.com/store.jpg', isVerified: true, followersCount: 12,
    }]);
    unifiedSearch.semanticSearch.mockResolvedValue([]);
    const result = await discovery.discover('Find camera suppliers in Kariakoo');
    expect(commerceProfiles.search).toHaveBeenCalledWith('camera suppliers', 30, 'Kariakoo');
    expect(result?.recommendations).toEqual([
      expect.objectContaining({
        id: 701,
        type: 'profile',
        title: 'Kariakoo Camera House',
        sellerDestination: 'CommerceProfile-44',
        sellerCommerceProfileId: 701,
        destination: 'CommerceProfile-44',
        location: 'Kariakoo, Dar es Salaam',
      }),
    ]);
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
  it('routes seller and supplier wording to business profiles, not product listings', async () => {
    parser.parse.mockResolvedValue({
      domain: 'all', keywords: 'kamera', minPrice: null,
      maxPrice: null, location: null, category: null,
    });
    unifiedSearch.semanticSearch.mockResolvedValue([{
      id: 161, ownerId: 21, type: 'business', displayName: 'BIS',
      bio: 'Camera seller in Dar es Salaam', _type: 'profile',
    }]);
    for (const question of ['Natafuta wauzaji wa kamera', 'Find camera suppliers']) {
      products.search.mockClear();
      const result = await discovery.discover(question);
      expect(products.search).not.toHaveBeenCalled();
      expect(result?.recommendations).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 161, type: 'profile', title: 'BIS' }),
      ]));
    }
  });

  it('routes common service-provider wording to service ads when parser falls back to all', async () => {
    parser.parse.mockResolvedValue({
      domain: 'all', keywords: 'fundi umeme', minPrice: null,
      maxPrice: null, location: 'Kariakoo', category: null,
    });
    categorySuggestion.suggestService.mockResolvedValue({
      category: 'ufundi', subcategory: 'umeme', confidence: 'high',
    });
    services.browse.mockResolvedValue({ ads: [{
      id: 171, title: 'Fundi umeme Kariakoo', category: 'ufundi',
      subcategory: 'umeme', description: 'Electrical repairs',
    }], total: 1 });
    const result = await discovery.discover('Nahitaji mtoa huduma wa umeme Kariakoo');
    expect(services.browse).toHaveBeenCalledWith(expect.objectContaining({
      q: 'fundi umeme', city: 'Kariakoo', category: 'ufundi', subcategory: 'umeme',
    }));
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 171, type: 'service' }),
    ]));
  });


  it('reads the exact product title returned by the catalogue', async () => {
    parser.parse.mockResolvedValue({ domain: 'product', keywords: 'A9 Mini WiFi Hidden Camera', minPrice: null, maxPrice: null, location: null, category: null });
    products.search.mockResolvedValue([{ id: 181, name: 'A9 Mini WiFi Hidden Camera', description: 'Compact home security camera', basePrice: 30000 }]);

    const result = await discovery.discover('Find A9 Mini WiFi Hidden Camera');

    expect(products.search).toHaveBeenCalledWith('A9 Mini WiFi Hidden Camera', expect.any(Object));
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 181, type: 'product', title: 'A9 Mini WiFi Hidden Camera' }),
    ]));
  });

  it('reads the exact classified title returned by the classifieds catalogue', async () => {
    parser.parse.mockResolvedValue({ domain: 'classified', keywords: 'Toyota Premio 2012', minPrice: null, maxPrice: null, location: null, category: null });
    categorySuggestion.suggest.mockResolvedValue({ category: 'vehicles', subcategory: 'cars', confidence: 'high' });
    classifieds.search.mockResolvedValue([{ id: 182, title: 'Toyota Premio 2012', description: 'Well maintained vehicle', price: 18000000 }]);

    const result = await discovery.discover('Find Toyota Premio 2012');

    expect(classifieds.search).toHaveBeenCalledWith('Toyota Premio 2012', expect.any(Object));
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 182, type: 'classified', title: 'Toyota Premio 2012' }),
    ]));
  });

  it('reads the exact service title returned by the services catalogue', async () => {
    parser.parse.mockResolvedValue({ domain: 'service', keywords: 'Solar installation and maintenance', minPrice: null, maxPrice: null, location: null, category: null });
    categorySuggestion.suggestService.mockResolvedValue({ category: 'ufundi', subcategory: 'umeme', confidence: 'high' });
    services.browse.mockResolvedValue({ ads: [{ id: 183, title: 'Solar installation and maintenance', description: 'Residential solar systems' }], total: 1 });

    const result = await discovery.discover('Find Solar installation and maintenance');

    expect(services.browse).toHaveBeenCalledWith(expect.objectContaining({ q: 'Solar installation and maintenance' }));
    expect(result?.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 183, type: 'service', title: 'Solar installation and maintenance' }),
    ]));
  });

});

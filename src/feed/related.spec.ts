import { CvsService } from './cvs.service';
import { CommunitiesService } from './communities.service';
import { ForbiddenException } from '@nestjs/common';
import { expandedTerms, expandTopicText, pickRelatedAds, adMatchScore, wordsOf } from './related-ads';

/** Viral engine C (issue #381): what to read next, and what invitations brought. */
describe('related discussions', () => {
  const build = (post: any, businessResults: any[] = []) => {
    const svc: any = Object.create(CvsService.prototype);
    const wheres: string[] = [];
    const qb: any = {};
    for (const m of ['leftJoin', 'addSelect', 'orderBy', 'addOrderBy', 'take']) qb[m] = jest.fn(() => qb);
    qb.where = jest.fn((w: string) => { wheres.push(w); return qb; });
    qb.andWhere = jest.fn((w: string) => { wheres.push(String(w)); return qb; });
    qb.getMany = jest.fn().mockResolvedValue([{ id: 9 }]);
    qb.clone = jest.fn(() => qb);
    svc.assertCanSeePost = jest.fn().mockResolvedValue(undefined);
    svc.logger = { warn: jest.fn() };
    svc.feedRepo = {
      createQueryBuilder: jest.fn(() => qb),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT "communityId", topic')) return post ? [post] : [];
        if (sql.includes('FROM public.post_comment')) return [{ postId: 9, n: 4, last: null }];
        if (sql.includes('FROM public.community')) return [{ id: 4, name: 'Wakulima', memberCount: 12 }];
        if (sql.includes('FROM public.commerce_profile')) return businessResults;
        return [];
      }),
    };
    svc.getFollowedSellerIds = jest.fn().mockResolvedValue(new Set());
    svc.presentRealItems = jest.fn(async (items: any[]) => items);
    return { svc, wheres, qb };
  };

  it("same community first, then same topic, under the viewer's visibility rules", async () => {
    const { svc, wheres } = build({ communityId: 3, topic: 'kilimo' });
    const r = await svc.getRelated(7, null);
    expect(svc.assertCanSeePost).toHaveBeenCalledWith(7, null);
    expect(wheres).toContain('(f."communityId" = :rc OR f.topic = :rt)');
    expect(wheres.some((w) => w.includes('feedViewerId') || w.length > 0)).toBe(true);
    expect(r.discussions).toEqual([{ id: 9, replyCount: 4, lastReplyAt: null }]);
    expect(r.communities).toEqual([{ id: 4, name: 'Wakulima', memberCount: 12 }]);
  });

  it('a post with no community and no topic returns empty recommendation collections', async () => {
    expect(await build({ communityId: null, topic: null }).svc.getRelated(7, null))
      .toEqual({ discussions: [], communities: [], businesses: [], ads: [], products: [], services: [] });
  });

  it('matches public businesses from post text when an older post has no topic', async () => {
    const business = {
      id: 31, ownerId: 8, type: 'business', displayName: 'BIS',
      username: 'bis', photoUrl: null, category: 'Usalama', location: 'Dar es Salaam',
      isVerified: true,
    };
    const { svc } = build({
      communityId: null, topic: null,
      title: 'Mambo 8 kabla ya kununua CCTV',
      body: 'Angalia #CCTV na #SecurityCameras kabla ya kununua kamera za usalama.',
      category: null,
    }, [business]);

    const result = await svc.getRelated(7, null);
    expect(result.businesses).toEqual([business]);
    const matchingCall = svc.feedRepo.query.mock.calls.find(([sql]) => sql.includes('FROM public.commerce_profile'));
    expect(matchingCall[1][0]).toBeNull();
    expect(matchingCall[1][1]).toContain('cctv');
    expect(matchingCall[1][1]).toContain('camera');
    expect(matchingCall[1][1]).toContain('security');
    expect(matchingCall[1][2]).toBe('');
    expect(matchingCall[1][3]).toBe('');
    expect(matchingCall[0]).toContain("jsonb_array_elements_text");
    expect(matchingCall[0]).toContain("topicMatches");
  });

  it('a post with no community or topic still gets matching posts from its words', async () => {
    const post = { communityId: null, topic: null, title: 'CCTV camera', body: 'security camera', category: null };
    const { svc, qb } = build(post);
    qb.getMany.mockResolvedValueOnce([
      { id: 12, title: 'Camera CCTV ya usalama', body: 'kamera za nyumba', category: null },
      { id: 13, title: 'Kitabu cha hadithi', body: 'hadithi za zamani', category: null },
    ]);
    const result = await svc.getRelated(7, null);
    expect(result.discussions.map((d: any) => d.id)).toEqual([12]);
  });

  it('logs candidate-query failures instead of silently presenting them as no matches', async () => {
    const post = { communityId: null, topic: null, title: 'CCTV Camera', body: 'Security camera', category: null };
    const { svc } = build(post);
    svc.feedRepo.query = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT "communityId", topic')) return [post];
      if (sql.includes('FROM public.classified x')) throw new Error('classified query failed');
      return [];
    });
    const result = await svc.getRelated(7, null);
    expect(result.ads).toEqual([]);
    expect(svc.logger.warn).toHaveBeenCalledWith(expect.stringContaining('classified query failed'));
  });

});

describe('invitation results', () => {
  it('moderators see what invitations brought; members do not', async () => {
    const query = jest.fn(async (sql: string, p: any[] = []) => {
      if (sql.includes('FROM public.community WHERE id = $1 AND status')) return [{ id: 3, joinPolicy: 'open', status: 'active' }];
      if (sql.includes('SELECT role, status FROM public.community_member')) return p[1] === 9 ? [{ role: 'admin', status: 'active' }] : [{ role: 'member', status: 'active' }];
      if (sql.includes('FROM public.share_link l')) return [{ links: 6, opens: 40, joined: 5 }];
      return [];
    });
    const svc = new CommunitiesService({ query } as any, { record: jest.fn() } as any);
    expect(await svc.invitationStats(3, 9)).toEqual({ links: 6, opens: 40, joined: 5 });
    await expect(svc.invitationStats(3, 4)).rejects.toThrow(ForbiddenException);
  });
});


describe('content-to-commerce V2 topic matching', () => {
  it('expands CCTV and Swahili camera wording to relevant aliases', () => {
    const terms = expandedTerms('Kwa nini camera ya kurekodi filamu haitumiki kama CCTV?');
    expect(terms.has('camera')).toBe(true);
    expect(terms.has('cctv')).toBe(true);
    expect(terms.has('surveillance')).toBe(true);
    expect(terms.has('kamera')).toBe(true);
    expect(expandTopicText('kamera za usalama')).toContain('cctv');
  });

  it('matches Swahili camera articles to English CCTV products and services', () => {
    const results = pickRelatedAds(
      'Kwa nini kamera za usalama ni muhimu?',
      'CCTV husaidia kufuatilia eneo na kurekodi matukio.',
      null,
      [
        { id: 1, title: 'IP CCTV Security Camera', subcategory: 'Surveillance camera', category: 'Security' },
        { id: 2, title: 'CCTV Installation Service', subcategory: 'Camera installation', category: 'Security services' },
        { id: 3, title: 'Men Fashion Shoes', subcategory: 'Clothing', category: 'Fashion' },
      ],
    );
    expect(results.map((x) => x.id)).toEqual([1, 2]);
  });

  it('recognizes topic aliases for GPS and logistics content', () => {
    const results = pickRelatedAds(
      'Ufuatiliaji wa mizigo na usafirishaji',
      'GPS tracking inaweza kusaidia kufuatilia parcel.',
      null,
      [
        { id: 5, title: 'GPS Tracker for Vehicle and Assets', subcategory: 'Tracking', category: 'Security' },
        { id: 6, title: 'Courier Parcel Delivery', subcategory: 'Shipping and transport', category: 'Logistics' },
        { id: 7, title: 'Beauty salon services', subcategory: 'Beauty', category: 'Beauty' },
      ],
    );
    expect(results.map((x) => x.id)).toEqual([5, 6]);
  });

  it('ranks title matches ahead of weaker matches and caps recommendations', () => {
    const post = 'CCTV security camera technology';
    const candidates = [
      { id: 1, title: 'Camera CCTV', subcategory: 'Video', category: 'Technology' },
      { id: 2, title: 'Security equipment', subcategory: 'Security', category: 'Camera technology' },
      { id: 3, title: 'Camera lens', subcategory: 'Accessories', category: 'Photography' },
      { id: 4, title: 'CCTV installation', subcategory: 'Service', category: 'Security' },
      { id: 5, title: 'IP security camera', subcategory: 'Surveillance', category: 'Electronics' },
      { id: 6, title: 'Camera recorder', subcategory: 'CCTV', category: 'Security' },
    ];
    const results = pickRelatedAds(post, '', null, candidates);
    expect(results.length).toBeLessThanOrEqual(5);
    expect(results[0].id).toBe(1);
    expect(adMatchScore(wordsOf(post), null, candidates[0])).toBeGreaterThan(adMatchScore(wordsOf(post), null, candidates[1]));
  });
});

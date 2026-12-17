import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

const SURFACES = new Set(['wafuate', 'gundua', 'jumuiya']);
const TARGETS = new Set(['profile', 'product', 'service', 'community']);
const LIMIT = 24;

type Candidate = {
  type: string; id: number; title: string; subtitle: string; imageUrl: string | null;
  page: string; param: string; topic: string; popularity: number; createdAt: Date | string;
  ownerId?: number; reason?: string; score?: number;
};

@Injectable()
export class RecommendationsService {
  constructor(private readonly db: DataSource) {}

  async preferences(userId: number) {
    const rows = await this.db.query(
      'SELECT personalized_enabled AS "personalizedEnabled" FROM public.recommendation_preference WHERE user_id = $1',
      [userId],
    );
    return { personalizedEnabled: rows[0]?.personalizedEnabled !== false };
  }

  async setPersonalization(userId: number, enabled: boolean) {
    await this.db.query(
      `INSERT INTO public.recommendation_preference (user_id, personalized_enabled, updated_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET personalized_enabled = EXCLUDED.personalized_enabled, updated_at = NOW()`,
      [userId, enabled],
    );
    return { personalizedEnabled: enabled };
  }

  async forUser(userId: number, surface: string) {
    if (!SURFACES.has(surface)) throw new BadRequestException('INVALID_RECOMMENDATION_SURFACE');
    const prefs = userId > 0 ? await this.preferences(userId) : { personalizedEnabled: false };
    const personalized = prefs.personalizedEnabled;
    const [events, own, follows] = await Promise.all([
      personalized ? this.db.query(
        `SELECT kind, "targetType" AS "targetType", "targetId" AS "targetId", query
           FROM public.behaviour_event
          WHERE "userId" = $1 AND "createdAt" >= NOW() - INTERVAL '30 days'
          ORDER BY "createdAt" DESC LIMIT 250`, [userId],
      ).catch(() => []) : Promise.resolve([]),
      this.db.query('SELECT id FROM public.commerce_profile WHERE "ownerId" = $1', [userId]).catch(() => []),
      this.db.query('SELECT "commerceProfileId" AS id FROM public.commerce_profile_follow WHERE "followerId" = $1', [userId]).catch(() => []),
    ]);
    const ownIds = new Set(own.map((x: any) => Number(x.id)));
    const followedIds = new Set(follows.map((x: any) => Number(x.id)));
    const interests = await this.buildInterests(events);
    const candidates: Candidate[] = [];

    if (surface === 'wafuate' || surface === 'gundua') {
      const profiles = await this.db.query(
        `SELECT id, "ownerId" AS "ownerId", type::text AS type, username, "displayName" AS title,
                COALESCE(category, '') AS topic, COALESCE(bio, '') AS subtitle,
                "photoUrl" AS "imageUrl", "followersCount" AS popularity, "createdAt" AS "createdAt"
           FROM public.commerce_profile
          WHERE status::text = 'active' AND "hiddenFromPublic" = false
            AND type::text IN ('personal','business','service_provider')
            AND "ownerId" <> $1
          ORDER BY "followersCount" DESC, "createdAt" DESC LIMIT 100`, [userId],
      ).catch(() => []);
      for (const p of profiles) {
        if (ownIds.has(Number(p.id)) || followedIds.has(Number(p.id))) continue;
        candidates.push({ type: 'profile', id: Number(p.id), title: p.title || p.username,
          subtitle: p.subtitle || p.topic || '', imageUrl: p.imageUrl || null,
          page: 'CommerceProfile', param: String(p.ownerId), topic: p.topic || '',
          popularity: Number(p.popularity || 0), createdAt: p.createdAt, ownerId: Number(p.ownerId) });
      }

      if (surface === 'gundua') {
        const products = await this.db.query(
          `SELECT p.id, p.name AS title, COALESCE(p.category, '') AS topic,
                  COALESCE(p.description, '') AS subtitle, p.images, p."salesCount" AS popularity,
                  p."createdAt" AS "createdAt", p."commerceProfileId" AS "commerceProfileId"
             FROM public.product p
             LEFT JOIN public.commerce_profile cp ON cp.id = p."commerceProfileId"
            WHERE p."isActive" = true AND p."isAvailable" = true AND p."availableOnline" = true
              AND p."sellerId" <> $1
              AND (p."commerceProfileId" IS NULL OR (cp.status::text = 'active' AND cp."hiddenFromPublic" = false))
            ORDER BY p."salesCount" DESC, p."createdAt" DESC LIMIT 100`, [userId],
        ).catch(() => []);
        for (const p of products) {
          const images = Array.isArray(p.images) ? p.images : String(p.images || '').split(',').filter(Boolean);
          candidates.push({ type: 'product', id: Number(p.id), title: p.title, subtitle: p.subtitle || '',
            imageUrl: images[0] || null, page: 'ProductDetail', param: String(p.id), topic: p.topic || '',
            popularity: Number(p.popularity || 0), createdAt: p.createdAt });
        }

        const services = await this.db.query(
          `SELECT s.id, s.title, s.description AS subtitle, s.category::text AS topic,
                  s.images, s.rating AS popularity, s."createdAt" AS "createdAt"
             FROM public.service_ad s
             LEFT JOIN public.commerce_profile cp ON cp.id = s."commerceProfileId"
            WHERE s.status::text = 'active' AND s."isAvailableForBooking" = true
              AND s."providerId" <> $1
              AND (s."commerceProfileId" IS NULL OR (cp.status::text = 'active' AND cp."hiddenFromPublic" = false))
            ORDER BY s.rating DESC, s."createdAt" DESC LIMIT 100`, [userId],
        ).catch(() => []);
        for (const s of services) {
          const images = Array.isArray(s.images) ? s.images : String(s.images || '').split(',').filter(Boolean);
          candidates.push({ type: 'service', id: Number(s.id), title: s.title, subtitle: s.subtitle || '',
            imageUrl: images[0] || null, page: 'ServiceDetail', param: String(s.id), topic: s.topic || '',
            popularity: Number(s.popularity || 0), createdAt: s.createdAt });
        }
      }
    }

    if (surface === 'jumuiya' || surface === 'gundua') {
      const communities = await this.db.query(
        `SELECT c.id, c.name AS title, COALESCE(c.purpose, '') AS subtitle,
                COALESCE(c."topicKey", '') AS topic, c."createdAt" AS "createdAt"
           FROM public.community c
          WHERE c.status::text = 'active'
            AND NOT EXISTS (SELECT 1 FROM public.community_member cm
                             WHERE cm."communityId" = c.id AND cm."userId" = $1
                               AND cm.status IN ('active','pending'))
          ORDER BY c."createdAt" DESC LIMIT 100`, [userId],
      ).catch(() => []);
      for (const c of communities) {
        candidates.push({ type: 'community', id: Number(c.id), title: c.title, subtitle: c.subtitle,
          imageUrl: null, page: 'Community', param: String(c.id), topic: c.topic || '',
          popularity: 0, createdAt: c.createdAt });
      }
    }

    const ordered = candidates.map((c) => {
      const topic = String(c.topic || '').toLowerCase();
      const text = (String(c.title || '') + ' ' + String(c.subtitle || '') + ' ' + topic).toLowerCase();
      const matched = personalized ? interests.terms.find((term) => term.length > 2 && (text.includes(term) || topic.includes(term))) : null;
      const kindBoost = personalized ? (interests.kinds[c.type] || 0) : 0;
      const score = (matched ? 100 : 0) + kindBoost * 8 + Math.min(c.popularity, 100) * 0.15
        + Math.max(0, 30 - Math.floor((Date.now() - new Date(c.createdAt).getTime()) / 86400000)) * 0.2
        + (Math.random() * 0.01);
      const reason = matched ? 'Kwa sababu umeonyesha kuvutiwa na ' + matched
        : personalized && kindBoost > 0 ? 'Kwa sababu umetazama aina hii ya maudhui'
        : c.type === 'community' ? 'Jumuiya ya umma ya kugundua'
        : c.type === 'profile' ? 'Wasifu wa umma wa kufuatilia'
        : 'Maudhui mapya ya kugundua';
      return { ...c, score, reason };
    }).sort((a, b) => b.score - a.score);
    // Keep Gundua useful across Kentexa's different identities and listing types.
    const selected = surface === 'gundua'
      ? ['profile', 'product', 'service', 'community'].flatMap((type) => ordered.filter((item) => item.type === type).slice(0, 6))
      : ordered.slice(0, LIMIT);
    const selectedIds = new Set(selected.map((item) => item.type + ':' + item.id));
    if (selected.length < LIMIT) {
      for (const item of ordered) {
        if (selected.length >= LIMIT) break;
        if (!selectedIds.has(item.type + ':' + item.id)) selected.push(item);
      }
    }
    const ranked = selected.slice(0, LIMIT).map((c, index) => ({
      type: c.type, id: c.id, title: c.title, subtitle: c.subtitle,
      imageUrl: c.imageUrl, reason: c.reason, rank: index + 1,
      actionPage: c.page, actionParam: c.param,
    }));

    return { surface, personalized, items: ranked };
  }

  private async buildInterests(events: any[]) {
    const terms = new Set<string>();
    const kinds: Record<string, number> = {};
    const grouped: Record<string, number[]> = {};
    for (const event of events) {
      if (event.kind === 'SEARCH' && event.query) {
        String(event.query).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2).forEach((x) => terms.add(x));
      }
      if (event.kind === 'VIEW' && event.targetType) {
        const type = String(event.targetType);
        kinds[type] = (kinds[type] || 0) + 1;
        const id = Number(event.targetId);
        if (Number.isInteger(id) && id > 0) (grouped[type] ||= []).push(id);
      }
    }
    const jobs: Promise<any[]>[] = [];
    if (grouped.profile?.length) jobs.push(this.db.query('SELECT category AS topic, "aiKeywords" AS keywords FROM public.commerce_profile WHERE id = ANY($1)', [[...new Set(grouped.profile)]]).catch(() => []));
    if (grouped.product?.length) jobs.push(this.db.query('SELECT category AS topic, name AS title FROM public.product WHERE id = ANY($1)', [[...new Set(grouped.product)]]).catch(() => []));
    if (grouped.service?.length) jobs.push(this.db.query('SELECT category::text AS topic, title FROM public.service_ad WHERE id = ANY($1)', [[...new Set(grouped.service)]]).catch(() => []));
    if (grouped.community?.length) jobs.push(this.db.query('SELECT "topicKey" AS topic, name AS title FROM public.community WHERE id = ANY($1)', [[...new Set(grouped.community)]]).catch(() => []));
    const rows = (await Promise.all(jobs)).flat();
    for (const row of rows) {
      for (const value of [row.topic, row.title, row.keywords]) {
        if (value) String(value).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2).forEach((x) => terms.add(x));
      }
    }
    return { terms: [...terms].slice(0, 40), kinds };
  }

  async recordImpressions(userId: number | null, visitorId: string | null, surface: string, items: any[]) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !Array.isArray(items) || items.length > 30) throw new BadRequestException('INVALID_IMPRESSIONS');
    const valid = items.filter((x) => TARGETS.has(x?.type) && Number.isInteger(Number(x?.id)) && Number(x.id) > 0);
    if (!valid.length) return { recorded: 0 };
    const values: any[] = [];
    const tuples = valid.map((item, i) => {
      const offset = i * 6;
      values.push(userId, visitorId, surface, item.type, Number(item.id), Number(item.rank) || i + 1);
      return '($' + (offset + 1) + ',$' + (offset + 2) + ',$' + (offset + 3) + ',$' + (offset + 4) + ',$' + (offset + 5) + ',$' + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }
  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number | null, visitorId: string | null, surface: string, type: string, id: number) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE ((user_id = $1 AND $1 IS NOT NULL) OR (visitor_id = $2 AND $2 IS NOT NULL))
                       AND surface = $3 AND target_type = $4 AND target_id = $5
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, visitorId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number | null, visitorId: string | null, surface: string, type: string, id: number) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE ((user_id = $1 AND $1 IS NOT NULL) OR (visitor_id = $2 AND $2 IS NOT NULL))
                       AND surface = $3 AND target_type = $4 AND target_id = $5
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, visitorId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number | null, visitorId: string | null, surface: string, type: string, id: number) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE ((user_id = $1 AND $1 IS NOT NULL) OR (visitor_id = $2 AND $2 IS NOT NULL))
                       AND surface = $3 AND target_type = $4 AND target_id = $5
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, visitorId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number | null, visitorId: string | null, surface: string, type: string, id: number) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE ((user_id = $1 AND $1 IS NOT NULL) OR (visitor_id = $2 AND $2 IS NOT NULL))
                       AND surface = $3 AND target_type = $4 AND target_id = $5
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, visitorId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number | null, visitorId: string | null, surface: string, type: string, id: number) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE ((user_id = $1 AND $1 IS NOT NULL) OR (visitor_id = $2 AND $2 IS NOT NULL))
                       AND surface = $3 AND target_type = $4 AND target_id = $5
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, visitorId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, visitor_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number | null, visitorId: string | null, surface: string, type: string, id: number) {
    if ((!userId && !visitorId) || !SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE ((user_id = $1 AND $1 IS NOT NULL) OR (visitor_id = $2 AND $2 IS NOT NULL))
                       AND surface = $3 AND target_type = $4 AND target_id = $5
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, visitorId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 1) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 2) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 3) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 4) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 5) + ',
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}
 + (offset + 6) + ',NOW())';
    });
    await this.db.query(
      'INSERT INTO public.recommendation_impression (user_id, surface, target_type, target_id, rank, shown_at) VALUES ' + tuples.join(','),
      values,
    );
    return { recorded: valid.length };
  }

  async recordClick(userId: number, surface: string, type: string, id: number) {
    if (!SURFACES.has(surface) || !TARGETS.has(type) || !Number.isInteger(id) || id <= 0) throw new BadRequestException('INVALID_RECOMMENDATION_CLICK');
    const rows = await this.db.query(
      `UPDATE public.recommendation_impression SET clicked_at = NOW()
        WHERE id = (SELECT id FROM public.recommendation_impression
                     WHERE user_id = $1 AND surface = $2 AND target_type = $3 AND target_id = $4
                     ORDER BY shown_at DESC LIMIT 1)
        RETURNING id`, [userId, surface, type, id],
    );
    return { recorded: rows.length > 0 };
  }
}

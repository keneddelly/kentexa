/**
 * MyListingStats.js — the seller's or user's summary across their own listings for 30 days:
 * the totals, then each listing with its numbers. Mounted on "my classifieds" and "my services".
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';
import { Tiles } from './ListingStatsCard';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';

export default function MyListingStats({ listingType }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.get('/listing-stats/mine', { params: { type: listingType, days: 30 } }))
      .then((r) => { if (live) setData(r?.data || null); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [listingType]);
  if (!data?.items?.length) return null;
  const totals = data.items.reduce((t, r) => ({
    views: t.views + Number(r.views || 0), uniqueViews: t.uniqueViews + Number(r.uniqueViews || 0),
    inquiries: t.inquiries + Number(r.inquiries || 0), messages: t.messages + Number(r.messages || 0),
  }), { views: 0, uniqueViews: 0, inquiries: 0, messages: 0 });
  return (
    <section data-testid="my-listing-stats" style={{ margin: '12px 16px', padding: 16, borderRadius: 16, border: `1px solid ${LINE}`, background: '#fff', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={{ fontSize: 13, fontWeight: 800, color: INK }}>Takwimu za matangazo yako · siku 30</span>
      <Tiles items={[['Maoni', totals.views], ['Watazamaji wa kipekee', totals.uniqueViews], ['Maswali', totals.inquiries], ['Ujumbe', totals.messages]]} />
      <div style={{ display: 'flex', flexDirection: 'column' }}>
        {data.items.map((r) => (
          <div key={r.id} data-testid={`my-listing-row-${r.id}`} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '8px 0', borderTop: `1px solid ${LINE}` }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 14, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.title}</span>
            <span style={{ fontSize: 13, color: MUTED, whiteSpace: 'nowrap' }}>{Number(r.views || 0)} maoni · {Number(r.inquiries || 0)} maswali</span>
          </div>
        ))}
      </div>
    </section>
  );
}

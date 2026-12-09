/**
 * ListingStatsCard.js — the owner's numbers for one listing (classified or service ad):
 * views, unique viewers, enquiries and messages over the last 30 days, with a daily bar chart.
 * The server answers only the owner (and admins); anyone else gets an error and the card stays hidden.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';
const BLUE = '#1d4ed8';

const num = (n) => Number(n || 0).toLocaleString('en-US');

export function Tiles({ items }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
      {items.map(([label, value]) => (
        <div key={label} style={{ border: `1px solid ${LINE}`, borderRadius: 12, padding: '10px 12px', minWidth: 0, background: '#fff' }}>
          <div style={{ fontSize: 12, color: MUTED }}>{label}</div>
          <div style={{ fontSize: 20, fontWeight: 900, color: INK, overflowWrap: 'anywhere' }}>{num(value)}</div>
        </div>
      ))}
    </div>
  );
}

export function DailyBars({ daily }) {
  if (!daily?.length) return <div style={{ fontSize: 13, color: MUTED }}>Bado hakuna maoni.</div>;
  const max = Math.max(1, ...daily.map((d) => Number(d.views || 0)));
  return (
    <div role="img" aria-label="Maoni kwa siku" style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 64 }}>
      {daily.map((d) => (
        <div key={d.day} title={`${d.day}: ${num(d.views)}`}
          style={{ flex: 1, minWidth: 2, height: `${Math.max(4, (Number(d.views || 0) / max) * 100)}%`, background: BLUE, opacity: 0.85, borderRadius: 3 }} />
      ))}
    </div>
  );
}

export default function ListingStatsCard({ listingType, listingId }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.get(`/listing-stats/${listingType}/${listingId}`, { params: { days: 30 } }))
      .then((r) => { if (live) setData(r?.data || null); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, [listingType, listingId]);
  if (!data) return null;
  return (
    <section data-testid="listing-stats" style={{ margin: '12px 16px', padding: 16, borderRadius: 16, border: `1px solid ${LINE}`, background: '#fff', boxShadow: '0 1px 2px rgba(15,20,25,0.04)', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={{ fontSize: 13, fontWeight: 800, color: INK }}>Takwimu za siku 30</span>
      <Tiles items={[['Maoni', data.views], ['Watazamaji wa kipekee', data.uniqueViews], ['Maswali', data.inquiries], ['Ujumbe', data.messages]]} />
      <DailyBars daily={data.daily} />
    </section>
  );
}

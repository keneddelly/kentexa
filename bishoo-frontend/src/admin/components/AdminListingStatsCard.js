/**
 * AdminListingStatsCard.js — platform totals for classifieds and service ads over 30 days, and the
 * top listings. Counts only, no people (the server returns counts). Admin only.
 */
import React, { useEffect, useState } from 'react';
import api from '../../api/api';

const INK = '#0f1419';
const MUTED = '#536471';
const LINE = '#eff3f4';

export default function AdminListingStatsCard() {
  const [data, setData] = useState(null);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => api.get('/listing-stats/admin/overview', { params: { days: 30 } }))
      .then((r) => { if (live) setData(r?.data || null); })
      .catch(() => { if (live) setData(null); });
    return () => { live = false; };
  }, []);
  if (!data) return null;
  const tiles = [['Maoni', data.views], ['Watazamaji wa kipekee', data.uniqueViews], ['Maswali', data.inquiries], ['Ujumbe', data.messages]];
  return (
    <section data-testid="admin-listing-stats" style={{ background: '#fff', border: `1px solid ${LINE}`, borderRadius: 14, padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span style={{ fontSize: 14, fontWeight: 800, color: INK }}>Matangazo · siku 30</span>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
        {tiles.map(([k, v]) => (
          <div key={k} style={{ minWidth: 0 }}>
            <div style={{ fontSize: 12, color: MUTED }}>{k}</div>
            <div style={{ fontSize: 20, fontWeight: 900, color: INK }}>{Number(v || 0).toLocaleString('en-US')}</div>
          </div>
        ))}
      </div>
      {Array.isArray(data.top) && data.top.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {data.top.slice(0, 10).map((r) => (
            <div key={`${r.listingType}-${r.listingId}`} style={{ display: 'flex', gap: 10, padding: '6px 0', borderTop: `1px solid ${LINE}`, fontSize: 13 }}>
              <span style={{ flex: 1, minWidth: 0, color: INK, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{`${r.listingType === "service" ? "Huduma" : "Tangazo"} #${r.listingId}`}</span>
              <span style={{ color: MUTED, whiteSpace: 'nowrap' }}>{Number(r.views || 0)} maoni</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

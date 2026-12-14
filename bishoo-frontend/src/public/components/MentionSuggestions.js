import React, { useEffect, useState } from 'react';
import api from '../../api/api';
import { mentionBeingTyped } from '../utils/mentions';

const MUTED = '#536471';
const LINE = '#eff3f4';

// Composer @mentions (owner approved 2026-12-14): while a name is typed after @, the things that
// can be mentioned are offered: people, businesses, products, services, listings, series, posts and
// communities. Tapping one puts its name in the text, blue, and it opens it on the post.
export default function MentionSuggestions({ text, caret, onPick, disabled = false }) {
  const typed = mentionBeingTyped(text, caret);
  const active = !!typed && !disabled;
  const query = typed ? typed.query.trim() : '';
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!active || !query) { setItems([]); return undefined; }
    let alive = true;
    const timer = setTimeout(() => {
      api.get('/mentions/search', { params: { q: query } })
        .then((r) => { if (alive) setItems(Array.isArray(r.data) ? r.data.slice(0, 8) : []); })
        .catch(() => { if (alive) setItems([]); });
    }, 200);
    return () => { alive = false; clearTimeout(timer); };
  }, [query, active]);

  if (!active || !items.length) return null;
  return (
    <div role="listbox" aria-label="Tagi watu au vitu" data-testid="mention-suggestions"
      style={{ marginTop: 6, border: `1px solid ${LINE}`, borderRadius: 12, overflow: 'hidden', background: '#fff', boxShadow: '0 4px 16px rgba(15,20,25,0.08)' }}>
      {items.map((item) => (
        <button key={`${item.kind}-${item.entityId}`} type="button" role="option" aria-selected="false" data-testid="mention-suggestion"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onPick(item, typed)}
          style={{ display: 'flex', width: '100%', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '10px 12px', border: 0,
            borderBottom: `1px solid ${LINE}`, background: '#fff', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
          <span style={{ fontSize: 14, fontWeight: 700, color: '#2563EB', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>@{item.title}</span>
          <span style={{ fontSize: 12, color: MUTED, flexShrink: 0 }}>{item.subtitle}</span>
        </button>
      ))}
    </div>
  );
}

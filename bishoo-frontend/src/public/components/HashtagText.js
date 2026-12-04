import React from 'react';
import { splitHashtags } from '../utils/hashtags';
import { formatText } from '../utils/kentexaText';
import { splitLinks } from '../utils/linkText';

// Hashtags (owner approved 2026-11-15): a post's or a comment's text with its tags as links
// (blue, the Twitter way). Tapping a tag opens its page and never opens the post behind it.
// One KenteXa text style (#374 part E): the text is shown tidied (capitals, spaces, no shouting);
// `raw` shows it exactly as typed. What was typed is never changed on the server.
const HashtagText = ({ text: typed, onTag, raw = false }) => {
  const text = raw ? typed : formatText(typed);
  // Links first (any web address is clickable), then tags in the text around them.
  const pieces = splitLinks(text);
  const tagged = (chunk, key) => {
    const parts = onTag ? splitHashtags(chunk) : [{ text: chunk }];
    return parts.map((p, i) => (p.key ? (
      <a key={`${key}-${i}`} href={`/tag/${encodeURIComponent(p.key)}`} data-testid="hashtag"
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); onTag(p.key); }}
        style={{ color: '#1d9bf0', textDecoration: 'none', cursor: 'pointer' }}>
        {p.text}
      </a>
    ) : <React.Fragment key={`${key}-${i}`}>{p.text}</React.Fragment>));
  };
  return (
    <>
      {pieces.map((piece, i) => (piece.url ? (
        <a key={`l-${i}`} href={piece.url} target="_blank" rel="noopener noreferrer" data-testid="text-link"
          onClick={(e) => e.stopPropagation()}
          style={{ color: '#1d9bf0', textDecoration: 'underline', wordBreak: 'break-all' }}>
          {piece.text}
        </a>
      ) : <React.Fragment key={`t-${i}`}>{tagged(piece.text, `t${i}`)}</React.Fragment>))}
    </>
  );
};

export default HashtagText;

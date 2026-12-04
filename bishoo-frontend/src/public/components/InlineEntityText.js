import React from 'react';
import { buildInlineTextSegments } from '../utils/inlineReferences';
import { splitLinks } from '../utils/linkText';

const LINK_STYLE = {
  color: '#2563EB',
  textDecoration: 'none',
  fontWeight: 600,
  cursor: 'pointer',
};

const InlineEntityText = ({ text, references = [], onReferenceClick, onHashtagClick, style, className, testId }) => {
  const segments = buildInlineTextSegments(text, references);
  if (!segments.length) return null;
  return (
    <span className={className} data-testid={testId} style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', ...style }}>
      {segments.map((segment, index) => {
        if (segment.kind === 'reference') {
          if (!onReferenceClick) return <React.Fragment key={`ref-text-${index}`}>{segment.text}</React.Fragment>;
          return (
            <button key={`ref-${index}`} type="button" onClick={(event) => { event.stopPropagation(); onReferenceClick?.(segment); }}
              aria-label={segment.entityType === 'business' ? `Biashara: ${segment.matchedText}` : segment.matchedText}
              style={{ ...LINK_STYLE, border: 0, background: 'none', padding: 0, font: 'inherit', verticalAlign: 'baseline' }}>
              {segment.text}
            </button>
          );
        }
        if (segment.kind === 'hashtag') {
          if (!onHashtagClick) return <React.Fragment key={`tag-text-${index}`}>{segment.text}</React.Fragment>;
          return (
            <button key={`tag-${index}`} type="button" onClick={(event) => { event.stopPropagation(); onHashtagClick?.(segment.hashtag); }}
              aria-label={`Hashtag ${segment.hashtag}`}
              style={{ ...LINK_STYLE, border: 0, background: 'none', padding: 0, font: 'inherit', verticalAlign: 'baseline' }}>
              {segment.text}
            </button>
          );
        }
        // Plain text: any web address in it is a clickable link (owner 2026-12-04).
        return (
          <React.Fragment key={`text-${index}`}>
            {splitLinks(segment.text).map((piece, i) => (piece.url ? (
              <a key={`l-${index}-${i}`} href={piece.url} target="_blank" rel="noopener noreferrer" data-testid="text-link"
                onClick={(event) => event.stopPropagation()}
                style={{ color: '#2563EB', textDecoration: 'underline', wordBreak: 'break-all' }}>{piece.text}</a>
            ) : <React.Fragment key={`t-${index}-${i}`}>{piece.text}</React.Fragment>))}
          </React.Fragment>
        );
      })}
    </span>
  );
};

export default InlineEntityText;

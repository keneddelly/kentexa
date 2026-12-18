import React from 'react';

export default function EsterAvatar({ size = 42, className = '', style = {} }) {
  return (
    <div
      role="img"
      aria-label="Ester"
      className={className}
      style={{
        display: 'flex',
        flex: '0 0 auto',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        borderRadius: '50%',
        background: '#123B72',
        color: '#FFFFFF',
        fontSize: Math.max(16, Math.round(size * 0.48)),
        fontWeight: 700,
        lineHeight: 1,
        fontFamily: 'Arial, sans-serif',
        border: '1px solid rgba(15, 23, 42, 0.12)',
        boxSizing: 'border-box',
        ...style,
      }}
    >
      E
    </div>
  );
}

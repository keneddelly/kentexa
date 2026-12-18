import React from 'react';

export default function EsterAvatar({ size = 42, className = '', style = {} }) {
  return (
    <img
      src="/ester-avatar.webp"
      alt="Ester"
      role="img"
      className={className}
      width={size}
      height={size}
      style={{
        display: 'block',
        flex: '0 0 auto',
        width: size,
        height: size,
        objectFit: 'cover',
        objectPosition: 'center',
        borderRadius: '50%',
        border: '1px solid rgba(15, 23, 42, 0.12)',
        boxSizing: 'border-box',
        ...style,
      }}
    />
  );
}

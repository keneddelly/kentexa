import React from 'react';

const ESTER_PORTRAIT = '/ester-portrait.webp';

export default function EsterAvatar({ size = 42, className = '', style = {} }) {
  return (
    <img
      src={ESTER_PORTRAIT}
      alt="Ester"
      width={size}
      height={size}
      className={className}
      loading="eager"
      decoding="async"
      style={{ display: 'block', flex: '0 0 auto', width: size, height: size,
        objectFit: 'cover', objectPosition: 'center 42%', borderRadius: '50%',
        border: '1px solid rgba(15, 23, 42, 0.12)', ...style }}
    />
  );
}

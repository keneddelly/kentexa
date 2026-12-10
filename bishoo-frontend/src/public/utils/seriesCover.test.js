import { coverColor, coverImage, coverFallback } from './seriesCover';

describe('series cover', () => {
  it('reads a colour cover and ignores anything else', () => {
    expect(coverColor('color:#1e3a8a')).toBe('#1e3a8a');
    expect(coverColor('color:javascript:x')).toBeNull();
    expect(coverColor('https://cdn.example/x.jpg')).toBeNull();
    expect(coverColor(null)).toBeNull();
  });

  it('accepts only http(s) or site-relative picture paths', () => {
    expect(coverImage('https://cdn.example/x.jpg')).toBe('https://cdn.example/x.jpg');
    expect(coverImage('/uploads/x.jpg')).toBe('/uploads/x.jpg');
    expect(coverImage('color:#1e3a8a')).toBeNull();
    expect(coverImage('javascript:alert(1)')).toBeNull();
  });

  it('falls back to the colour, then to the KenteXa blue', () => {
    expect(coverFallback('color:#14532d')).toBe('#14532d');
    expect(coverFallback(null)).toContain('#1d4ed8');
  });
});

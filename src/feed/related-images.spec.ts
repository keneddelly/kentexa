import { firstImages } from './related-candidates';

describe('related item pictures', () => {
  it('reads the first picture from a comma-separated column (raw SQL returns text)', () => {
    expect(firstImages('https://cdn.example/a.jpg,https://cdn.example/b.jpg')).toEqual(['https://cdn.example/a.jpg']);
  });

  it('passes an array through and keeps only the first picture', () => {
    expect(firstImages(['https://cdn.example/a.jpg', 'https://cdn.example/b.jpg'])).toEqual(['https://cdn.example/a.jpg']);
  });

  it('returns no picture for empty or missing values', () => {
    expect(firstImages('')).toEqual([]);
    expect(firstImages(null)).toEqual([]);
    expect(firstImages(undefined)).toEqual([]);
  });
});

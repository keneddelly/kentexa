import { listingImageAlt } from './listingImageAlt';

describe('listingImageAlt', () => {
  test('builds product-specific alt text', () => expect(listingImageAlt('A9 Mini Camera', 'product')).toBe('A9 Mini Camera — product photo on Kentexa'));
  test('includes the image position for service galleries', () => expect(listingImageAlt('House Cleaning', 'service', 1)).toBe('House Cleaning — service photo 2 on Kentexa'));
  test('supports classified ads and empty titles', () => {
    expect(listingImageAlt('Used Toyota', 'classified')).toBe('Used Toyota — classified ad photo on Kentexa');
    expect(listingImageAlt('', 'classified')).toBe('Kentexa classified ad photo');
  });
  test('normalizes title whitespace', () => expect(listingImageAlt('  Used   Toyota  ', 'classified')).toBe('Used Toyota — classified ad photo on Kentexa'));
});

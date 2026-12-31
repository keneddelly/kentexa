import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateProductDto } from './dto/create-product.dto';

describe('CreateProductDto image requirements', () => {
  const base = {
    name: 'POS item',
    basePrice: 1000,
    stock: 4,
    productType: 'physical',
  };

  it('allows POS-only physical inventory without images', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: false,
      images: [],
    });

    const errors = await validate(dto);
    expect(errors.filter((error) => error.property === 'images')).toHaveLength(0);
  });

  it('requires at least one image for online physical listings', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: true,
      images: [],
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'images')).toBe(true);
  });

  it('requires an image for online physical listings when availability is omitted', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      images: [],
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'images')).toBe(true);
  });

  it('still requires an image for digital products even when online availability is false', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      productType: 'digital',
      availableOnline: false,
      images: [],
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'images')).toBe(true);
  });


  it('allows POS-only physical inventory when the images field is omitted', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: false,
    });

    const errors = await validate(dto);
    expect(errors.filter((error) => error.property === 'images')).toHaveLength(0);
  });

  it('rejects non-HTTPS image URLs even for POS-only products', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: false,
      images: ['http://example.com/product.jpg'],
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'images')).toBe(true);
  });

  it('rejects more than 20 images', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: true,
      images: Array.from({ length: 21 }, (_, index) =>
        `https://res.cloudinary.com/kentexa/image/upload/${index}.jpg`,
      ),
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'images')).toBe(true);
  });

  it('accepts HTTPS images for online listings', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: true,
      images: ['https://res.cloudinary.com/kentexa/image/upload/sample.jpg'],
    });

    const errors = await validate(dto);
    expect(errors.filter((error) => error.property === 'images')).toHaveLength(0);
  });

  it('enforces the canonical minimum photo count for an online category', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      category: 'electronics',
      availableOnline: true,
      images: [
        'https://res.cloudinary.com/kentexa/image/upload/one.jpg',
        'https://res.cloudinary.com/kentexa/image/upload/two.jpg',
        'https://res.cloudinary.com/kentexa/image/upload/three.jpg',
      ],
    });

    const errors = await validate(dto);
    expect(errors.some((error) => error.property === 'images')).toBe(true);
  });

  it('accepts the canonical minimum photo count for an online category', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      category: 'electronics',
      availableOnline: true,
      images: Array.from({ length: 4 }, (_, index) =>
        `https://res.cloudinary.com/kentexa/image/upload/${index}.jpg`,
      ),
    });

    const errors = await validate(dto);
    expect(errors.filter((error) => error.property === 'images')).toHaveLength(0);
  });

  it('does not apply Marketplace category photo minimums to POS-only physical stock', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      category: 'electronics',
      availableOnline: false,
      images: [],
    });

    const errors = await validate(dto);
    expect(errors.filter((error) => error.property === 'images')).toHaveLength(0);
  });
});

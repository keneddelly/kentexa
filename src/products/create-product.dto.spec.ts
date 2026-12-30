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

  it('accepts HTTPS images for online listings', async () => {
    const dto = plainToInstance(CreateProductDto, {
      ...base,
      availableOnline: true,
      images: ['https://res.cloudinary.com/kentexa/image/upload/sample.jpg'],
    });

    const errors = await validate(dto);
    expect(errors.filter((error) => error.property === 'images')).toHaveLength(0);
  });
});

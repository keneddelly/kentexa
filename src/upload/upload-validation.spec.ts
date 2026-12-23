import { BadRequestException } from '@nestjs/common';
import { assertUploadedDigitalFile, assertUploadedImage } from './upload-validation';

function upload(name: string, buffer: Buffer, mimetype = 'application/octet-stream'): Express.Multer.File {
  return {
    fieldname: 'file',
    originalname: name,
    encoding: '7bit',
    mimetype,
    size: buffer.length,
    buffer,
    destination: '',
    filename: name,
    path: name,
    stream: null as never,
  };
}

describe('upload-validation', () => {
  it('accepts a real PNG signature even when the client MIME type is generic', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await expect(assertUploadedImage(upload('photo.png', png))).resolves.toBeUndefined();
  });

  it('rejects a renamed non-image file', async () => {
    await expect(assertUploadedImage(upload('payload.png', Buffer.from('not an image'))))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an image whose bytes do not match its extension', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await expect(assertUploadedImage(upload('photo.jpg', png)))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a genuine PDF by its byte signature', async () => {
    await expect(assertUploadedDigitalFile(upload('document.pdf', Buffer.from('%PDF-1.7\n'))))
      .resolves.toBeUndefined();
  });

  it('rejects a disguised executable as a digital file', async () => {
    await expect(assertUploadedDigitalFile(upload('payload.pdf', Buffer.from('MZ executable'))))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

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

function makeEpub(): Buffer {
  const name = Buffer.from('mimetype', 'ascii');
  const content = Buffer.from('application/epub+zip', 'ascii');
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(0, 6);
  header.writeUInt16LE(0, 8);
  header.writeUInt32LE(content.length, 18);
  header.writeUInt32LE(content.length, 22);
  header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, name, content]);
}

describe('upload-validation', () => {
  it('accepts a PNG signature even when the client MIME type is generic', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=',
      'base64',
    );
    await expect(assertUploadedImage(upload('photo.png', png))).resolves.toBeUndefined();
  });

  it('rejects a renamed non-image file', async () => {
    await expect(assertUploadedImage(upload('payload.png', Buffer.from('not an image'))))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an image whose bytes do not match its extension', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=',
      'base64',
    );
    await expect(assertUploadedImage(upload('photo.jpg', png)))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('accepts a PDF with a PDF header', async () => {
    const pdf = Buffer.from(
      '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF',
    );
    await expect(assertUploadedDigitalFile(upload('document.pdf', pdf))).resolves.toBeUndefined();
  });

  it('accepts an EPUB with the required first mimetype entry', async () => {
    await expect(assertUploadedDigitalFile(upload('book.epub', makeEpub())))
      .resolves.toBeUndefined();
  });

  it('rejects an ordinary ZIP renamed as EPUB', async () => {
    const zip = Buffer.from('504b0304140000000000000000000000000000000000000000000000', 'hex');
    await expect(assertUploadedDigitalFile(upload('book.epub', zip)))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a disguised executable as a digital file', async () => {
    await expect(assertUploadedDigitalFile(upload('payload.pdf', Buffer.from('MZ executable'))))
      .rejects.toBeInstanceOf(BadRequestException);
  });
});

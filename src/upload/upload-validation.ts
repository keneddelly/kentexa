import { BadRequestException } from '@nestjs/common';
import { extname } from 'path';

const IMAGE_TYPES: Record<string, string[]> = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.webp': ['image/webp'],
  '.heic': ['image/heic', 'image/heif'],
  '.heif': ['image/heif', 'image/heic'],
};

const DIGITAL_TYPES: Record<string, string[]> = {
  ...IMAGE_TYPES,
  '.pdf': ['application/pdf'],
  '.zip': ['application/zip', 'application/x-zip-compressed'],
};

const EPUB_MIMETYPE = Buffer.from('application/epub+zip', 'ascii');

/**
 * Validate the bytes independently of the client-provided MIME type.
 * Multer's filename filter is only an early size/extension gate; this check
 * must run before any buffer is sent to Cloudinary.
 */
export async function assertUploadedImage(file: Express.Multer.File): Promise<void> {
  await assertFileSignature(file, IMAGE_TYPES, 'Only genuine JPEG, PNG, WebP, HEIC, or HEIF images are allowed');
}

export async function assertUploadedDigitalFile(file: Express.Multer.File): Promise<void> {
  const extension = extname(file.originalname).toLowerCase();
  if (extension === '.epub') {
    if (!file.buffer?.length) {
      throw new BadRequestException('File contents do not match an allowed PDF, EPUB, ZIP, JPG, or PNG format');
    }
    const { fileTypeFromBuffer } = await import('file-type');
    const detected = await fileTypeFromBuffer(file.buffer);
    if (detected?.mime !== 'application/zip' || !hasEpubMimetypeEntry(file.buffer)) {
      throw new BadRequestException('File contents do not match an allowed PDF, EPUB, ZIP, JPG, or PNG format');
    }
    return;
  }

  await assertFileSignature(
    file,
    DIGITAL_TYPES,
    'File contents do not match an allowed PDF, EPUB, ZIP, JPG, or PNG format',
  );
}

/**
 * EPUB requires a ZIP container whose first local file entry is the
 * uncompressed "mimetype" file containing exactly "application/epub+zip".
 * Checking this entry prevents arbitrary ZIP files being accepted as EPUB.
 */
function hasEpubMimetypeEntry(buffer: Buffer): boolean {
  if (buffer.length < 30 || buffer.readUInt32LE(0) !== 0x04034b50) return false;

  const compressionMethod = buffer.readUInt16LE(8);
  const compressedSize = buffer.readUInt32LE(18);
  const uncompressedSize = buffer.readUInt32LE(22);
  const fileNameLength = buffer.readUInt16LE(26);
  const extraFieldLength = buffer.readUInt16LE(28);

  if (compressionMethod !== 0 || fileNameLength !== 8 || uncompressedSize !== EPUB_MIMETYPE.length) {
    return false;
  }

  const fileNameStart = 30;
  const contentStart = fileNameStart + fileNameLength + extraFieldLength;
  const contentEnd = contentStart + compressedSize;

  return (
    contentEnd <= buffer.length &&
    buffer.toString('ascii', fileNameStart, fileNameStart + fileNameLength) === 'mimetype' &&
    compressedSize === EPUB_MIMETYPE.length &&
    buffer.subarray(contentStart, contentEnd).equals(EPUB_MIMETYPE)
  );
}

async function assertFileSignature(
  file: Express.Multer.File,
  allowed: Record<string, string[]>,
  message: string,
): Promise<void> {
  const extension = extname(file.originalname).toLowerCase();
  const expectedMimeTypes = allowed[extension];
  if (!expectedMimeTypes || !file.buffer?.length) {
    throw new BadRequestException(message);
  }

  const { fileTypeFromBuffer } = await import('file-type');
  const detected = await fileTypeFromBuffer(file.buffer);
  if (!detected || !expectedMimeTypes.includes(detected.mime)) {
    throw new BadRequestException(message);
  }
}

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
  // EPUB is a ZIP container; file-type identifies its container signature.
  '.epub': ['application/zip', 'application/x-zip-compressed'],
};

/**
 * Validate the bytes independently of the client-provided MIME type.
 * Multer's filename filter is only an early size/extension gate; this check
 * must run before any buffer is sent to Cloudinary.
 */
export async function assertUploadedImage(file: Express.Multer.File): Promise<void> {
  await assertFileSignature(file, IMAGE_TYPES, 'Only genuine JPEG, PNG, WebP, HEIC, or HEIF images are allowed');
}

export async function assertUploadedDigitalFile(file: Express.Multer.File): Promise<void> {
  await assertFileSignature(
    file,
    DIGITAL_TYPES,
    'File contents do not match an allowed PDF, EPUB, ZIP, JPG, or PNG format',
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

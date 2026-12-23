import {
  Controller,
  Post,
  UseInterceptors,
  UploadedFiles,
  UploadedFile,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import { FilesInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { extname } from 'path';
import { JwtAuthGuard } from '../auth/auth.guard';
import { v2 as cloudinary } from 'cloudinary';
import { LIPA_PROOF_FOLDER, lipaProofRef } from '../orders/lipa-proof';
import { assertUploadedDigitalFile, assertUploadedImage } from './upload-validation';

// ✅ Cloudinary configuration
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

@Controller('upload')
export class UploadController {
  @UseGuards(JwtAuthGuard)
  @Post('images')
  @UseInterceptors(
    FilesInterceptor('files', 5, {
      storage: memoryStorage(), // store in memory then upload to Cloudinary
      fileFilter: (req, file, cb) => {
        // heic/heif added for native camera captures (iOS shoots HEIC by
        // default) — Cloudinary decodes it fine and fetch_format:'auto'
        // below re-encodes to whatever's optimal for the requesting client.
        const allowed = /jpeg|jpg|png|webp|heic|heif/;
        const valid = allowed.test(extname(file.originalname).toLowerCase());
        if (valid) {
          cb(null, true);
        } else {
          cb(new BadRequestException('Only images allowed'), false);
        }
      },
      // 15MB — modern phone camera photos (esp. native, uncompressed by a
      // browser file picker) routinely exceed the old 5MB ceiling.
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
  )
  async uploadImages(@UploadedFiles() files: Express.Multer.File[]) {
    if (!files || files.length === 0) {
      throw new BadRequestException('No files uploaded');
    }

    // Validate every file before sending any of the batch to Cloudinary.\n    await Promise.all(files.map(assertUploadedImage));\n\n    const urls: string[] = [];

    for (const file of files) {
      // Upload buffer directly to Cloudinary
      const url = await new Promise<string>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder: 'kentexa',
            resource_type: 'image',
            transformation: [
              { quality: 'auto', fetch_format: 'auto' }, // auto optimize
              { width: 1200, crop: 'limit' }, // max width 1200px
            ],
          },
          (error, result) => {
            if (error) return reject(error);
            resolve(result!.secure_url);
          },
        );
        stream.end(file.buffer);
      });
      urls.push(url);
    }

    return { urls };
  }

  // Lipa Namba payment screenshot: a private Cloudinary image (type: 'private'),
  // never public. Returns only the reference the checkout sends back; the seller
  // sees it through a signed link (see orders/lipa-proof.ts).
  @UseGuards(JwtAuthGuard)
  @Post('payment-proof')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: (req, file, cb) => {
        const allowed = /jpeg|jpg|png|webp|heic|heif/;
        const valid = allowed.test(extname(file.originalname).toLowerCase());
        if (valid) {
          cb(null, true);
        } else {
          cb(new BadRequestException('Only images allowed'), false);
        }
      },
      limits: { fileSize: 15 * 1024 * 1024 },
    }),
  )
  async uploadPaymentProof(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');
    await assertUploadedImage(file);

    const result = await new Promise<{ public_id: string; format: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: LIPA_PROOF_FOLDER,
          resource_type: 'image',
          type: 'private',
          transformation: [{ width: 1600, crop: 'limit' }],
        },
        (error, uploadResult) => {
          if (error) return reject(error);
          resolve(uploadResult as { public_id: string; format: string });
        },
      );
      stream.end(file.buffer);
    });

    return { proofId: lipaProofRef(result.public_id, result.format) };
  }

  // Private, non-public Cloudinary raw asset (type: 'private'), unlike
  // uploadImages() above which uploads publicly. The returned publicId is
  // meaningless without a signed URL, generated on demand server-side only
  // after an authorization check — see ProductsService.getDownloadUrl()
  // (digital product purchases) and BrandAuthorizationsService.
  // getSignedEvidenceUrl() (brand authorization evidence: distributor
  // letters, certificates — often a photographed scan, hence images are
  // allowed here too, not just document formats).
  @UseGuards(JwtAuthGuard)
  @Post('digital-file')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: (req, file, cb) => {
        const allowed = /pdf|epub|zip|jpe?g|png/;
        const valid = allowed.test(extname(file.originalname).toLowerCase());
        if (valid) {
          cb(null, true);
        } else {
          cb(new BadRequestException('Only PDF, EPUB, ZIP, JPG, or PNG files allowed'), false);
        }
      },
      limits: { fileSize: 50 * 1024 * 1024 }, // 50MB
    }),
  )
  async uploadDigitalFile(@UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('No file uploaded');
    await assertUploadedDigitalFile(file);

    const format = extname(file.originalname).toLowerCase().replace('.', '');

    const result = await new Promise<{ public_id: string }>((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        {
          folder: 'kentexa/digital-products',
          resource_type: 'raw',
          type: 'private',
        },
        (error, uploadResult) => {
          if (error) return reject(error);
          resolve(uploadResult as { public_id: string });
        },
      );
      stream.end(file.buffer);
    });

    return {
      publicId: result.public_id,
      format,
      sizeBytes: file.size,
    };
  }
}

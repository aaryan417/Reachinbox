import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  ATTACHMENTS_DIR,
  MAX_ATTACHMENT_COUNT,
  MAX_ATTACHMENT_SIZE_BYTES,
  isAllowedAttachment,
} from '../services/attachmentService';
import { AppError } from '../utils/AppError';

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    try {
      fs.mkdirSync(ATTACHMENTS_DIR, { recursive: true });
      cb(null, ATTACHMENTS_DIR);
    } catch (error) {
      cb(error as Error, ATTACHMENTS_DIR);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path
      .extname(file.originalname)
      .toLowerCase()
      .replace(/[^a-z0-9.]/g, '');
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: {
    files: MAX_ATTACHMENT_COUNT,
    fileSize: MAX_ATTACHMENT_SIZE_BYTES,
  },
  fileFilter: (_req, file, cb) => {
    if (!isAllowedAttachment(file.originalname, file.mimetype)) {
      cb(
        new AppError(
          `Unsupported attachment type (${file.originalname}). Allowed: PDF, PNG, JPG, GIF, WEBP, TXT, CSV, DOC, DOCX, XLSX.`,
          400,
        ),
      );
      return;
    }
    cb(null, true);
  },
});

const multerMiddleware = upload.array('attachments', MAX_ATTACHMENT_COUNT);

export function uploadAttachmentsMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (!req.is('multipart/form-data')) {
    next();
    return;
  }

  multerMiddleware(req, res, (err: unknown) => {
    if (!err) {
      next();
      return;
    }

    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError(
            `Attachment exceeds maximum size of ${MAX_ATTACHMENT_SIZE_BYTES / (1024 * 1024)} MB`,
            400,
          ),
        );
        return;
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        next(
          new AppError(
            `Too many attachments. Maximum ${MAX_ATTACHMENT_COUNT} files allowed`,
            400,
          ),
        );
        return;
      }
      next(new AppError(`File upload error: ${err.message}`, 400));
      return;
    }

    next(err);
  });
}

import { saveUploadedDataset, uploadErrorMessage } from '../services/upload/uploadService.js';

export function createUploadController() {
  return {
    async upload(req, res, next) {
      try {
        if (!req.file) {
          return res.status(400).json({
            message: 'A CSV or XLSX file is required.',
          });
        }

        if (!req.user) {
          return res.status(401).json({
            message: 'Unauthorized.',
          });
        }

        const dataset = await saveUploadedDataset({
          file: req.file,
          uploadedBy: req.user.id,
        });

        return res.status(201).json({
          message: 'File uploaded successfully.',
          data: dataset,
        });
      } catch (error) {
        return next(error);
      }
    },

    handleError(error, _req, res, _next) {
      return res.status(400).json({
        message: uploadErrorMessage(error),
      });
    },
  };
}

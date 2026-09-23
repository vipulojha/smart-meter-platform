import { parseSpreadsheetFile } from '../spreadsheetParser.js';

export const csvParser = {
  type: 'CSV',
  supports(upload) {
    return upload.fileExtension === '.csv' || upload.mimeType === 'text/csv';
  },
  parse(upload, options) {
    return parseSpreadsheetFile(upload.storagePath, {
      previewLimit: options.previewLimit,
    });
  },
};

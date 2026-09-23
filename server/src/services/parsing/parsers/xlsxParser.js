import { parseSpreadsheetFile } from '../spreadsheetParser.js';

export const xlsxParser = {
  type: 'XLSX',
  supports(upload) {
    return upload.fileExtension === '.xlsx';
  },
  parse(upload, options) {
    return parseSpreadsheetFile(upload.storagePath, {
      previewLimit: options.previewLimit,
      sheetName: options.sheetName,
    });
  },
};

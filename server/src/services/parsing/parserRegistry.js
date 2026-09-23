import { csvParser } from './parsers/csvParser.js';
import { xlsxParser } from './parsers/xlsxParser.js';

const parsers = [csvParser, xlsxParser];

export function resolveParser(upload) {
  return parsers.find((parser) => parser.supports(upload)) || null;
}

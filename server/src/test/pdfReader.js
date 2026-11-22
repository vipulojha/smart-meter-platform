import { Buffer } from 'node:buffer';
import zlib from 'node:zlib';

/**
 * Extracts the text and content streams from a produced PDF, so a test can
 * assert on what a reader actually sees.
 *
 * Uses the /Length parameter from PDF stream objects for boundary detection,
 * falling back to a safe stream-end detection for streams without length.
 * Handles compressed streams ending with 0x0d correctly.
 *
 * PDF Stream structure:
 *   stream<CR><LF>
 *   <content>
 *   <LF>
 *   endstream
 */
export function pdfContent(buffer) {
  const content = buffer.toString('latin1');
  const streams = [];

  // Find all stream objects
  let offset = 0;

  while (offset < content.length) {
    // Find "stream" keyword followed by optional CR then LF (handles CRLF and LF)
    const streamIndex = content.indexOf('stream', offset);
    if (streamIndex === -1) break;

    // Check for CRLF or LF after "stream"
    const nextCharIdx = streamIndex + 6;
    const hasCRLF = content[nextCharIdx] === '\r' && content[nextCharIdx + 1] === '\n';
    const hasLF = content[nextCharIdx] === '\n';

    if (!hasCRLF && !hasLF) {
      offset = streamIndex + 1;
      continue;
    }

    // Check if preceded by /Length declaration
    const beforeStream = content.slice(Math.max(0, streamIndex - 100), streamIndex);
    const lengthMatch = beforeStream.match(/\/Length\s+(\d+)\s+(stream|endstream)/i);

    let streamLength;
    if (lengthMatch) {
      // Use the declared length
      streamLength = parseInt(lengthMatch[1], 10);
    } else {
      // Find endstream and calculate length
      const endstreamIndex = content.indexOf('endstream', streamIndex);
      if (endstreamIndex === -1) break;

      // Stream data start: after "stream" + CRLF or LF
      const dataStart = hasCRLF ? streamIndex + 8 : streamIndex + 7;

      // Stream data is between start and "\nendstream" (handle both CRLF and LF)
      const beforeEndstream = content.slice(0, endstreamIndex);
      const lastNewlineBeforeEnd = beforeEndstream.lastIndexOf('\n');
      streamLength = lastNewlineBeforeEnd - dataStart;
    }

    // Stream data starts after "stream" + CRLF or LF
    const dataStart = hasCRLF ? streamIndex + 8 : streamIndex + 7;

    const streamData = content.slice(dataStart, dataStart + streamLength);

    // Try to decompress; if it fails, use raw data
    try {
      const inflated = zlib.inflateSync(Buffer.from(streamData, 'latin1')).toString();
      streams.push(inflated);
    } catch {
      // Store raw stream data for non-compressed streams
      if (streamData.trim()) {
        streams.push(streamData);
      }
    }

    // Move past endstream
    offset = content.indexOf('endstream', dataStart) + 8;
  }

  // Extract text from hex strings in the streams
  const text = streams
    .flatMap((stream) => [...stream.matchAll(/<([0-9a-f]+)>/gi)].map((match) => Buffer.from(match[1], 'hex').toString()))
    .join('')
    .replace(/\s+/g, '');

  return {
    streams,
    text,
  };
}
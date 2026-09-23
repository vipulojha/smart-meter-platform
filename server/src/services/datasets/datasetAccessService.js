import mongoose from 'mongoose';
import Dataset from '../../models/Dataset.js';

export function getDatasetAccessFilter({ userId, role } = {}) {
  if (role === 'ADMIN') {
    return {};
  }

  if (!userId) {
    return { _id: null };
  }

  return { uploadedBy: userId };
}

export async function assertCanAccessDataset(uploadId, { userId, role } = {}) {
  if (!mongoose.Types.ObjectId.isValid(uploadId)) {
    throw createHttpError(400, 'Invalid upload id.');
  }

  const upload = await Dataset.findById(uploadId).lean();

  if (!upload) {
    throw createHttpError(404, 'Uploaded dataset not found.');
  }

  if (role !== 'ADMIN' && upload.uploadedBy?.toString() !== userId) {
    throw createHttpError(403, 'You do not have access to this dataset.');
  }

  return upload;
}

function createHttpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

import AnalyticsWorkspace from '../../models/AnalyticsWorkspace.js';
import { getAnalyticsSheet, validateVisualDefinitions } from './analyticsEngineService.js';

export async function getWorkspace(uploadId, sheetName, access) {
  const defaultSheet = await getAnalyticsSheet(uploadId, undefined, access);

  if (!sheetName) {
    const latest = await AnalyticsWorkspace.findOne({ uploadId, userId: access.userId })
      .sort({ lastVisitedAt: -1, analysisUpdatedAt: -1, updatedAt: -1 })
      .lean();
    return latest ? serializeWorkspace(latest) : emptyWorkspace(uploadId, defaultSheet.sheetName);
  }

  const sheet = sheetName === defaultSheet.sheetName
    ? defaultSheet
    : await getAnalyticsSheet(uploadId, sheetName, access);
  const filter = { uploadId, userId: access.userId, sheetName: sheet.sheetName };
  const existing = await AnalyticsWorkspace.findOne(filter).lean();
  const now = new Date();
  if (existing) {
    await AnalyticsWorkspace.updateOne(filter, { $set: { lastVisitedAt: now } }, { timestamps: false });
    return serializeWorkspace({ ...existing, lastVisitedAt: now });
  }

  const created = await AnalyticsWorkspace.create({ ...filter, visuals: [], lastVisitedAt: now });
  return serializeWorkspace(created.toObject());
}

export async function saveWorkspace(uploadId, sheetName, visuals, access) {
  const sheet = await getAnalyticsSheet(uploadId, sheetName, access);
  const sanitized = validateVisualDefinitions(visuals, sheet);
  const now = new Date();
  const workspace = await AnalyticsWorkspace.findOneAndUpdate(
    { uploadId, userId: access.userId, sheetName: sheet.sheetName },
    {
      uploadId,
      userId: access.userId,
      sheetName: sheet.sheetName,
      visuals: sanitized,
      lastVisitedAt: now,
      analysisUpdatedAt: now,
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  return serializeWorkspace(workspace);
}

function serializeWorkspace(workspace) {
  return {
    uploadId: workspace.uploadId.toString(),
    sheetName: workspace.sheetName,
    visuals: workspace.visuals || [],
    updatedAt: workspace.updatedAt,
    analysisUpdatedAt: workspace.analysisUpdatedAt || null,
    lastVisitedAt: workspace.lastVisitedAt || null,
    saved: Boolean(workspace._id),
  };
}

function emptyWorkspace(uploadId, sheetName) {
  return {
    uploadId: uploadId.toString(),
    sheetName,
    visuals: [],
    updatedAt: null,
    analysisUpdatedAt: null,
    lastVisitedAt: null,
    saved: false,
  };
}

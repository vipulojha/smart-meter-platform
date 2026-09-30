import { getSheetFieldSchema } from './domainDetection.js';
import { genericDomainProfile } from './profiles/genericDomainProfile.js';
import { sgmDomainProfile } from './profiles/sgm/sgmDomainProfile.js';

/**
 * Domain profiles are evaluated in order and the first profile whose evidence
 * rules match wins. The generic profile is the terminal fallback, so a dataset is
 * always classified and never left unresolved.
 */
const PROFILES = [sgmDomainProfile, genericDomainProfile];

export function listDomainProfiles() {
  return PROFILES.map((profile) => ({ id: profile.id, label: profile.label }));
}

export function getDomainProfile(profileId) {
  return PROFILES.find((profile) => profile.id === profileId) || genericDomainProfile;
}

/**
 * Resolve the domain context for a set of structurally usable sheets.
 *
 * @param {{ sheets?: Array<object> }} input Sheet documents from the analytics store.
 */
export function resolveDomainContext({ sheets = [] } = {}) {
  const usable = (Array.isArray(sheets) ? sheets : []).filter((sheet) => sheet && getSheetFieldSchema(sheet).length);

  for (const profile of PROFILES) {
    const detection = profile.detectSources(usable);
    if (!detection.matched) continue;

    const primarySheetDocument = detection.primaryRole
      ? detection.sources[detection.primaryRole].primarySheetDocument
      : null;

    return {
      profileId: profile.id,
      profileLabel: profile.label,
      terminology: profile.terminology,
      domainMode: profile.resolveDomainMode(detection.sources),
      primaryRole: detection.primaryRole,
      primarySheetName: primarySheetDocument?.sheetName || null,
      primarySheetDocument,
      sources: detection.sources,
      sheetRoles: detection.sheetRoles,
      usableSheetCount: usable.length,
    };
  }

  return {
    profileId: genericDomainProfile.id,
    profileLabel: genericDomainProfile.label,
    terminology: null,
    domainMode: 'generic',
    primaryRole: null,
    primarySheetName: usable[0]?.sheetName || null,
    primarySheetDocument: usable[0] || null,
    sources: {},
    sheetRoles: [],
    usableSheetCount: usable.length,
  };
}

/** Resolve the domain mode of a single sheet without a full workbook context. */
export function resolveSheetDomainMode(sheet) {
  return resolveDomainContext({ sheets: [sheet] });
}

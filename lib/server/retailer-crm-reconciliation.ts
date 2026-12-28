export type RetailerIdentity = {
  name?: string;
  address?: string;
  license?: string;
  city?: string;
  nabisLocationId?: string;
  nabisRetailerId?: string;
  distruCompanyId?: string;
  hasOrders?: boolean;
};

export type RetailerPage = RetailerIdentity & { id: string; links: string[] };
export type RetailerTarget = 'crm' | 'sync';
export type RetailerIssue = Pick<RetailerIdentity, 'nabisLocationId' | 'nabisRetailerId' | 'distruCompanyId'> & {
  reason: 'identity_conflict' | 'insufficient_identity' | 'link_conflict' | 'write_failed' | 'batch_cutoff' | 'missing_from_provider' | 'provider_site_ambiguous';
};

type ReconciliationInput = {
  crm: readonly RetailerPage[];
  sync: readonly RetailerPage[];
  retailers: readonly RetailerIdentity[];
  save: (target: RetailerTarget, page: RetailerPage | undefined, changes: Partial<RetailerPage>) => Promise<RetailerPage>;
  read: (target: RetailerTarget, id: string) => Promise<RetailerPage>;
  maxChanges?: number;
};

const providerKeys = ['nabisLocationId', 'nabisRetailerId', 'distruCompanyId'] as const;
const copyFields = ['name', 'address', 'license', 'city', ...providerKeys] as const;

function normalize(value?: string) {
  return value?.toLowerCase().replace(/[^a-z0-9]/g, '') || '';
}

function licenseParts(value?: string) {
  const raw = value?.trim().toUpperCase() ?? '';
  const suffix = raw.match(/-D\d+$/)?.[0];
  return { base: normalize(suffix ? raw.slice(0, -suffix.length) : raw), suffix, raw };
}

function siteKey(address?: string) {
  const text = address?.toLowerCase().trim();
  const zip = text?.match(/\b(?:ny|new york)[ ,]+(\d{5})(?:-\d{4})?\b/)?.[1];
  const street = text?.split(',')[0];
  if (!zip || !street || !/^\d+[a-z]?[-\d]*\s/.test(street)) return '';
  const unit = text?.match(/(?:\b(?:unit|suite|ste|apt)\s*#?\s*|#\s*)([a-z0-9-]+)/)?.[1] ?? '';
  const normalizedStreet = street
    .replace(/(?:\b(?:unit|suite|ste|apt)\s*#?\s*|#\s*)[a-z0-9-]+\s*$/i, '')
    .replace(/\b(street|avenue|road|boulevard|drive|place|lane|court|highway)\b/g, (word) => ({
      street: 'st', avenue: 'ave', road: 'rd', boulevard: 'blvd', drive: 'dr',
      place: 'pl', lane: 'ln', court: 'ct', highway: 'hwy',
    })[word] ?? word);
  return [normalize(normalizedStreet), normalize(unit), zip].join(':');
}

function sharedId(left: RetailerIdentity, right: RetailerIdentity) {
  return providerKeys.some((key) => Boolean(left[key]) && normalize(left[key]) === normalize(right[key]));
}

function sameSite(left: RetailerIdentity, right: RetailerIdentity) {
  return Boolean(siteKey(left.address)) && siteKey(left.address) === siteKey(right.address);
}

function sameNamedSite(left: RetailerIdentity, right: RetailerIdentity) {
  return Boolean(normalize(left.name)) && normalize(left.name) === normalize(right.name) && sameSite(left, right);
}

function conflict(left: RetailerIdentity, right: RetailerIdentity) {
  const a = licenseParts(left.license);
  const b = licenseParts(right.license);
  return providerKeys.some((key) => Boolean(left[key] && right[key]) && normalize(left[key]) !== normalize(right[key]))
    || Boolean(a.base && b.base && a.base !== b.base)
    || Boolean(a.suffix && b.suffix && a.suffix !== b.suffix)
    || Boolean(siteKey(left.address) && siteKey(right.address) && !sameSite(left, right));
}

export function sharesRetailerEvidence(left: RetailerIdentity, right: RetailerIdentity) {
  const a = licenseParts(left.license);
  const b = licenseParts(right.license);
  const siteA = siteKey(left.address);
  const siteB = siteKey(right.address);
  const [streetA, unitA, zipA] = siteA.split(':');
  const [streetB, unitB, zipB] = siteB.split(':');
  const sameName = Boolean(normalize(left.name)) && normalize(left.name) === normalize(right.name);
  const possibleSite = Boolean(siteA && siteB && streetA === streetB && zipA === zipB && (!unitA || !unitB));
  return sharedId(left, right)
    || sameSite(left, right)
    || (sameName && (possibleSite || !siteA || !siteB))
    || Boolean(a.base && a.base === b.base && !(a.suffix && b.suffix && a.suffix !== b.suffix && !sameSite(left, right)));
}

function canMatch(left: RetailerIdentity, right: RetailerIdentity) {
  if (conflict(left, right)) return false;
  if (sharedId(left, right) || sameNamedSite(left, right)) return true;
  const base = licenseParts(left.license).base;
  return Boolean(base && base === licenseParts(right.license).base && sameSite(left, right));
}

function changesFor(target: RetailerTarget, identity: RetailerIdentity, page?: RetailerPage) {
  const changes: Partial<RetailerPage> = {};
  for (const field of copyFields) {
    if (target === 'sync' && (field === 'nabisRetailerId' || field === 'city')) continue;
    if (!page?.[field] && identity[field]) changes[field] = identity[field];
  }

  const license = licenseParts(identity.license);
  const prior = licenseParts(page?.license);
  if (target === 'crm' && changes.license && license.suffix) {
    changes.license = license.raw.slice(0, -license.suffix.length);
  }
  if (target === 'sync' && license.suffix && prior.base === license.base && !prior.suffix) {
    changes.license = license.raw;
  }
  if (target === 'crm' && !page && identity.hasOrders) changes.hasOrders = true;
  return changes;
}

function recordIssue(retailer: RetailerIdentity, reason: RetailerIssue['reason']): RetailerIssue {
  return {
    nabisLocationId: retailer.nabisLocationId,
    nabisRetailerId: retailer.nabisRetailerId,
    distruCompanyId: retailer.distruCompanyId,
    reason,
  };
}

export async function reconcileRetailerPages(input: ReconciliationInput) {
  const crmPages = new Map(input.crm.map((page) => [page.id, page]));
  const syncPages = new Map(input.sync.map((page) => [page.id, page]));
  const issues: RetailerIssue[] = [];
  const crmIds = new Map<string, string>();
  let updated = 0;
  let verified = 0;
  let halted = false;

  for (const retailer of input.retailers) {
    if (halted) {
      issues.push(recordIssue(retailer, 'batch_cutoff'));
      continue;
    }
    const upstreamConflict = input.retailers.some((other) =>
      other !== retailer && sharesRetailerEvidence(retailer, other) && !canMatch(retailer, other),
    );
    const crmCandidates = [...crmPages.values()].filter((page) => sharesRetailerEvidence(retailer, page));
    const syncCandidates = [...syncPages.values()].filter((page) => sharesRetailerEvidence(retailer, page));
    if (upstreamConflict || crmCandidates.length > 1 || syncCandidates.length > 1
      || [...crmCandidates, ...syncCandidates].some((page) => !canMatch(retailer, page))) {
      issues.push(recordIssue(retailer, 'identity_conflict'));
      continue;
    }

    let [crm] = crmCandidates;
    let [sync] = syncCandidates;
    const crmLink = crm?.links[0];
    const syncLink = sync?.links[0];
    if (!sync && crmLink) sync = syncPages.get(crmLink)!;
    if (!crm && syncLink) crm = crmPages.get(syncLink)!;
    if ((crm?.links.length ?? 0) > 1 || (sync?.links.length ?? 0) > 1
      || (crmLink && crmLink !== sync?.id) || (syncLink && syncLink !== crm?.id)
      || (crm && conflict(retailer, crm)) || (sync && conflict(retailer, sync))
      || (crm && sync && conflict(crm, sync))) {
      issues.push(recordIssue(retailer, 'link_conflict'));
      continue;
    }

    if ((!crm || !sync) && (!retailer.name || !siteKey(retailer.address))) {
      issues.push(recordIssue(retailer, 'insufficient_identity'));
      continue;
    }

    const crmChanges = changesFor('crm', retailer, crm);
    const syncChanges = changesFor('sync', retailer, sync);
    const needsChange = !crm || !sync || !crmLink || !syncLink
      || Object.keys(crmChanges).length > 0 || Object.keys(syncChanges).length > 0;
    if (needsChange && updated >= (input.maxChanges ?? Number.POSITIVE_INFINITY)) {
      issues.push(recordIssue(retailer, 'batch_cutoff'));
      continue;
    }

    if (needsChange) {
      try {
        if (!sync || Object.keys(syncChanges).length) {
          sync = await input.save('sync', sync, syncChanges);
          syncPages.set(sync.id, sync);
        }
        if (!crm || Object.keys(crmChanges).length || !crmLink || !syncLink) {
          crm = await input.save('crm', crm, { ...crmChanges, links: [sync.id] });
          crmPages.set(crm.id, crm);
        }

        const [readCrm, readSync] = await Promise.all([
          input.read('crm', crm.id),
          input.read('sync', sync.id),
        ]);
        if (readCrm.links.length !== 1 || readCrm.links[0] !== sync.id
          || readSync.links.length !== 1 || readSync.links[0] !== crm.id
          || copyFields.some((field) => crmChanges[field] && crmChanges[field] !== readCrm[field])
          || copyFields.some((field) => syncChanges[field] && syncChanges[field] !== readSync[field])) {
          throw new Error('Retailer page verification failed');
        }
        crmPages.set(crm.id, readCrm);
        syncPages.set(sync.id, readSync);
        updated++;
      } catch {
        issues.push(recordIssue(retailer, 'write_failed'));
        halted = true;
        continue;
      }
    }
    verified++;
    if (retailer.nabisLocationId) crmIds.set(retailer.nabisLocationId, crm.id);
  }

  return { verified, updated, issues, crmIds };
}

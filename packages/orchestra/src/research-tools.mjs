import { buildCandidateEvidence } from './candidate-evidence.mjs';
import { createFixtureResearchAdapter } from './fixture-research-adapter.mjs';
import { SINBAK_ITEM_PROFILE } from './niche-profile.mjs';
import { runGuardianChecks } from '../../core/src/guardian-checks.mjs';

const SAFE_PUBLICATION_MEDIA_RIGHTS = new Set([
  'owned',
  'user_owned',
  'licensed',
  'explicitly_licensed',
  'platform_embed_only',
  'link_only',
  'analysis_only',
  'not_required'
]);

/**
 * Complete deterministic read-only tool handlers for all 4 boundary-justified specialists
 * (`scout` 4 + `verifier` 5 + `writer` 4 + `guardian` 5 = 18 tools, each node <= 5 tools).
 */
export function createOrchestraToolHandlers({
  adapter = createFixtureResearchAdapter(),
  evidencePacket = null,
  accountRules = null,
  performanceSummary = null,
  toneExamples = null
} = {}) {
  const evaluateGuardian = (input = {}) => {
    const matchState = input.matchState ?? evidencePacket?.exactMatchStatus ?? 'unresolved';
    const publicationMediaRights = input.publicationMediaRights ?? evidencePacket?.mediaRights ?? 'unknown';
    const mediaRightsResolved = input.mediaRightsResolved ?? SAFE_PUBLICATION_MEDIA_RIGHTS.has(publicationMediaRights);
    const affiliate = Boolean(input.affiliate);
    return runGuardianChecks({
      drafts: Array.isArray(input.drafts) ? input.drafts : [],
      matchState,
      verifiedClaimIds: Array.isArray(input.verifiedClaimIds)
        ? input.verifiedClaimIds
        : (evidencePacket?.claimEvidence ?? []).map((c) => c.claimId),
      personalUseConfirmed: Boolean(input.personalUseConfirmed ?? (evidencePacket?.personalUse === 'confirmed')),
      mediaRightsResolved: Boolean(mediaRightsResolved),
      discoveryMediaState: input.discoveryMediaState ?? 'none',
      publicationMediaRights,
      publishableMediaUrl: input.publishableMediaUrl ?? '',
      aiGeneratedDepictsRealPerson: Boolean(input.aiGeneratedDepictsRealPerson),
      syntheticDeceptiveBeforeAfter: Boolean(input.syntheticDeceptiveBeforeAfter),
      issueSourceGrade: input.issueSourceGrade ?? 'none',
      productRelationGrade: input.productRelationGrade ?? 'none',
      personIdentifiedFromImageOnly: Boolean(input.personIdentifiedFromImageOnly),
      affiliate,
      affiliateNetwork: input.affiliateNetwork ?? '',
      affiliateMappingState: input.affiliateMappingState ?? '',
      affiliateMappingError: input.affiliateMappingError ?? null,
      disclosure: input.disclosure ?? '',
      publicFigureVerifiedEndorsement: Boolean(input.publicFigureVerifiedEndorsement),
      activeMonetizedShowcaseCount: Number(input.activeMonetizedShowcaseCount ?? 0) || 0,
      monetizedCardNumbers: Array.isArray(input.monetizedCardNumbers) ? input.monetizedCardNumbers : [],
      enforceOffsetZeroDisclosure: input.enforceOffsetZeroDisclosure ?? affiliate,
      lockedNonCommercialAfterPublish: Boolean(input.lockedNonCommercialAfterPublish)
    });
  };

  return {
    // 1. Scout tools (4)
    public_search: async ({ query = '물튐', limit } = {}) => adapter.search(query, { limit }),
    topic_search: async ({ topic = '주방', limit } = {}) => adapter.search(topic, { limit, sourceTypes: ['thread_observation'] }),
    trend_lookup: async ({ query = '물튐' } = {}) => {
      const records = await adapter.search(query);
      return {
        query,
        sourceCount: records.length,
        totalPurchaseSignals: records.reduce(
          (sum, record) => sum + Object.values(record?.purchaseSignals ?? {}).reduce((a, b) => a + b, 0),
          0
        ),
        synthetic: true
      };
    },
    candidate_normalization: async ({ records = [] } = {}) => buildCandidateEvidence(records),

    // 2. Verifier tools (5)
    official_source_lookup: async ({ productQuery = '물튐' } = {}) => adapter.search(productQuery, { sourceTypes: ['product_listing'] }),
    listing_lookup: async ({ productQuery = '물튐' } = {}) => adapter.search(productQuery, { sourceTypes: ['product_listing'] }),
    cross_source_check: async ({ records = [] } = {}) => buildCandidateEvidence(records),
    rights_check: async ({ sourceIds = [] } = {}) => Promise.all(sourceIds.map(async (id) => {
      const source = await adapter.getById(id);
      return { sourceId: id, rightsStatus: source?.rightsStatus ?? 'unresolved', synthetic: true };
    })),
    price_stock_snapshot: async ({ productQuery = '물튐' } = {}) => {
      const [listing] = await adapter.search(productQuery, { sourceTypes: ['product_listing'], limit: 1 });
      return listing ? { ...listing.commerce, observedAt: listing.observedAt, sourceId: listing.id, synthetic: true } : {
        priceStatus: 'unavailable', stockStatus: 'unknown', observedAt: new Date(0).toISOString(), sourceId: null, synthetic: true
      };
    },

    // 3. Writer tools (4)
    read_verified_evidence: async () => structuredClone(evidencePacket ?? { exactMatchStatus: 'unresolved', claimEvidence: [] }),
    read_account_rules: async () => structuredClone(accountRules ?? {
      nicheId: SINBAK_ITEM_PROFILE.id,
      principles: SINBAK_ITEM_PROFILE.principles,
      blockedCategories: SINBAK_ITEM_PROFILE.blockedCategories,
      maxCodePoints: 500,
      maxParagraphChars: 200
    }),
    read_performance_summary: async () => structuredClone(performanceSummary ?? {
      cleanSampleCount: 0,
      commercialRatioStatus: 'NOT_MEASURED'
    }),
    read_tone_examples: async () => structuredClone(toneExamples ?? {
      defaultTone: 'polite',
      supportedTones: ['polite', 'plain'],
      antiSlopRules: 16
    }),

    // 4. Guardian tools (5 — backed by deterministic 16-rule `guardian_gate` check keys)
    claim_evidence_check: async (input = {}) => {
      const res = evaluateGuardian(input);
      const ok = res.checks.productMatchCheck?.status === 'pass' && res.checks.sensitiveClaimCheck?.status === 'pass';
      return {
        ok,
        decision: res.decision,
        checks: {
          productMatchCheck: res.checks.productMatchCheck,
          sensitiveClaimCheck: res.checks.sensitiveClaimCheck
        }
      };
    },
    duplicate_check: async (input = {}) => {
      const res = evaluateGuardian(input);
      const ok = res.checks.duplicationCheck?.status === 'pass';
      return {
        ok,
        decision: res.decision,
        checks: { duplicationCheck: res.checks.duplicationCheck }
      };
    },
    policy_check: async (input = {}) => {
      const res = evaluateGuardian(input);
      const ok = (
        res.checks.firstHandCheck?.status === 'pass'
        && res.checks.publicFigureClaimCheck?.status === 'pass'
        && res.checks.exaggerationCheck?.status === 'pass'
      );
      return {
        ok,
        decision: res.decision,
        checks: {
          firstHandCheck: res.checks.firstHandCheck,
          publicFigureClaimCheck: res.checks.publicFigureClaimCheck,
          exaggerationCheck: res.checks.exaggerationCheck
        }
      };
    },
    rights_record_check: async (input = {}) => {
      const res = evaluateGuardian(input);
      const ok = res.checks.rightsCheck?.status === 'pass';
      return {
        ok,
        decision: res.decision,
        checks: { rightsCheck: res.checks.rightsCheck }
      };
    },
    disclosure_check: async (input = {}) => {
      const res = evaluateGuardian(input);
      const ok = res.checks.affiliateDisclosureCheck?.status === 'pass';
      return {
        ok,
        decision: res.decision,
        checks: { affiliateDisclosureCheck: res.checks.affiliateDisclosureCheck }
      };
    }
  };
}

export const createFixtureResearchToolHandlers = createOrchestraToolHandlers;

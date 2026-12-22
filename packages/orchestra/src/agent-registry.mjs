export const MAX_LOCAL_ACTION_TOOLS = 5;

export const VALID_AGENT_KINDS = Object.freeze([
  'controller',
  'specialist'
]);

export const VALID_AGENT_BOUNDARY_BASES = Object.freeze([
  'separate_context',
  'separate_tools_or_permissions',
  'independent_critique',
  'different_evidence_regime',
  'different_failure_mode',
  'verified_action_space_reduction'
]);

export const AGENT_IDS = Object.freeze({
  ORCHESTRATOR: 'orchestrator',
  SCOUT: 'scout',
  VERIFIER: 'verifier',
  WRITER: 'writer',
  GUARDIAN: 'guardian'
});

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const nested of Object.values(value)) deepFreeze(nested);
  return value;
}

export const ORCHESTRATOR_CONTROLLER = deepFreeze({
  id: AGENT_IDS.ORCHESTRATOR,
  order: 1,
  nameKo: '오케스트레이터',
  nameEn: 'Deterministic Hub Controller',
  kind: 'controller',
  decisionMode: 'deterministic_router',
  modelChoices: 0,
  mission: '사용자 목표를 결정론적 실행 계획으로 고정하고, 경계가 검증된 전문 에이전트를 순서대로 호출하며, 상태·예산·중지 조건·사람 승인 게이트를 코드로 통제한다.',
  owns: ['run_plan', 'routing', 'shared_state', 'budgets', 'stop_conditions', 'human_escalation'],
  receives: ['user_intent', 'agent_artifact', 'human_decision'],
  produces: ['run_plan', 'route_decision', 'completion_report'],
  allowedTools: ['read_run_state', 'write_run_state', 'delegate_fixed_agent', 'request_human_decision'],
  forbiddenActions: ['discover_products_directly', 'verify_claims_directly', 'write_publishable_copy', 'approve_own_output', 'publish_external'],
  stopConditions: ['missing_required_context', 'agent_contract_failure', 'budget_exhausted', 'unresolved_blocker', 'human_decision_required'],
  handoffTo: [AGENT_IDS.SCOUT, AGENT_IDS.VERIFIER, AGENT_IDS.WRITER, AGENT_IDS.GUARDIAN, 'human_approval']
});

export const SPECIALIST_AGENTS = deepFreeze([
  {
    id: AGENT_IDS.SCOUT,
    order: 2,
    nameKo: '제품 발굴 에이전트',
    nameEn: 'Product Scout',
    kind: 'specialist',
    boundaryBasis: ['different_evidence_regime', 'separate_tools_or_permissions'],
    mission: '관심 상승, 구매 의도, 시각적 시연 가능성, 계정 적합성을 근거로 제품 후보를 발굴·트리아지한다.',
    owns: ['candidate_discovery', 'trend_signals', 'purchase_intent_signals', 'saturation_signals'],
    receives: ['discovery_brief', 'account_profile', 'blocked_categories'],
    produces: ['candidate_set'],
    allowedTools: ['public_search', 'topic_search', 'trend_lookup', 'candidate_normalization'],
    forbiddenActions: ['declare_exact_product_match', 'invent_price_or_stock', 'write_final_copy', 'approve_content', 'publish_external'],
    stopConditions: ['no_source_evidence', 'blocked_category', 'candidate_identity_too_ambiguous'],
    handoffTo: [AGENT_IDS.ORCHESTRATOR]
  },
  {
    id: AGENT_IDS.VERIFIER,
    order: 3,
    nameKo: '제품 검증 에이전트',
    nameEn: 'Evidence Verifier',
    kind: 'specialist',
    boundaryBasis: ['different_evidence_regime', 'different_failure_mode', 'separate_tools_or_permissions'],
    mission: '정확한 제품·모델·판매처·미디어 권리·주장 근거를 확인하고 가격·재고·판매자 정보는 시점이 찍힌 증거 스냅샷으로 기록한다.',
    owns: ['canonical_identity', 'exact_match_status', 'source_evidence', 'media_rights', 'claim_evidence', 'price_stock_seller_snapshot'],
    receives: ['candidate_set', 'user_evidence', 'media_records'],
    produces: ['evidence_packet'],
    allowedTools: ['official_source_lookup', 'listing_lookup', 'cross_source_check', 'rights_check', 'price_stock_snapshot'],
    forbiddenActions: ['act_as_dedicated_price_agent', 'recommend_by_price_alone', 'write_final_copy', 'approve_content', 'publish_external'],
    stopConditions: ['exact_match_unresolved', 'rights_unresolved', 'conflicting_primary_sources', 'high_risk_claim_unverified'],
    handoffTo: [AGENT_IDS.ORCHESTRATOR]
  },
  {
    id: AGENT_IDS.WRITER,
    order: 4,
    nameKo: '콘텐츠 전략·초안 작성 에이전트',
    nameEn: 'Angle & Copy Writer',
    kind: 'specialist',
    boundaryBasis: ['separate_context', 'different_failure_mode'],
    mission: '검증된 증거 패킷만 사용해 서로 다른 네 가지 콘텐츠 전략 관점(angles)과 이에 1:1로 대응하는 한국어 Threads 초안 네 개(drafts)를 한 번에 설계·작성한다.',
    owns: ['audience_fit', 'content_goal', 'four_angles', 'hook_strategy', 'cta_strategy', 'draft_bundle', 'tone', 'readability', 'disclosure_placement'],
    receives: ['evidence_packet', 'account_profile', 'performance_summary', 'tone_profile'],
    produces: ['draft_bundle'],
    allowedTools: ['read_verified_evidence', 'read_account_rules', 'read_performance_summary', 'read_tone_examples'],
    forbiddenActions: ['add_unverified_facts', 'browse_for_new_facts', 'claim_personal_use_without_record', 'hide_affiliate_disclosure', 'approve_own_copy', 'publish_external'],
    stopConditions: ['insufficient_verified_value', 'all_angles_duplicate', 'missing_disclosure_requirement', 'unable_to_create_four_distinct_angles'],
    handoffTo: [AGENT_IDS.ORCHESTRATOR]
  },
  {
    id: AGENT_IDS.GUARDIAN,
    order: 5,
    nameKo: '독립 최종 검수 에이전트',
    nameEn: 'Integrity Guardian',
    kind: 'specialist',
    boundaryBasis: ['independent_critique', 'different_failure_mode'],
    mission: '작성자의 사적 추론을 상속하지 않고 초안의 사실성, 제품 일치, 직접 사용 표현, 저작권, 광고 고지, 중복, 과장, 정책 위험을 독립 검수한다.',
    owns: ['review_report', 'blocking_issues', 'revision_requests', 'approval_readiness'],
    receives: ['draft_bundle', 'evidence_packet', 'content_policy', 'duplicate_index'],
    produces: ['review_report'],
    allowedTools: ['claim_evidence_check', 'duplicate_check', 'policy_check', 'rights_record_check', 'disclosure_check'],
    forbiddenActions: ['rewrite_without_request', 'downgrade_blocker_to_warning', 'self_approve_external_action', 'publish_external'],
    stopConditions: ['critical_claim_mismatch', 'product_link_mismatch', 'rights_violation', 'missing_disclosure', 'high_risk_policy_violation'],
    handoffTo: [AGENT_IDS.ORCHESTRATOR]
  }
]);

export const AGENT_REGISTRY = deepFreeze([
  ORCHESTRATOR_CONTROLLER,
  ...SPECIALIST_AGENTS
]);

export const DETERMINISTIC_SERVICES = deepFreeze([
  {
    id: 'scheduler',
    reason: '예약 시각과 상태 전이는 규칙 기반으로 처리하며 창의적 판단이 필요하지 않다.'
  },
  {
    id: 'publisher_adapter',
    reason: '외부 게시는 승인·권한·멱등성 검사를 통과한 명령만 실행하는 결정적 어댑터여야 한다.'
  },
  {
    id: 'metrics_collector',
    reason: '조회·반응·클릭 수집은 원본 수치를 변형하지 않는 데이터 수집 작업이다.'
  },
  {
    id: 'audit_log',
    reason: '실행 이력은 에이전트 해석이 아닌 변경 불가능한 이벤트로 기록한다.'
  },
  {
    id: 'affiliate_yield_service',
    reason: '제휴 네트워크(쿠팡 파트너스·네이버 쇼핑커넥트) 스냅샷 검증·순기여(ROI) 계산·시간당 10회 한도 차단은 창의적 판단이 아닌 결정적 규칙 서비스로 처리한다.'
  },
  {
    id: 'public_showcase_projector',
    reason: '공개 쇼케이스(/showcase) 9필드 화이트리스트 투영·TTL 만료 철회·마크다운 내보내기는 모델이 아닌 default-deny 코드로 강제한다.'
  },
  {
    id: 'guardian_gate',
    reason: '오프셋 0 법정 대가성 고지, 16규칙 한국어 AI투·번역투, 원본 쇼핑몰 무추적 URL, BS-60 비영리 잠금 등 결정 가능한(decidable) 룰 검사는 모델 확인이 아닌 결정론적 코드 게이트로 집행한다.'
  }
]);

export function getAgentById(agentId) {
  return AGENT_REGISTRY.find((agent) => agent.id === agentId) ?? null;
}

export function isSpecialistAgentId(agentId) {
  return SPECIALIST_AGENTS.some((agent) => agent.id === agentId);
}

export function validateAgentRegistry(agents = AGENT_REGISTRY) {
  const errors = [];
  if (!Array.isArray(agents) || agents.length < 2) {
    return { ok: false, errors: ['Agent registry must include 1 deterministic controller and at least 1 boundary-justified specialist.'] };
  }

  const ids = agents.map((agent) => agent.id);
  const uniqueIds = new Set(ids);
  if (uniqueIds.size !== agents.length) errors.push('Agent IDs must be unique.');

  const validKindSet = new Set(VALID_AGENT_KINDS);
  for (const agent of agents) {
    if (!agent || typeof agent !== 'object' || typeof agent.id !== 'string' || !agent.id.trim()) {
      errors.push('Every registered node must be an object with a non-empty string id.');
      continue;
    }
    if (!validKindSet.has(agent.kind)) {
      errors.push(`${agent.id} has invalid kind '${agent.kind}'; every node must be 'controller' or 'specialist'.`);
    }
  }

  const controllers = agents.filter((agent) => agent?.kind === 'controller');
  if (controllers.length !== 1) {
    errors.push('Agent roster must contain exactly one deterministic controller.');
  } else {
    const ctrl = controllers[0];
    if (ctrl.id !== AGENT_IDS.ORCHESTRATOR) errors.push('Controller must be orchestrator.');
    if (ctrl.decisionMode !== 'deterministic_router' || ctrl.modelChoices !== 0) {
      errors.push('Orchestrator controller must be a deterministic_router with modelChoices === 0.');
    }
  }

  const specialists = agents.filter((agent) => agent?.kind === 'specialist');
  if (specialists.length < 1) {
    errors.push('Agent roster must contain at least one specialist.');
  }
  const hasDedicatedPriceNode = agents.some((agent) => {
    if (!agent || typeof agent !== 'object') return false;
    if (/price|pricing/i.test(String(agent.id ?? ''))) return true;
    if (agent.id === AGENT_IDS.VERIFIER) return false;
    const ownsPrice = (agent.owns ?? []).some((domain) => domain === 'price_stock_seller_snapshot' || /^(price|pricing)(_|$)|_price(_|$)/i.test(String(domain)));
    const toolsPrice = (agent.allowedTools ?? []).some((tool) => tool === 'price_stock_snapshot' || /^(price|pricing)(_|$)|_price(_|$)/i.test(String(tool)));
    return ownsPrice || toolsPrice;
  });
  if (hasDedicatedPriceNode) {
    errors.push('A dedicated price agent is not allowed; verifier exclusively owns price, stock, and seller snapshots.');
  }

  const parentHasZeroModelChoices = controllers.length === 1 && controllers[0]?.modelChoices === 0;
  const validBasisSet = new Set(VALID_AGENT_BOUNDARY_BASES);
  for (const agent of agents) {
    if (!agent || typeof agent !== 'object') continue;
    if (!agent.mission || !agent.produces?.length || !agent.stopConditions?.length) {
      errors.push(`${agent.id} is missing a mission, output contract, or stop condition.`);
    }
    if ((agent.allowedTools?.length ?? 0) > MAX_LOCAL_ACTION_TOOLS) {
      errors.push(`${agent.id} exceeds <= ${MAX_LOCAL_ACTION_TOOLS} local action-space tool bound (${agent.allowedTools.length}).`);
    }
    if (agent.allowedTools?.some((tool) => /publish_external|payment|purchase/i.test(tool))) {
      errors.push(`${agent.id} cannot own external publishing or payment tools.`);
    }
    if (agent.kind === 'specialist') {
      if (
        !Array.isArray(agent.boundaryBasis)
        || agent.boundaryBasis.length === 0
        || agent.boundaryBasis.some((b) => !validBasisSet.has(b))
      ) {
        errors.push(`${agent.id} is missing a valid MAOS agent-vs-skill boundaryBasis.`);
      } else if (
        parentHasZeroModelChoices
        && agent.boundaryBasis.every((b) => b === 'verified_action_space_reduction')
      ) {
        errors.push(`${agent.id} cannot rely solely on verified_action_space_reduction when the parent controller has modelChoices === 0.`);
      }
      if (
        !Array.isArray(agent.handoffTo)
        || agent.handoffTo.length === 0
        || agent.handoffTo.some((target) => target !== AGENT_IDS.ORCHESTRATOR)
      ) {
        errors.push(`${agent.id} must return control solely to the orchestrator (no sibling mesh).`);
      }
    }
  }

  const verifier = agents.find((agent) => agent.id === AGENT_IDS.VERIFIER);
  if (verifier && !verifier.owns?.includes('price_stock_seller_snapshot')) {
    errors.push('Verifier must own price, stock, and seller snapshots; no separate price agent is used.');
  }

  return { ok: errors.length === 0, errors };
}

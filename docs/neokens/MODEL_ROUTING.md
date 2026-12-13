# Model Routing
Implemented in `src/domain/ai-router.ts` and orchestrated by `src/services/trinity-intelligence.server.ts`.
- **13 Task Categories:** `simple_conversation`, `classification`, `data_extraction`, `summarisation`, `research`, `strategic_reasoning`, `coding`, `creative_direction`, `scriptwriting`, `campaign_planning`, `business_analysis`, `quality_evaluation`, `structured_data`.
- **4 Modes:** `economy`, `balanced`, `premium`, `manual`. Tasks requiring premium quality (`strategic_reasoning`, `creative_direction`, `scriptwriting`, `campaign_planning`, `business_analysis`) are never silently downgraded to `economy`.

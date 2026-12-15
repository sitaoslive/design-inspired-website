// Canonical application API. The existing server functions remain the single
// execution implementation to preserve their deployment identifiers.
export {
  getMuseStateFn as getTrinityStateFn,
  sendMuseMessageFn as sendTrinityMessageFn,
  fetchMuseGmailInboxFn as fetchTrinityGmailInboxFn,
  createMuseGmailDraftFn as createTrinityGmailDraftFn,
  getMuseBusinessSnapshotFn as getTrinityBusinessSnapshotFn,
  runMuseInternalActionFn as runTrinityInternalActionFn,
  decideNexusGraphFn,
  getNexusExecutionDetailsFn,
  recoverNexusOutcomeFn,
  checkNexusProviderResultFn,
  resolveNexusProviderResultFn,
  resumeNexusRemainingFn,
} from "./muse.functions";

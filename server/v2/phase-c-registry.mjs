import { deepFreeze } from "./versions.mjs";
import { policy } from "./phase-c-economics.mjs";

/**
 * Operation Capital Phase C (OC-A-001 D3/D4): the versioned Streetwear & Resale template.
 *
 * It reuses the existing `online-fashion-shop` id as template version 2 and is registered here, NOT in
 * business-templates.mjs, with status "test_only". The legacy registry keeps every template `inactive`, and
 * approvedStarterOffer() only ever sees `active` entries, so this template cannot be offered by that path.
 * Nothing here is reachable unless loadV2Config() builds `config.phaseC`, which hosted environments cannot do.
 */
export const STREETWEAR_TEMPLATE = deepFreeze({
  businessTypeId: policy.businessTypeId,
  version: policy.templateVersion,
  name: policy.name,
  status: "test_only",
  purchasable: false,
  reference: policy.reference
});

/** The only opening terms the Phase C service will honour (all numbers come from the approved policy module). */
export function streetwearOffer() {
  return deepFreeze({
    businessTypeId: policy.businessTypeId, version: policy.templateVersion, name: policy.name,
    setupCostG: policy.setupCostG, minimumOperatingReserveG: policy.minimumOperatingReserveG,
    entryCapitalG: policy.entryCapitalG, minimumLevel: policy.minimumLevel, capacity: policy.capacity, policyVersion: policy.version
  });
}

/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as acceptances from "../acceptances.js";
import type * as agentJudgments from "../agentJudgments.js";
import type * as attachments from "../attachments.js";
import type * as batchReview from "../batchReview.js";
import type * as batchImport from "../batchImport.js";
import type * as claudeReviews from "../claudeReviews.js";
import type * as communities from "../communities.js";
import type * as derivationMigration from "../derivationMigration.js";
import type * as devSeed from "../devSeed.js";
import type * as evidence from "../evidence.js";
import type * as evidenceVersions from "../evidenceVersions.js";
import type * as exports from "../exports.js";
import type * as firstPassReceipts from "../firstPassReceipts.js";
import type * as historicalClaims from "../historicalClaims.js";
import type * as inspectionReceipts from "../inspectionReceipts.js";
import type * as judgements from "../judgements.js";
import type * as internalAgentIntake from "../internalAgentIntake.js";
import type * as lib_acceptance from "../lib/acceptance.js";
import type * as lib_agentIntake from "../lib/agentIntake.js";
import type * as lib_agentJudgments from "../lib/agentJudgments.js";
import type * as lib_agentServiceUser from "../lib/agentServiceUser.js";
import type * as lib_assignedTaskPeriods from "../lib/assignedTaskPeriods.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_batchReviewChain from "../lib/batchReviewChain.js";
import type * as lib_bundleCodec from "../lib/bundleCodec.js";
import type * as lib_canonicalJson from "../lib/canonicalJson.js";
import type * as lib_countryYears from "../lib/countryYears.js";
import type * as lib_definitionRules from "../lib/definitionRules.js";
import type * as lib_evidenceVersions from "../lib/evidenceVersions.js";
import type * as lib_exportEligibility from "../lib/exportEligibility.js";
import type * as lib_firstPass from "../lib/firstPass.js";
import type * as lib_firstSubmission from "../lib/firstSubmission.js";
import type * as lib_functionChain from "../lib/functionChain.js";
import type * as lib_historicalClaims from "../lib/historicalClaims.js";
import type * as lib_identityFindings from "../lib/identityFindings.js";
import type * as lib_identityLinks from "../lib/identityLinks.js";
import type * as lib_importRow from "../lib/importRow.js";
import type * as lib_inspectionCollection from "../lib/inspectionCollection.js";
import type * as lib_intakeGate from "../lib/intakeGate.js";
import type * as lib_judgements from "../lib/judgements.js";
import type * as lib_judgmentReads from "../lib/judgmentReads.js";
import type * as lib_limits from "../lib/limits.js";
import type * as lib_locationAssertions from "../lib/locationAssertions.js";
import type * as lib_locationOutcome from "../lib/locationOutcome.js";
import type * as lib_objectReceipts from "../lib/objectReceipts.js";
import type * as lib_occupancies from "../lib/occupancies.js";
import type * as lib_occupancyImport from "../lib/occupancyImport.js";
import type * as lib_openCaseScreen from "../lib/openCaseScreen.js";
import type * as lib_partialDates from "../lib/partialDates.js";
import type * as lib_placeExport from "../lib/placeExport.js";
import type * as lib_placeRefs from "../lib/placeRefs.js";
import type * as lib_placeChangeBundle from "../lib/placeChangeBundle.js";
import type * as lib_placeChangeChecks from "../lib/placeChangeChecks.js";
import type * as lib_placeChangePublic from "../lib/placeChangePublic.js";
import type * as lib_placeRegistry from "../lib/placeRegistry.js";
import type * as lib_portalContracts from "../lib/portalContracts.js";
import type * as lib_probableSameAs from "../lib/probableSameAs.js";
import type * as lib_probableSameAsRecords from "../lib/probableSameAsRecords.js";
import type * as lib_pyRandom from "../lib/pyRandom.js";
import type * as lib_r2Presign from "../lib/r2Presign.js";
import type * as lib_rapidEntry from "../lib/rapidEntry.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_readMeter from "../lib/readMeter.js";
import type * as lib_reviewDecisionV2 from "../lib/reviewDecisionV2.js";
import type * as lib_scorerJudgments from "../lib/scorerJudgments.js";
import type * as lib_sensitivity from "../lib/sensitivity.js";
import type * as lib_sha256 from "../lib/sha256.js";
import type * as lib_sources from "../lib/sources.js";
import type * as lib_submissionReceiptModel from "../lib/submissionReceiptModel.js";
import type * as lib_submissionRequest from "../lib/submissionRequest.js";
import type * as lib_taskCountry from "../lib/taskCountry.js";
import type * as lib_taskEvents from "../lib/taskEvents.js";
import type * as lib_validators from "../lib/validators.js";
import type * as lib_wideEvidenceFields from "../lib/wideEvidenceFields.js";
import type * as lib_wireJson from "../lib/wireJson.js";
import type * as model from "../model.js";
import type * as occupancies from "../occupancies.js";
import type * as openCases from "../openCases.js";
import type * as placeChanges from "../placeChanges.js";
import type * as places from "../places.js";
import type * as rapidEntry from "../rapidEntry.js";
import type * as reviews from "../reviews.js";
import type * as revisionSeed from "../revisionSeed.js";
import type * as sources from "../sources.js";
import type * as submissionReceipts from "../submissionReceipts.js";
import type * as tasks from "../tasks.js";
import type * as trainingSeed from "../trainingSeed.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  acceptances: typeof acceptances;
  agentJudgments: typeof agentJudgments;
  attachments: typeof attachments;
  batchReview: typeof batchReview;
  batchImport: typeof batchImport;
  claudeReviews: typeof claudeReviews;
  communities: typeof communities;
  derivationMigration: typeof derivationMigration;
  devSeed: typeof devSeed;
  evidence: typeof evidence;
  evidenceVersions: typeof evidenceVersions;
  exports: typeof exports;
  firstPassReceipts: typeof firstPassReceipts;
  historicalClaims: typeof historicalClaims;
  inspectionReceipts: typeof inspectionReceipts;
  judgements: typeof judgements;
  internalAgentIntake: typeof internalAgentIntake;
  "lib/acceptance": typeof lib_acceptance;
  "lib/agentIntake": typeof lib_agentIntake;
  "lib/agentJudgments": typeof lib_agentJudgments;
  "lib/agentServiceUser": typeof lib_agentServiceUser;
  "lib/assignedTaskPeriods": typeof lib_assignedTaskPeriods;
  "lib/auth": typeof lib_auth;
  "lib/batchReviewChain": typeof lib_batchReviewChain;
  "lib/bundleCodec": typeof lib_bundleCodec;
  "lib/canonicalJson": typeof lib_canonicalJson;
  "lib/countryYears": typeof lib_countryYears;
  "lib/definitionRules": typeof lib_definitionRules;
  "lib/evidenceVersions": typeof lib_evidenceVersions;
  "lib/exportEligibility": typeof lib_exportEligibility;
  "lib/firstPass": typeof lib_firstPass;
  "lib/firstSubmission": typeof lib_firstSubmission;
  "lib/functionChain": typeof lib_functionChain;
  "lib/historicalClaims": typeof lib_historicalClaims;
  "lib/identityFindings": typeof lib_identityFindings;
  "lib/identityLinks": typeof lib_identityLinks;
  "lib/importRow": typeof lib_importRow;
  "lib/inspectionCollection": typeof lib_inspectionCollection;
  "lib/intakeGate": typeof lib_intakeGate;
  "lib/judgements": typeof lib_judgements;
  "lib/judgmentReads": typeof lib_judgmentReads;
  "lib/limits": typeof lib_limits;
  "lib/locationAssertions": typeof lib_locationAssertions;
  "lib/locationOutcome": typeof lib_locationOutcome;
  "lib/objectReceipts": typeof lib_objectReceipts;
  "lib/occupancies": typeof lib_occupancies;
  "lib/occupancyImport": typeof lib_occupancyImport;
  "lib/openCaseScreen": typeof lib_openCaseScreen;
  "lib/partialDates": typeof lib_partialDates;
  "lib/placeExport": typeof lib_placeExport;
  "lib/placeRefs": typeof lib_placeRefs;
  "lib/placeChangeBundle": typeof lib_placeChangeBundle;
  "lib/placeChangeChecks": typeof lib_placeChangeChecks;
  "lib/placeChangePublic": typeof lib_placeChangePublic;
  "lib/placeRegistry": typeof lib_placeRegistry;
  "lib/portalContracts": typeof lib_portalContracts;
  "lib/probableSameAs": typeof lib_probableSameAs;
  "lib/probableSameAsRecords": typeof lib_probableSameAsRecords;
  "lib/pyRandom": typeof lib_pyRandom;
  "lib/r2Presign": typeof lib_r2Presign;
  "lib/rapidEntry": typeof lib_rapidEntry;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/readMeter": typeof lib_readMeter;
  "lib/reviewDecisionV2": typeof lib_reviewDecisionV2;
  "lib/scorerJudgments": typeof lib_scorerJudgments;
  "lib/sensitivity": typeof lib_sensitivity;
  "lib/sha256": typeof lib_sha256;
  "lib/sources": typeof lib_sources;
  "lib/submissionReceiptModel": typeof lib_submissionReceiptModel;
  "lib/submissionRequest": typeof lib_submissionRequest;
  "lib/taskCountry": typeof lib_taskCountry;
  "lib/taskEvents": typeof lib_taskEvents;
  "lib/validators": typeof lib_validators;
  "lib/wideEvidenceFields": typeof lib_wideEvidenceFields;
  "lib/wireJson": typeof lib_wireJson;
  model: typeof model;
  occupancies: typeof occupancies;
  openCases: typeof openCases;
  placeChanges: typeof placeChanges;
  places: typeof places;
  rapidEntry: typeof rapidEntry;
  reviews: typeof reviews;
  revisionSeed: typeof revisionSeed;
  sources: typeof sources;
  submissionReceipts: typeof submissionReceipts;
  tasks: typeof tasks;
  trainingSeed: typeof trainingSeed;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};

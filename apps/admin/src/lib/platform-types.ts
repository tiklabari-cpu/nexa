/**
 * The platform contract's wire types, named once (tm 389.6). Type-only: they come from the
 * generated `packages/contract/src/generated/platform.ts` and cost the bundle nothing.
 */
import type { platformComponents } from '@siyahtus/contract';

type Schemas = platformComponents['schemas'];

export type PlatformMe = Schemas['PlatformMe'];
export type PlatformSession = Schemas['PlatformSession'];
export type PlatformSessionList = Schemas['PlatformSessionList'];
export type PlatformEndedCount = Schemas['PlatformEndedCount'];
export type PlatformRecoveryCodes = Schemas['PlatformRecoveryCodes'];
export type PlatformSignIn = Schemas['PlatformSignIn'];
export type PlatformTotpEnrollment = Schemas['PlatformTotpEnrollment'];
export type PlatformTotpActivation = Schemas['PlatformTotpActivation'];
export type PlatformTotpDisabled = Schemas['PlatformTotpDisabled'];
export type PlatformTotpVerification = Schemas['PlatformTotpVerification'];
export type PlatformSessionEnvelope = Schemas['PlatformSessionEnvelope'];
export type PlatformMeta = Schemas['PlatformMeta'];
export type PlatformLoginRequest = Schemas['PlatformLoginRequest'];
export type PlatformCodeRequest = Schemas['PlatformCodeRequest'];
export type PlatformVerifyRequest = Schemas['PlatformVerifyRequest'];
export type PlatformInviteAcceptRequest = Schemas['PlatformInviteAcceptRequest'];

export type PlatformDashboardKpis = Schemas['PlatformDashboardKpis'];
export type PlatformDashboardSignups = Schemas['PlatformDashboardSignups'];
export type PlatformDashboardHealth = Schemas['PlatformDashboardHealth'];
export type PlatformHealthSnapshot = Schemas['PlatformHealthSnapshot'];
export type PlatformComponentStatus = Schemas['PlatformComponentStatus'];

export type PlatformLicenseStatus = Schemas['PlatformLicenseStatus'];
export type PlatformPlan = Schemas['PlatformPlan'];
export type PlatformWorkspaceSummary = Schemas['PlatformWorkspaceSummary'];
export type PlatformWorkspaceList = Schemas['PlatformWorkspaceList'];
export type PlatformWorkspaceDetail = Schemas['PlatformWorkspaceDetail'];
export type PlatformWorkspace = Schemas['PlatformWorkspace'];
export type PlatformWorkspaceActionResult = Schemas['PlatformWorkspaceActionResult'];
export type PlatformWorkspaceOverrides = Schemas['PlatformWorkspaceOverrides'];
export type PlatformWorkspaceOverridesEnvelope = Schemas['PlatformWorkspaceOverridesEnvelope'];
export type PlatformWorkspacePurgeQueue = Schemas['PlatformWorkspacePurgeQueue'];
export type PlatformWorkspaceMemberList = Schemas['PlatformWorkspaceMemberList'];
export type PlatformWorkspaceBrandList = Schemas['PlatformWorkspaceBrandList'];
export type PlatformWorkspaceUsage = Schemas['PlatformWorkspaceUsage'];
export type PlatformWorkspaceSubscription = Schemas['PlatformWorkspaceSubscription'];
export type PlatformWorkspaceInvoiceList = Schemas['PlatformWorkspaceInvoiceList'];
export type PlatformWorkspaceSandbox = Schemas['PlatformWorkspaceSandbox'];
export type PlatformWorkspaceNote = Schemas['PlatformWorkspaceNote'];
export type PlatformWorkspaceNoteList = Schemas['PlatformWorkspaceNoteList'];
export type PlatformWorkspaceImpersonationList = Schemas['PlatformWorkspaceImpersonationList'];
export type PlatformWorkspaceAiSummary = Schemas['PlatformWorkspaceAiSummary'];
export type PlatformWorkspaceAuditList = Schemas['PlatformWorkspaceAuditList'];
export type PlatformSupportLookup = Schemas['PlatformSupportLookup'];
export type PlatformImpersonation = Schemas['PlatformImpersonation'];
export type PlatformImpersonationList = Schemas['PlatformImpersonationList'];
export type PlatformImpersonationStarted = Schemas['PlatformImpersonationStarted'];
export type PlatformImpersonationEnded = Schemas['PlatformImpersonationEnded'];

export type PlatformAccountSummary = Schemas['PlatformAccountSummary'];
export type PlatformAccountList = Schemas['PlatformAccountList'];
export type PlatformAccount = Schemas['PlatformAccount'];
export type PlatformAccountDetail = Schemas['PlatformAccountDetail'];
export type PlatformAccountActionResult = Schemas['PlatformAccountActionResult'];
export type PlatformAccountErased = Schemas['PlatformAccountErased'];
export type PlatformAccountExport = Schemas['PlatformAccountExport'];

export type PlatformBillingPlanList = Schemas['PlatformBillingPlanList'];
export type PlatformSubscriptionList = Schemas['PlatformSubscriptionList'];
export type PlatformInvoiceList = Schemas['PlatformInvoiceList'];
export type PlatformBillingPackages = Schemas['PlatformBillingPackages'];
export type PlatformRevenue = Schemas['PlatformRevenue'];
export type PlatformCredit = Schemas['PlatformCredit'];
export type PlatformCreditList = Schemas['PlatformCreditList'];
export type PlatformCreditEnvelope = Schemas['PlatformCreditEnvelope'];
export type PlatformPaymentRequest = Schemas['PlatformPaymentRequest'];
export type PlatformPaymentRequestList = Schemas['PlatformPaymentRequestList'];
export type PlatformPaymentRequestEnvelope = Schemas['PlatformPaymentRequestEnvelope'];
export type PlatformSwiftPayment = Schemas['PlatformSwiftPayment'];
export type PlatformSwiftPaymentList = Schemas['PlatformSwiftPaymentList'];
export type PlatformSwiftPaymentEnvelope = Schemas['PlatformSwiftPaymentEnvelope'];
export type PlatformPaymentProviders = Schemas['PlatformPaymentProviders'];
export type PlatformBankDetails = Schemas['PlatformBankDetails'];
export type PlatformSwiftBankDetails = Schemas['PlatformSwiftBankDetails'];
export type PlatformIssuerProfile = Schemas['PlatformIssuerProfile'];
export type PlatformIssuerParty = Schemas['PlatformIssuerParty'];

export type PlatformGlobalUsage = Schemas['PlatformGlobalUsage'];
export type PlatformTopUsage = Schemas['PlatformTopUsage'];
export type PlatformUsageTopMeter = Schemas['PlatformUsageTopMeter'];
export type PlatformWorkspaceUsageDetail = Schemas['PlatformWorkspaceUsageDetail'];
export type PlatformWorkspaceAiCapsResult = Schemas['PlatformWorkspaceAiCapsResult'];
export type PlatformAiCapLayers = Schemas['PlatformAiCapLayers'];
export type PlatformPlanAiCaps = Schemas['PlatformPlanAiCaps'];
export type PlatformPlanAiCapsResult = Schemas['PlatformPlanAiCapsResult'];
export type PlatformDeploymentSettings = Schemas['PlatformDeploymentSettings'];
export type PlatformAnnouncement = Schemas['PlatformAnnouncement'];
export type PlatformMaintenance = Schemas['PlatformMaintenance'];
export type PlatformSettingsPatchRequest = Schemas['PlatformSettingsPatchRequest'];
export type PlatformMaintenanceRequest = Schemas['PlatformMaintenanceRequest'];
export type PlatformEffectiveConfig = Schemas['PlatformEffectiveConfig'];
export type PlatformEffectiveConfigEntry = Schemas['PlatformEffectiveConfigEntry'];
export type PlatformAiSettings = Schemas['PlatformAiSettings'];
export type PlatformAiSettingsRequest = Schemas['PlatformAiSettingsRequest'];
export type PlatformAiConnectionTest = Schemas['PlatformAiConnectionTest'];
export type PlatformAiConnectionTestRequest = Schemas['PlatformAiConnectionTestRequest'];
export type PlatformAiReembedStatus = Schemas['PlatformAiReembedStatus'];
export type PlatformOperationsJob = Schemas['PlatformOperationsJob'];
export type PlatformOperationsScheduler = Schemas['PlatformOperationsScheduler'];
export type PlatformOperationsRunResult = Schemas['PlatformOperationsRunResult'];
export type PlatformOperationsWebhooks = Schemas['PlatformOperationsWebhooks'];
export type PlatformOperationsSiem = Schemas['PlatformOperationsSiem'];
export type PlatformOperationsPartitions = Schemas['PlatformOperationsPartitions'];
export type PlatformOperationsEnsureResult = Schemas['PlatformOperationsEnsureResult'];
export type PlatformOperationsUnverifiedSignups = Schemas['PlatformOperationsUnverifiedSignups'];
export type PlatformOperationsPurgeResult = Schemas['PlatformOperationsPurgeResult'];
export type PlatformOperationsJobs = Schemas['PlatformOperationsJobs'];
export type PlatformOperationsComponents = Schemas['PlatformOperationsComponents'];

export type PlatformBlocklistKind = Schemas['PlatformBlocklistKind'];
export type PlatformBlocklistEntry = Schemas['PlatformBlocklistEntry'];
export type PlatformBlocklistList = Schemas['PlatformBlocklistList'];
export type PlatformFailedLogins = Schemas['PlatformFailedLogins'];
export type PlatformSignupsByIp = Schemas['PlatformSignupsByIp'];
export type PlatformAbuseCounters = Schemas['PlatformAbuseCounters'];
export type PlatformCounted = Schemas['PlatformCounted'];

export type PlatformAlertKind = Schemas['PlatformAlertKind'];
export type PlatformAlertPrefs = Schemas['PlatformAlertPrefs'];
export type PlatformAlertPrefsUpdate = Schemas['PlatformAlertPrefsUpdate'];

export type PlatformGuardrailCatalog = Schemas['PlatformGuardrailCatalog'];
export type PlatformGuardrailCatalogItem = Schemas['PlatformGuardrailCatalogItem'];
export type PlatformCrisisTextDrafts = Schemas['PlatformCrisisTextDrafts'];
export type PlatformCrisisTextDraftsRequest = Schemas['PlatformCrisisTextDraftsRequest'];
export type PlatformTemplateCatalog = Schemas['PlatformTemplateCatalog'];
export type PlatformTemplateInstall = Schemas['PlatformTemplateInstall'];
export type PlatformTemplateInstallList = Schemas['PlatformTemplateInstallList'];
export type PlatformCompliancePack = Schemas['PlatformCompliancePack'];
export type PlatformQaRubric = Schemas['PlatformQaRubric'];
export type PlatformToolCatalog = Schemas['PlatformToolCatalog'];

export type PlatformRole = Schemas['PlatformRole'];
export type PlatformAdmin = Schemas['PlatformAdmin'];
export type PlatformAdminList = Schemas['PlatformAdminList'];
export type PlatformInvite = Schemas['PlatformInvite'];
export type PlatformInviteList = Schemas['PlatformInviteList'];
export type PlatformInviteCreated = Schemas['PlatformInviteCreated'];

export type PlatformAuditAction = Schemas['PlatformAuditAction'];
export type PlatformAuditEntry = Schemas['PlatformAuditEntry'];
export type PlatformAuditList = Schemas['PlatformAuditList'];
export type PlatformAuditVerification = Schemas['PlatformAuditVerification'];

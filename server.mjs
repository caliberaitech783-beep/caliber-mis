import {readEntryTransfers} from './server/services/log-book-transfer-history.mjs';
import {useHandoverPartnerCache,handoverPartnerCacheStats} from './shared/vlb-trip-handover.mjs';
import {autoSaveStepStats} from './server/services/auto-save-steps.mjs';
import {activeBookReader} from './shared/active-log-books.mjs';
import {registerLmvImport} from './server/routes/lmv-import.mjs';
import {reportLane} from './server/services/report-lane.mjs';
import {pulsePerformanceHandler} from './server/routes/pulse-performance.mjs';
import {attendanceAnswerCache,attendanceReadyAnswers,attendanceDayPieces,otDayCards} from './server/services/attendance-answer-cache.mjs';
import {attendanceReadTimes,otWeekReadTimes} from './server/services/attendance-read-times.mjs';
import {assertProductionSecurityConfig,legacyPasswordRouteGuard} from './server/services/production-security-config.mjs';
import {operationalScanSql} from './shared/operational-start.mjs';
import {registerClientErrorReports} from './server/routes/client-error-report.mjs';
import {scanDuplicateFlags} from './server/services/scan-duplicates.mjs';
import {environmentLabelFromEnv} from './shared/environment-label.mjs';
import {isMisAdministrator,requireMisAdministrator} from './shared/mis-admin-access.mjs';
import {REPORT_LINK_WORDS,mayOpenReportLink,reportLinkDownload,reportLinkFileName,reportLinkId,reportLinkKind,reportLinkPage,reportLinkRefusal} from './shared/report-link.mjs';
import {registerMisTelegram} from './server/routes/mis-telegram.mjs';
import {registerReleaseNotice,RELEASE_NOTICE_PURPOSE} from './server/routes/release-notice.mjs';
import {registerVehicleTransferExpress} from './server/routes/vehicle-transfer-express.mjs';
import {registerTemporaryTransfers} from './server/routes/temporary-transfers.mjs';
import {registerEquipmentCreateExpress} from './server/routes/equipment-create-express.mjs';
import {registerEquipmentAliases,reconcileEquipmentAliases,readAliasApprover,misManagerLogins,sendAliasWeeklySummary,demoteUnapprovedAliases,aliasOtpEnabled} from './shared/equipment-aliases.mjs';
import {createOtpDelivery,telegramOutboxSender} from './server/services/otp-delivery.mjs';
import {createVlbBatchAlertWorker,registerVlbBatchAlertSettings,readAlertSettings} from './server/routes/vlb-batch-alerts.mjs';
import {createEquipmentMismatchWorker,registerEquipmentMismatch} from './server/routes/equipment-pulse-mismatch.mjs';
import {createAutomationCentre,registerAutomationCentre} from './server/routes/automation-centre.mjs';
import {automationOn,configureAutomationSwitches} from './server/services/automation-switches.mjs';
import {automationChannelFor} from './server/services/automation-channels.mjs';
import {createPulseWriter} from './server/rules/pulse-writer.mjs';
import {createPulseTransferSwitch} from './server/services/pulse-transfer-switch.mjs';
import {acceptancePeople,completeAcceptance,createTransferPulseQueue,findTransferEquipment,queueAcceptance} from './server/rules/vehicle-transfer-acceptance.mjs';
import {registerPulsePending,remindPendingPulse} from './server/routes/pulse-pending.mjs';
import {sendDeletionOtp as sendScopedDeletionOtp,sendReleaseOtp} from './server/services/deletion-whatsapp.mjs';
import {registerReleaseOtp} from './server/routes/release-otp.mjs';
import {registerBatchChangeApproval} from './server/routes/batch-change-approval.mjs';
import {createReleaseOtpDelivery,createReleaseApprovalDelivery,createReleaseApprovalSample,releaseApproverLogins,ownerTelegramLogins} from './server/services/release-otp-delivery.mjs';
import {registerReleaseReport} from './server/routes/release-report.mjs';
import {createScanBatchReporter,scanBatchReportEnabled} from './server/services/scan-batch-report.mjs';
import {createHealthReporter,healthReportEnabled,isLiveSlot} from './server/services/health-report.mjs';
import {createShiftReporter,shiftReportEnabled} from './server/services/shift-report-summary.mjs';
import {createLockDeadline} from './server/services/shift-lock-deadline.mjs';
import {createSpeedAlarm,speedAlarmEnabled} from './server/services/speed-alarm.mjs';
import {createSpeedHistory} from './server/services/speed-history.mjs';
import {pageStepStats,sideReadStatus} from './server/services/vlb-page-steps.mjs';
import {pageReuseStatus} from './server/services/vlb-page-reuse.mjs';
import {healthReportLogins} from './server/services/health-report-people.mjs';
import {createGithubOidcVerifier} from './server/services/github-oidc.mjs';
import {scanBlobConfig,createScanBlobStorage} from './server/services/scan-blob-storage.mjs';
import {enforceContentDeletionPolicy,CONTENT_DELETION_POLICY} from './server/rules/content-deletion-policy.mjs';
import {registerScanBackup} from './server/routes/scan-backup.mjs';
import {logBookSiteScope,siteAllowed} from './shared/log-book-access.mjs';
import {registerGroqScanSettings} from './server/routes/groq-scan-settings.mjs';
import {createIntegrationSecretStore} from './server/services/integration-secret-store.mjs';
import {registerScannerConnectorAuth} from './server/routes/scanner-connector-auth.mjs';
import {installMisCredentialClient} from './server/routes/mis-credential-client.mjs';
import {installMisLoginHandoff} from './server/routes/mis-login-handoff.mjs';
import {authorizeMisRequest} from './shared/mis-application-access.mjs';
import {misDatabaseConfig,databasePoolMax,databasePoolSettings} from './server/rules/mis-database-config.mjs';
import {registerMisDomainRedirect} from './server/routes/mis-domain.mjs';
import {registerHrModule} from './server/routes/hr-module.mjs';
import {registerMisSharedSignIn} from './server/routes/mis-shared-signin.mjs';
import {sharedMisDashboardIdentity} from './server/rules/mis-dashboard-identity.mjs';
import {registerMasterSync} from './server/routes/master-sync.mjs';
import {createHrEmployeeSync} from './server/services/hr-employee-sync.mjs';
import {createHrDeputationWatch} from './server/services/hr-deputations.mjs';
import {isOneDayOtpHead} from './shared/hr-deputations.mjs';
import {createHrEmployeeMinuteCopy} from './server/services/hr-employee-minute-copy.mjs';
import {createDriveSpaceAlert} from './server/services/drive-space-alert.mjs';
import {createExchangeFilingWatch,EXCHANGE_FILING_LOGINS} from './server/services/exchange-filing-watch.mjs';
import {createShiftRuleReminder} from './server/services/shift-rule-reminder.mjs';
import {createHrSiteMoveOutbox} from './server/services/hr-site-move-outbox.mjs';
import {createHrBatchOutbox} from './server/services/hr-batch-outbox.mjs';
import {createHrAttendanceDayWatch} from './server/services/hr-attendance-day-watch.mjs';
import {registerEmployeeMaster} from './server/routes/employee-master.mjs';
import {registerCdirHrCompare} from './server/routes/cdir-hr-compare.mjs';
import {createEmployeeMasterDoor,registerEmployeeMasterDoor} from './server/routes/employee-master-door.mjs';
import {createAttendanceApproval,registerAttendanceApproval} from './server/routes/attendance-approval.mjs';
import {createHrAttendanceChange,registerHrAttendanceChange} from './server/routes/hr-attendance-change.mjs';
import {requireHrAttendance,sharedHrGrantCheck} from './server/routes/hr-attendance-access.mjs';
import {sharedHrLink} from './server/services/hr-link.mjs';
import {registerHrCardBatches} from './server/routes/hr-card-batches.mjs';
import {sharedLogBookSites} from './server/services/log-book-site-list.mjs';
import {registerHrMasterImport} from './server/routes/hr-master-import.mjs';
import {registerAFormMaster} from './server/routes/a-form-master.mjs';
import {registerErpEmployees} from './server/routes/erp-employee-source.mjs';
import {registerEmployeeSiteMoves} from './server/routes/employee-site-move.mjs';
import {registerCaliberRecheck} from './server/routes/caliber-recheck.mjs';
import {registerCategoryTransfer} from './server/routes/category-transfer.mjs';
import {registerAttendanceMasters} from './server/routes/attendance-masters.mjs';
import {createFinalRoster,registerFinalRoster} from './server/routes/final-roster.mjs';
import {createDailyMapping,registerDailyMapping} from './server/routes/daily-mapping.mjs';
import {createPayLists,registerPayLists} from './server/routes/pay-lists.mjs';
import {createTelegramSendPdf,registerTelegramSendPdf} from './server/routes/telegram-send-pdf.mjs';
import {createLeaveMaster,registerLeaveMaster} from './server/routes/leave-master.mjs';
import {createSalary,registerSalary} from './server/routes/salary.mjs';
import {createPayrollDashboard,registerPayrollDashboard} from './server/routes/payroll-dashboard.mjs';
import {createSalaryApproval,registerSalaryApproval} from './server/routes/salary-approval.mjs';
import {createSalaryRerun,registerSalaryRerun} from './server/routes/salary-rerun.mjs';
import {registerSalaryHoldHr} from './server/routes/salary-hold-hr.mjs';
import {registerFinalRosterHr,misSessionOfLogin} from './server/routes/final-roster-hr.mjs';
import {registerSalaryProcessingHr} from './server/routes/salary-processing-hr.mjs';
import {registerPayrollDashboardHr} from './server/routes/payroll-dashboard-hr.mjs';
import {registerRosterCopyHr} from './server/routes/roster-copy-hr.mjs';
import {createWorkingNowHr,registerWorkingNowHr} from './server/routes/working-now-hr.mjs';
import {createSalaryTracker,registerSalaryTracker} from './server/routes/salary-tracker.mjs';
import {createSalaryBank,registerSalaryBank} from './server/routes/salary-bank.mjs';
import {createSalaryNotices} from './server/routes/salary-notices.mjs';
import {createSalaryHrLoans} from './server/routes/salary-hr-loans.mjs';
import {createSalaryHrIncrements} from './server/routes/salary-hr-increments.mjs';
import {createSalaryHrHeadcount} from './server/routes/salary-hr-headcount.mjs';
import {registerLocalDocumentScanning} from './server/routes/local-document-scanning.mjs';
import {createLocalCardArchive,scanArchiveConfig} from './server/services/scan-card-archive.mjs';
import {registerBulkCardScanning} from './server/routes/bulk-card-scanning.mjs';
import {registerErpMasters} from './server/routes/erp-master-sync.mjs';
import {bdmsEffectiveReport} from './shared/telegram-bdms-period.mjs';
import {registerPulseMasterSync} from './server/routes/pulse-master-sync.mjs';
import {createPulseSignInBridge} from './server/services/pulse-signin-bridge.mjs';
import {createPulseBreakdownMirror} from './server/services/pulse-breakdown-mirror.mjs';
import {registerEquipmentMasterOtp} from './server/routes/equipment-master-otp.mjs';
import {registerTripVerification} from './server/routes/pulse-trip-verification.mjs';
import {registerLogBooks} from './server/routes/log-book.mjs';
import {attendanceDayStoreEnabled} from './server/services/attendance-day-store.mjs';
import {operationsDayStoreEnabled} from './server/services/operations-day-store.mjs';
import {reportPrebuildEnabled} from './server/services/report-pieces.mjs';
import {accountLedgerQueries} from './server/rules/iboss-account-ledger.mjs';
import {bdmsChatAnswer,bdmsChatCanRead,bdmsChatFlow,bdmsChatQueryAllowed,bdmsChatIntent} from './shared/telegram-bdms-chatbot.mjs';
import {bdmsChatConversation} from './server/rules/telegram-bdms-conversation.mjs';
import {telegramBdmsAccountChoice} from './server/rules/telegram-bdms-account.mjs';
import {telegramChatbotLink} from './server/rules/telegram-chatbot-link.mjs';
import {sendTelegramWelcomeAudio} from './server/services/telegram.mjs';
import {oracleAccountLedger} from './server/services/oracle-db.mjs';
import {companyCode} from './server/rules/iboss-company-scope.mjs';
import {installTenderIdentity} from './server/routes/tender-identity.mjs';
import {accountPageQuery,accountPageNumber} from './server/rules/iboss-account-pages.mjs';
import {canEditBreakdownResponsibility} from './server/rules/breakdown-responsibility.mjs';
import {canReopenBreakdown,reopenBreakdownError} from './server/rules/reopen-breakdown.mjs';
import {ibossAccountsEligible,ibossAccountsAllowed,accountSectionAllowed} from './shared/iboss-access.mjs';
import {assignedUserRoles,hasAccountRole,accountPrivileges} from './shared/account-role-access.mjs';
import {dashboardMetric} from './server/rules/iboss-dashboard.mjs';
import express from 'express';
import {rowSecurityContext,rowSecurityPool,initializeRowSecurity,withoutRowSecurityRequest,currentRequest} from './server/services/row-security.mjs';
import {browserSessionMiddleware} from './server/middleware/browser-session-security.mjs';
import {registerAccountSecurity} from './server/routes/account-security.mjs';
import {securityHeaders,protectStaticFiles,createLoginLimiter} from './server/middleware/http-security.mjs';
import {requestHistorySnapshotSql,requestHistoryTimelineSql} from './server/rules/request-history-payload.mjs';
import {retryDatabaseRead} from './server/rules/database-read-retry.mjs';
import {measureRequestHistoryPayload} from './server/rules/request-history-diagnostics.mjs';
import {applySchemaMigration} from './server/services/schema-migration.mjs';
import {oracleAccountsCount,oracleDashboardCount,oracleStockStatement,oraclePurchaseOrderReport,oracleGrnRegister,oraclePoGrnReconciliation,oracleAccounts,oracleAccountsDashboard,oracleAccountsDashboardMetric,oracleReportMerge,oracleReportMergeTrail} from './server/services/oracle-db.mjs';
import {resolveSelection,mergeChain} from './shared/iboss-report-merge.mjs';
import {accountView,ACCOUNT_SECTIONS} from './shared/iboss-accounts.mjs';
import {purchaseOrderRange} from './shared/purchase-order-report.mjs';
import {fleetErpUpdates} from './server/rules/fleet-erp-sync.mjs';
import {correctionErrorIsActionable,returnFailedCorrection,validateReturnedCorrection} from './server/rules/request-correction-return.mjs';
import {currentBirthdayNames} from './server/services/info-pulse-birthdays.mjs';
import compression from 'compression';
import {createNotificationFeed} from './server/rules/notification-feed.mjs';
import {formatDisplayDate,formatDisplayDateTime} from './shared/date-time-format.mjs';
import pg from 'pg';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createReadStream,createWriteStream,existsSync,promises as fs,readFileSync} from 'node:fs';
import os from 'node:os';
import {Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createHash,randomUUID} from 'node:crypto';
import {PC_BACKUP_KEY_LIMIT,PC_BACKUP_KEY_SETTING,createAttemptLimiter,createPcBackupKey,matchPcBackupKey,normalizePcBackupKeys,publicPcBackupKeys} from './server/services/pc-backup-keys.mjs';
import {certificateSummary,generatePrintHelperSigning,resolvePrintHelperSigning,signPrintRequest} from './server/services/print-helper-signing.mjs';
import {createSessionStore} from './server/services/auth-session.mjs';
import {repairLegacySessionDefaults} from './server/rules/auth-session-schema.mjs';
import {initializeLoginHistory,registerLoginHistoryRoutes,registerSignInLocationRoute} from './server/routes/user-login-history.mjs';
import {registerTabUsageRoutes} from './server/routes/tab-usage.mjs';
import {registerPrintDownloadLog} from './server/routes/print-download-log.mjs';
import {createSignInLocationGuard} from './server/rules/sign-in-location.mjs';
import {parseIndiaRequestDateTime} from './shared/request-time.mjs';
import {REQUEST_TIMELINE_FIELDS,parseRequestTimelineTimestamp,requestExpectedCompletionValue,validateRequestTimelineChange,buildRequestTimelineChanges,requestTimelineEvents,requestTimelineDurations} from './shared/request-timeline.mjs';
import {requestsWithDoorNumbers} from './shared/equipment-door.mjs';
import {hashPassword,initializeUserCredentials,publicUserRecord,verifyPassword} from './server/services/password-auth.mjs';
import {generatePasswordResetOtp,PASSWORD_RESET_MAX_ATTEMPTS,PASSWORD_RESET_MAX_REQUESTS_PER_HOUR,PASSWORD_RESET_OTP_TTL_MINUTES,passwordResetValidationError,validPasswordResetOtp} from './server/services/password-reset.mjs';
import {equipmentIdentity} from './server/rules/equipment-identity.mjs';
import {mergePrivilegeRecords} from './server/rules/privilege-record.mjs';
import {generalUserCanAccessMenu,loginRecordCandidates,normalizeUserAccessLabels,resolveMobileAccess,userLoginCandidates} from './shared/mobile-access.mjs';
import {resolveRequestIssues,hasOutstandingRequestIssues,REQUEST_CLOSE_STATUSES,requestDateTimeValue,validMeterEvidenceDataUrl,validMeterReading,validMeterReadings,validateClosingMeterReadings,validRequestAudioDataUrl,validTripCardImageDataUrl} from './shared/request-workflow.mjs';
import {isIdleVehicleRequest} from './shared/request-idle.mjs';
import {PRODUCTION_FIRST_TRIP_ROLLOUT_LABEL,isProductionFirstTripRequired} from './shared/info-pulse-data.mjs';
import {createFeedCache} from './server/rules/request-feed-cache.mjs';
import {validComplaintMedia} from './shared/complaint-media.mjs';
import {accessAllows,ensureDirectoryMenuAccess,managerRoleSelection,masterAccessAllows,normalizeAdminLevel} from './shared/admin-access.mjs';
import {CDIR_CASCADES,CDIR_MASTERS,CDIR_MASTER_NAMES,CDIR_UNIQUE_KEYS,cdirCaps,cdirDirectoryFromMasters,cdirEmployeeError,cdirMastersFromDirectory,cdirNormalizeRecord,isCdirMaster} from './shared/cdir-masters.mjs';
import {cdirDirectoryForViewer,cdirViewerContext} from './server/rules/cdir-access.mjs';
import {CDIR_DELETION_SCHEMA,registerCdirDeletions,deletionProtectedMaster,cdirDirectAdministrator} from './server/routes/cdir-deletion.mjs';
import {cdirApprovalRecipients} from './server/rules/cdir-approval-routing.mjs';
import {canEditCdirEmployee,registerCdirEmployeeEdit} from './server/routes/cdir-employee-edit.mjs';
import {EMPLOYEE_TRANSFER_SCHEMA,registerEmployeeTransfers,employeeTransferAccess,employeeTransferVisible,employeeTransferSiteAllowed} from './server/routes/employee-transfer.mjs';
import {mergeCdirReportingSuperiors} from './shared/cdir-organisation.mjs';
import {replaceCdirRoster} from './server/services/cdir-roster-import.mjs';
import {JSON_BODY_CONTENT_TYPES} from './shared/request-body-transport.mjs';
import {maintenanceMetersRequired,requireMaintenanceMeters} from './shared/maintenance-meter-required.mjs';
import {normalizeMobileNavigationVisibility} from './shared/navigation-visibility.mjs';
import {TICKET_CATEGORIES,managerUserRole,ticketReference,validTicketMediaDataUrl} from './server/rules/ticket-workflow.mjs';
import {oracleConfigured,oracleDriverLookup,oracleEquipmentMasterRecords,oracleEquipmentTransfers,oracleHealth,oracleLatestFleetDrivers} from './server/services/oracle-db.mjs';
import {withFleetDriverNames} from './server/rules/fleet-driver-names.mjs';
import {transferSyncDate} from './server/rules/transfer-sync-date.mjs';
import {applyLatestTransfer,equipmentMatchKeys,isAllowedOracleEquipment,latestTransferByEquipment,oracleEquipmentMasterRecord,transferMasterRecord} from './server/rules/equipment-transfer-sync.mjs';
import {createTicketMailer,sendTicketRaisedEmail,ticketEmailConfiguration} from './server/services/ticket-email.mjs';
import {sendScheduledOemEmails} from './server/services/oem-breakdown-email.mjs';
import {registerOemEmailAdmin} from './server/routes/oem-email-admin.mjs';
import {requireUserSessionView,isSessionViewOnlyUser,canForceCloseUserSessions,canMessageUsers} from './shared/user-session-access.mjs';
import {bdAgeingReportHandler} from './shared/bd-ageing-report.mjs';
import {backupDiagnostic,deliveryDiagnostic,diagnosticState,formatBytes,runDiagnostics} from './server/services/system-diagnostics.mjs';
import {releaseMonitor} from './server/services/mis-release-monitor.mjs';
import {workflowAction,workflowSamples} from './shared/mis-workflow-targets.mjs';
import {requestMetrics,timingHeader} from './server/services/mis-workflow-performance.mjs';
import {createPerformanceMonitor,performanceDiagnostic,trackPoolClients,normalizeRoutePath} from './server/services/performance-monitor.mjs';
import {installWorkPriority} from './server/services/mis-priority.mjs';
import {createReadLane,readLaneMax} from './server/services/read-lane.mjs';
import {HOUSEKEEPING_CATEGORIES,housekeepingCategory,purgeRequestError} from './server/rules/data-housekeeping.mjs';
import {PURGEABLE_TABLES,deadRowShare,diskState,sharePercent,tableLabel} from './server/rules/storage-management.mjs';
import {MAX_TRANSLATION_CHARS,normalizeLanguage,translationCacheKey,translatorFromEnvironment} from './server/services/text-translation.mjs';
import {ANNOUNCEMENT_ACTIVE_DAYS,announcementImageBinary,announcementImageError,announcementReaderKey,announcementReaderKeys,announcementValidationError,normalizeAnnouncement} from './server/rules/announcement.mjs';
import {normalizeSavedReportName,savedReportUserKey,savedReportValidationError,serializeTableView} from './src/saved-reports.mjs';
import {sendDirectorReportEmail} from './server/rules/director-report-email.mjs';
import {auditLogExportDue,auditLogExportSlot,sendAuditLogExportEmail} from './server/rules/audit-log-export.mjs';
import {buildUserActivitySummary,totalUserWorkedMinutes} from './server/rules/user-activity-report.mjs';
import {applyHierarchyDeliveryRule,applyUserReportScheduleOverride,defaultHierarchyReportScheduleSettings,flowDesignationForUser,HIERARCHY_REPORT_DESIGNATIONS,normalizeHierarchyReportScheduleSettings,normalizeUserReportSchedule,reportsAssignedToDesignation,reportsDueForDesignation,reportsForHierarchyEvent,userReportScheduleValidationError} from './shared/hierarchy-report-flow.mjs';
import {hierarchyAccessAllowsReport} from './shared/hierarchy-report-catalogue.mjs';
import {hierarchyRecipientReportScope} from './server/rules/hierarchy-report-scope.mjs';
import {prepareTicketReportRows,ticketReportWindow,buildTicketReportTable,buildTicketWhatsAppReport} from './server/rules/ticket-consolidated-report.mjs';
import {scheduledReportWindowsDue} from './shared/report-delivery-window.mjs';
import {siteReportMessageContext,recipientReportMessage} from './server/rules/whatsapp-message-format.mjs';
import {META_WORKFLOW_TEMPLATES,metaWhatsAppConfiguration,metaWhatsAppStatus,registerMetaWhatsAppPhone,sendMetaWhatsAppDocument,sendMetaWhatsAppTemplate,sendMetaWhatsAppText,submitMetaWhatsAppTemplates,metaWhatsAppTemplateStatuses,setWhatsAppDeliveryPolicyReader} from './server/rules/meta-whatsapp.mjs';
import {normalizeWhatsAppReportSettings,whatsappPurposeEnabled,PURPOSE_OPTIONS} from './shared/whatsapp-report-settings.mjs';
import {telegramConfiguration,telegramPurposeEnabled,telegramStatus,sendTelegramText,sendTelegramDocument,telegramWebhookSecret,newTelegramLinkToken,parseTelegramUpdate,telegramBotUsername,ensureTelegramWebhook,normalizeTelegramRequirement,telegramRequiredFor,createTelegramJoinRequestLink,answerTelegramJoinRequest,telegramChatMemberStatus,telegramSiteGroupDetails} from './server/services/telegram.mjs';
import {TELEGRAM_SITES,telegramSiteName,telegramUserHasSite,normalizeTelegramSiteGroups} from './server/rules/telegram-site-groups.mjs';
import {telegramInvitationBatch,telegramInvitationSummary} from './server/rules/telegram-site-invitations.mjs';
import {telegramSiteCampaignId,telegramSiteExport,telegramCampaignRecipients,telegramCampaignMessage,telegramCampaignBatch} from './server/rules/telegram-site-campaign.mjs';
import {requestedReportTemplate,reportTemplateFallback} from './server/services/whatsapp-template-runtime.mjs';
import {hierarchyReportMessagePurpose} from './shared/whatsapp-template-catalog.mjs';
import {registerWhatsAppReportSettingsApi,reportTemplateState} from './server/routes/whatsapp-report-settings-api.mjs';
import {canonicalSiteName,assignedUserSiteName,userSessionLocationName} from './shared/site-location.mjs';
import {normalizeSessionMessage,sessionMessagePayloadValidationError} from './server/rules/session-message.mjs';
import {BACKUP_FORMAT,backupFileName,exportDatabase,readBackupRecords,restoreDatabase} from './server/services/database-backup.mjs';
import {BACKUP_SETTING_KEY,DEFAULT_BACKUP_SETTINGS,indiaBackupSlot,normalizeBackupSettings,scheduledBackupDue} from './server/rules/backup-settings.mjs';
import {dashboardFleetSnapshot} from './shared/dashboard-fleet-snapshot.mjs';
import {fleetChartCounts} from './shared/dashboard-equipment-metrics.mjs';
import {dailyCountChange,indiaCountDayWindow} from './src/fleet-count-trend.mjs';
import {REGION_DATA,displaySiteName,displaySiteSelection,managerReportScope,normalizeOperationalSiteFields,normalizeUserSiteFields,reportScopeIncludesSite,userSiteScope,userSiteSelection} from './shared/region-scope.mjs';
import {attachRequestOems,consolidatedReportDue,consolidatedReportWindow,prepareConsolidatedRows} from './server/rules/consolidated-whatsapp-report.mjs';
import {buildFleetConsolidatedReportPdf,buildTicketConsolidatedReportPdf} from './server/services/consolidated-report-pdf.mjs';
import {buildTableExportPdf,buildTableBundlePdf} from './server/services/table-export-pdf.mjs';
import {buildDirectorReportArchiveBuffer,buildDirectorReportTables,buildDirectorWhatsAppMessage,buildXlsxWorkbookBuffer,buildXlsxReportBundleBuffer,directorReportFilename,directorReportWindow,DIRECTOR_REPORT_TITLES} from './shared/director-report-bundle.mjs';
import {buildSiteFleetReportTables,buildSiteReportMessage,reportSites,siteReportFilename,timestampInReportWindow} from './server/rules/site-consolidated-report.mjs';
import {ADMIN_LOCK_TICKET_CUTOFF,ADMIN_LOCK_POLICY_PAUSED,isLockableAdmin,isTrueSuperAdmin} from './server/rules/admin-lock-policy.mjs';
import {activeRequestConflictMessage,isActiveMaintenanceRequest} from './shared/request-conflict.mjs';
import {AUDIT_HIDDEN_EVENT_TYPES,auditChangedFields,auditDateRange,auditIndiaDateKey,auditPayrollRefusal,auditRepeatGate,auditRouteDetails,auditSafeError,auditShouldRecord,auditSubmittedFields} from './server/rules/audit-trail.mjs';
import {auditDetailsRecord,auditDetailsText} from './shared/audit-details.mjs';
import {requestDeletionBlocker,requestDeletionSnapshot,normalizeDeletionReferences,REQUEST_BULK_DELETE_LIMIT} from './shared/request-deletion.mjs';
import {duplicateUsername,lockUsernamesForWrite} from './server/rules/user-username.mjs';
import {canReadDashboardEquipment,currentDashboardUserCandidate,dashboardEquipmentScope,dashboardEquipmentScopeIsUsable,dashboardSessionFromProfile,scopeDashboardEquipmentRecords} from './server/rules/dashboard-equipment-access.mjs';
import {infoPulseRequestScope,scopeInfoPulseRequests} from './server/rules/info-pulse-scope.mjs';
import {claimInfoPulsePrompt,infoPulsePromptKey} from './server/rules/info-pulse-prompt.mjs';
import {isExcludedWorkflowWhatsAppRecipient,isWorkflowWhatsAppRecipient,isWhatsAppAllAlertRecipient,isWhatsAppReportsOnlyRecipient,whatsAppRecipientRole,workflowReminderSlot,workflowRequestLink,workflowWhatsAppRecipientLogins} from './server/rules/whatsapp-workflow-policy.mjs';
import {DELAYED_REASON_DEFAULTS,DELAYED_REASON_DEFAULT_REPAIR_TYPES,approvedDelayedReason,delayedReasonRequired} from './shared/delayed-reason.mjs';
import {BREAKDOWN_SUB_CATEGORY_DEFAULTS} from './server/rules/breakdown-sub-category.mjs';
// Keep globally excluded request owners out of every server-backed view and report.
import {requestsVisibleGlobally,requestsVisibleToSession} from './shared/mis-request-visibility.mjs';
import {archiveSchemaSql,previewRequestArchive,archiveRequests,restoreRequestArchive} from './server/services/request-archive.mjs';
import {serverErrorHandler} from './server/middleware/server-error-response.mjs';
import {VEHICLE_TRANSFER_STATUS,applyAcceptedVehicleTransfer,transferMatchesEquipment,vehicleTransferAuditDetails,vehicleTransferStatus,vehicleTransferValidationError} from './shared/vehicle-transfer-workflow.mjs';
import {legacyEtcRepairPlan,legacyEtcRepairReason} from './server/rules/legacy-etc-repair.mjs';
import {isJayantSecondShift} from './shared/site-shift-hours.mjs';
import {DUDHICHUA_EAST_SHIFTS,SHIFT_MASTER_DEFAULTS,normalizeShiftRecord,shiftIdentity} from './shared/shift-master.mjs';
import {requestShiftLabel} from './shared/request-shift.mjs';
import {REQUEST_CORRECTION_STATUS,REQUEST_CORRECTION_TYPES,canManagePendingCorrection,canDeletePendingCorrection,normalizeRequestCorrectionChanges,requestCorrectionChangedFields,requestCorrectionFields,requestCorrectionReviewRemarkError,requestCorrectionSnapshot,requestCorrectionTimelineFields,requestCorrectionType,requestCorrectionTypesForManagerRoles,requestCorrectionValidationError} from './shared/request-correction-policy.mjs';
import {jsonEntityTag,requestEtagMatches} from './server/services/response-etag.mjs';
import {isRequestAlertSuppressedUser,isRequestLifecycleAlert} from './shared/whatsapp-recipient-policy.mjs';

const {Pool}=pg;
assertProductionSecurityConfig();
const app=express();
app.use(rowSecurityContext);
app.disable('x-powered-by');
app.use(securityHeaders);
app.use(enforceContentDeletionPolicy);
// Azure Front Door / App Service terminate TLS and proxy to Node. Without this
// every visitor shares the proxy's address, so per-IP limits (password reset
// OTP requests) fired for the whole site instead of one user.
app.set('trust proxy',true);
registerMisDomainRedirect(app);
app.use('/hr/session/authenticate', createLoginLimiter({key: req => req.ip}));
registerHrModule(app);
app.use(compression({
  threshold:1024,
  filter(req,res){
    // Front Door caches these fingerprinted files. Serving their origin bytes
    // without transfer compression avoids a zero-byte streaming failure seen
    // when a cached route and the origin both negotiate Accept-Encoding.
    if(req.path.startsWith('/assets/')||req.path.startsWith('/app-assets/'))return false;
    return compression.filter(req,res);
  }
}));
const releaseHealth=releaseMonitor();
// The batch page's trip handover read keeps the partner cards between reads, for this server's one database
// (shared/vlb-trip-handover.mjs, 15 Dec 2026). MIS_HANDOVER_PARTNER_CACHE=off reads every card each time, as before.
if(String(process.env.MIS_HANDOVER_PARTNER_CACHE||'').toLowerCase()!=='off')useHandoverPartnerCache();
const workflowTimings=workflowSamples({onSlow:sample=>console.warn(JSON.stringify({event:'mis_speed_limit',...sample}))});
const slowRequestThresholdMs=Math.max(250,Number(process.env.SLOW_REQUEST_THRESHOLD_MS||1000));
app.use((req,res,next)=>{
  const startedAt=process.hrtime.bigint();req.requestStartedNs=startedAt;
  if(req.path.startsWith('/api/')&&req.path!=='/api/health')res.once('finish',()=>releaseHealth.record(res.statusCode));
  if(/^\/api\/(?:scan-|vlb-|log-books|elb-|lmv-|dlb-)/.test(req.path))req.misMetrics=requestMetrics();
  // 'close' also fires for requests the browser abandoned, so none stay "running".
  if(req.misMetrics||req.path==='/api/dashboard'){
    const action=workflowAction(req.method,req.path,req.query);
    if(action)res.once('close',()=>workflowTimings.record(action,Number(process.hrtime.bigint()-startedAt)/1e6,!res.writableFinished||res.statusCode>=500,req.misMetrics));
  }
  if(req.path.startsWith('/api/')){const finish=performanceMonitor.beginRequest(req.method,req.path);res.on('close',()=>finish(res.statusCode));}
  const originalEnd=res.end;
  res.end=function(...args){
    const durationMs=Number(process.hrtime.bigint()-startedAt)/1e6;
    if(!res.headersSent)res.setHeader('Server-Timing',timingHeader(durationMs,req.misMetrics));
    if(req.path.startsWith('/api/')&&durationMs>=slowRequestThresholdMs){
      console.warn(JSON.stringify({event:'slow_http_request',metrics:req.misMetrics,method:req.method,path:req.path,status:res.statusCode,durationMs:Number(durationMs.toFixed(1)),databasePool:{total:pool?.totalCount??0,idle:pool?.idleCount??0,waiting:pool?.waitingCount??0}}));
    }
    return originalEnd.apply(this,args);
  };
  next();
});
// Read lane (12 Dec 2026): at most a few batch page reads at once, so saves always find a database connection
// (server/services/read-lane.mjs). After the timer above, so the Speed report counts the wait too.
const readLane=createReadLane({max:readLaneMax(process.env,databasePoolMax())});
app.use(readLane);
// The shared request feed is only reused between writes. Clearing on the way in
// stops a poll that overlaps a write from repopulating stale rows, and clearing
// again when the write has answered means the refresh that follows a click
// always reads the database.
const requestFeedCache=createFeedCache({ttlMs:30_000});
app.use((req,res,next)=>{
  // Presence and navigation telemetry never modify request-feed records. All
  // business writes retain both invalidations; database revisions still guard
  // against changes committed by another process.
  if(req.method==='POST'&&['/api/session-heartbeat','/api/user-activity'].includes(req.path))return next();
  if(req.method!=='GET'&&req.method!=='HEAD'){
    requestFeedCache.clear();
    res.on('finish',()=>requestFeedCache.clear());
  }
  next();
});
const port=Number(process.env.PORT||3000);
const root=path.dirname(fileURLToPath(import.meta.url));
const backupStorageRoot=path.resolve(process.env.BACKUP_STORAGE_ROOT||(
  process.platform==='win32'?path.join(root,'backups'):'/home/data/bdms-backups'
));
const backupImportRoot=path.join(os.tmpdir(),'bdms-backup-imports');
const pendingBackupImports=new Map();
const repairTypeDefaults=['Breakdown','Accidental','Preventive','Aggregate Repair','Super Structure','WGM'];
const staticRoot=existsSync(path.join(root,'dist','index.html'))?path.join(root,'dist'):root;
const versionFile=path.join(staticRoot,'app-version.txt');
const currentAppVersion=existsSync(versionFile)
  ? readFileSync(versionFile,'utf8').trim()
  : createHash('sha256').update(readFileSync(path.join(staticRoot,'index.html'))).digest('hex').slice(0,16);
const deploymentShaFile=path.join(root,'DEPLOYMENT_SHA');
const deploymentShaCandidate=String(process.env.DEPLOYMENT_SHA||(
  existsSync(deploymentShaFile)?readFileSync(deploymentShaFile,'utf8'):''
)).trim().toLowerCase();
const deploymentSha=/^[0-9a-f]{40}$/.test(deploymentShaCandidate)?deploymentShaCandidate:'';
// Platform banner label (the test platform sets MIS_ENVIRONMENT_LABEL=TEST). Empty on live, where the
// setting is unset. Reported read-only on /api/health and /api/app-version; it changes nothing else.
const environmentLabel=environmentLabelFromEnv(process.env);

function setPrivateResponseHeaders(res,etag){
  res.set('Cache-Control','private, no-store');
  res.set('ETag',etag);
  res.vary('Authorization');
}

function sendPrivateJson(req,res,namespace,payload,{etag:providedEtag}={}){
  const body=JSON.stringify(payload);
  const etag=providedEtag||jsonEntityTag(namespace,body);
  setPrivateResponseHeaders(res,etag);
  res.set('X-Payload-Bytes',String(Buffer.byteLength(body)));
  if(requestEtagMatches(req.get('If-None-Match'),etag))return res.status(304).end();
  return res.type('application/json').send(body);
}

function privateVersionEtag(namespace,revisions,scope){
  return jsonEntityTag(`${namespace}:version`,JSON.stringify({revisions,scope}));
}

function sendPrivateNotModified(req,res,etag){
  if(!requestEtagMatches(req.get('If-None-Match'),etag))return false;
  setPrivateResponseHeaders(res,etag);
  res.status(304).end();
  return true;
}

function sendDataUrlMedia(res,data,{name='attachment',fallbackType='application/octet-stream'}={}){
  const match=String(data||'').match(/^data:([^;,]+);base64,([A-Za-z0-9+/]+={0,2})$/);
  if(!match)return res.status(404).json({error:'This media is not available.'});
  const type=String(match[1]||fallbackType).trim().toLowerCase();
  const safeName=String(name||'attachment').replace(/[^a-z0-9._ ()-]+/gi,'_').slice(0,180)||'attachment';
  const body=Buffer.from(match[2],'base64');
  res.set('Cache-Control','private, no-store');
  res.set('Content-Disposition',`inline; filename="${safeName.replaceAll('"','')}"`);
  res.set('X-Content-Type-Options','nosniff');
  res.vary('Authorization');
  return res.type(type).send(body);
}
const connectionString=misDatabaseConfig().connectionString;
const databaseSsl=misDatabaseConfig().ssl;
const scheduledJobsEnabled=String(process.env.DISABLE_SCHEDULED_JOBS||'true').trim().toLowerCase()!=='true';
const scheduledBackupsEnabled=String(process.env.ENABLE_SCHEDULED_BACKUPS??scheduledJobsEnabled).trim().toLowerCase()==='true';
const driverSyncIntervalMs=2*60*1000;
const reportDateTime=(value)=>formatDisplayDateTime(value);
const reportFilename=(kind,scope,slot)=>`Caliber-Pulse-${kind}-${scope}-${slot}.pdf`.replace(/[^a-z0-9._-]+/gi,'-').replace(/-+/g,'-');
const publicBaseUrl=(req)=>String(process.env.PUBLIC_APP_URL||`${req?.protocol||'https'}://${req?.get?.('host')||'pulse.cmll.in'}`).replace(/\/+$/,'');
const WHATSAPP_SETTING_KEY='meta_whatsapp';
const WHATSAPP_REPORT_SETTING_KEY='whatsapp_report_settings';
const WHATSAPP_APPROVAL_SETTING_KEY='whatsapp_template_approvals';
const HIERARCHY_REPORT_SCHEDULE_SETTING_KEY='hierarchy_report_schedules';
const AUDIT_REASON_HEADER='x-audit-reason';
const AUDIT_DEVICE_ID_HEADER='x-bdms-device-id';

// Connections stay open 5 minutes unused (was 30 s) with TCP keep-alive: server/rules/mis-database-config.mjs.
const databasePool=new Pool({
  connectionString:connectionString||undefined,
  ssl:databaseSsl,
  ...databasePoolSettings()
});
// Before the row-security wrapper takes hold of connect, so every checkout is counted.
const workPriorityQueue=process.env.MIS_WORK_PRIORITY==='off'?null:installWorkPriority(databasePool,{request:currentRequest});
const poolClients=trackPoolClients(databasePool,{metrics:()=>currentRequest()?.misMetrics,requestLabel:()=>{const req=currentRequest();return req?`${req.method} ${normalizeRoutePath(req.originalUrl||req.path)}`:'';}});
const pool=rowSecurityPool(databasePool,{enabled:process.env.MIS_RLS_ENABLED==='true',resolveScope:req=>req.logBookScope||logBookScope(req.securitySession||req.session)});
// Owner rule (15 Nov 2026): a sign-in that refused its location cannot use Pulse-II.
const signInLocationGuard=createSignInLocationGuard(pool);
// Admin > Diagnostics shows these numbers: server freezes, slow pages and database waits.
// Dashboard Sr 1 Speed report (owner, 12 Dec 2026): every call of the five site actions, counted per India hour and
// kept for 40 days. Only the live slot counts: the staging slot's warm-up calls are not the sites' speed.
const speedHistory=createSpeedHistory({pool});
const performanceMonitor=createPerformanceMonitor({pool,poolClients,onRequest:isLiveSlot()?(route,ms,status)=>speedHistory.record(route,ms,status):null});
performanceMonitor.start();

async function currentDataRevisions(keys,client=pool){
  const normalized=[...new Set(keys.map(value=>String(value||'').trim()).filter(Boolean))].sort();
  if(!normalized.length)return {};
  const {rows}=await client.query('SELECT revision_key,revision FROM data_revisions WHERE revision_key=ANY($1::text[])',[normalized]);
  const revisions=Object.fromEntries(normalized.map(key=>[key,'0']));
  for(const row of rows)revisions[row.revision_key]=String(row.revision);
  return revisions;
}
// An idle pooled client that loses its connection (PostgreSQL restart, slot
// swap, network blip) emits 'error' on the pool. Without a listener Node
// treats that as an unhandled 'error' event and exits the whole process,
// which is what turned a momentary database hiccup into a site-wide outage.
pool.on('error',error=>console.error('PostgreSQL pool connection error (will reconnect on next query).',auditSafeError(error)));
process.on('unhandledRejection',(reason)=>console.error('Unhandled promise rejection (kept the server running).',auditSafeError(typeof reason==='string'?{message:reason}:reason)));
const sessionStore=createSessionStore(pool);
let databaseReady=false;
let databaseInitialized=false;
let scanBlobReady=null;
let cdirRosterRevision=null;
let databaseError='Database initialization is pending.';

async function revokeAuthorizationSessions(client,loginValues=[]){
  const logins=[...new Set(loginValues.map(value=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  if(!logins.length)return;
  await client.query('DELETE FROM auth_sessions WHERE lower(login_name)=ANY($1::text[])',[logins]);
  await client.query(`DELETE FROM password_change_sessions AS pending
    USING master_records AS users
    WHERE pending.master_record_id=users.id
      AND users.master_name='Users & employees'
      AND (lower(trim(COALESCE(users.record_data->>'login','')))=ANY($1::text[])
        OR lower(split_part(trim(COALESCE(users.record_data->>'employee','')),' ',1))=ANY($1::text[]))`,[logins]);
}

function maskedSecret(value){
  const text=String(value||'').trim();
  if(!text)return '';
  if(text.length<=10)return 'configured';
  return `${text.slice(0,6)}...${text.slice(-4)}`;
}

async function storedWhatsAppSettings(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[WHATSAPP_SETTING_KEY]);
  return rows[0]?.setting_value||{};
}

async function storedHierarchyReportScheduleSettings(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[HIERARCHY_REPORT_SCHEDULE_SETTING_KEY]);
  return rows.length?normalizeHierarchyReportScheduleSettings(rows[0].setting_value):defaultHierarchyReportScheduleSettings();
}

// Personal report schedules are stored one row per user, keyed by the same login the
// hierarchy sender uses, so a user's customisation never rewrites the shared role default.
const USER_REPORT_SCHEDULE_SETTING_PREFIX='hierarchy_report_schedule:user:';
function reportRecipientLogin(user={}){return String(user.login||user.employee||user.name||'').trim().toLowerCase()}
function userReportScheduleSettingKey(login){return `${USER_REPORT_SCHEDULE_SETTING_PREFIX}${String(login||'').trim().toLowerCase()}`}
async function storedUserReportSchedule(login){
  if(!String(login||'').trim())return null;
  const {rows}=await pool.query('SELECT setting_value,updated_at FROM app_settings WHERE setting_key=$1',[userReportScheduleSettingKey(login)]);
  return rows.length?{...rows[0].setting_value,updatedAt:new Date(rows[0].updated_at).toISOString()}:null;
}
async function storedUserReportScheduleOverrides(){
  const {rows}=await pool.query('SELECT setting_key,setting_value FROM app_settings WHERE setting_key LIKE $1',[`${USER_REPORT_SCHEDULE_SETTING_PREFIX}%`]);
  return new Map(rows.map((row)=>[row.setting_key.slice(USER_REPORT_SCHEDULE_SETTING_PREFIX.length),row.setting_value]));
}

async function storedWhatsAppReportSettings(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[WHATSAPP_REPORT_SETTING_KEY]);
  return normalizeWhatsAppReportSettings(rows[0]?.setting_value);
}
setWhatsAppDeliveryPolicyReader(storedWhatsAppReportSettings);
configureAutomationSwitches({pool});

async function storedWhatsAppTemplateApprovals(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[WHATSAPP_APPROVAL_SETTING_KEY]);
  return rows[0]?.setting_value||{};
}

async function metaWhatsAppRuntimeEnv(){
  try{
    const [settings,reportSettings,approvals]=await Promise.all([storedWhatsAppSettings(),storedWhatsAppReportSettings(),storedWhatsAppTemplateApprovals()]);
    return {
      ...process.env,
      WHATSAPP_PROVIDER:String(settings.provider||process.env.WHATSAPP_PROVIDER||'meta').trim(),
      FAST2SMS_WHATSAPP_API_KEY:String(settings.providerApiKey||process.env.FAST2SMS_WHATSAPP_API_KEY||'').trim(),
      META_WHATSAPP_PHONE_NUMBER_ID:String(settings.phoneNumberId||process.env.META_WHATSAPP_PHONE_NUMBER_ID||'').trim(),
      META_WHATSAPP_ACCESS_TOKEN:String(settings.accessToken||process.env.META_WHATSAPP_ACCESS_TOKEN||'').trim(),
      META_WHATSAPP_BUSINESS_ACCOUNT_ID:String(settings.businessAccountId||process.env.META_WHATSAPP_BUSINESS_ACCOUNT_ID||'').trim(),
      META_GRAPH_VERSION:String(settings.graphVersion||process.env.META_GRAPH_VERSION||'v25.0').trim(),
      META_WHATSAPP_DELIVERY_PAUSED:String(!reportSettings.enabled),
      WHATSAPP_REPORT_SETTINGS:reportSettings,WHATSAPP_TEMPLATE_APPROVALS:approvals,
    };
  }catch(error){
    console.warn('Could not load stored WhatsApp settings; delivery is paused until settings can be read:',error.message);
    // A database read failure must not bypass the saved global pause.
    return {...process.env,META_WHATSAPP_DELIVERY_PAUSED:'true'};
  }
}

async function syncStandardWhatsAppTemplates({submit=false}={}){
  const env=await metaWhatsAppRuntimeEnv();
  if(!env.META_WHATSAPP_BUSINESS_ACCOUNT_ID)return;
  const statuses=submit?await submitMetaWhatsAppTemplates({env}):await metaWhatsAppTemplateStatuses({env});
  const checkedAt=new Date().toISOString();
  const approvals=Object.fromEntries(statuses.map(({name,status})=>[name,{status,checkedAt}]));
  await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
    ON CONFLICT (setting_key) DO UPDATE SET setting_value=app_settings.setting_value || EXCLUDED.setting_value,updated_at=NOW()`,
    [WHATSAPP_APPROVAL_SETTING_KEY,JSON.stringify(approvals)]);
  return statuses;
}

const auditClean=(value,limit=500)=>String(value??'').replace(/\s+/g,' ').trim().slice(0,limit);
const auditSessionId=(req)=>{
  if(req.auditSessionId)return auditClean(req.auditSessionId,80);
  if(req.auditSessionToken)return createHash('sha256').update(String(req.auditSessionToken)).digest('hex').slice(0,16);
  const token=String(req.headers?.authorization||'').replace(/^Bearer\s+/i,'').trim();
  return token?createHash('sha256').update(token).digest('hex').slice(0,16):'';
};
const auditRole=(session={})=>auditClean(session.permissions?.adminLevel||session.assignedRole||session.userType||session.role||'Unauthenticated',100);
const auditTargetReference=(req)=>auditClean(req.params?.reference||req.params?.id||req.body?.reference||req.body?.username||'',160);
const auditIpAddress=(req)=>auditClean(String(req.headers?.['x-forwarded-for']||'').split(',')[0]||req.ip||req.socket?.remoteAddress,100);
const AUDIT_HIDDEN_SECURITY_ACTIONS=new Set(['login','logout','administrator login','user login']);
const payrollRefusalFresh=auditRepeatGate();
function auditEventHidden(eventType='',action=''){
  const cleanEvent=auditClean(eventType,80);
  if(AUDIT_HIDDEN_EVENT_TYPES.has(cleanEvent))return true;
  return cleanEvent==='Security'&&AUDIT_HIDDEN_SECURITY_ACTIONS.has(auditClean(action,160).toLowerCase());
}
const AUDIT_VISIBLE_SCOPE_SQL=`event_type NOT IN ('Activity','Workflow','Workflow timeline') AND NOT (event_type='Security' AND lower(action) IN ('login','logout','administrator login','user login'))`;
const AUDIT_EVENT_PROJECTION=`id,event_type AS "eventType",outcome,actor_login AS "actorLogin",actor_name AS "actorName",
  actor_role AS "actorRole",module,action,target_type AS "targetType",target_reference AS "targetReference",reason,
  changed_fields AS "changedFields",details,ip_address AS "ipAddress",device_id AS "deviceId",user_agent AS "userAgent",session_id AS "sessionId",
  request_method AS "requestMethod",request_path AS "requestPath",status_code AS "statusCode",duration_ms AS "durationMs",
  error_code AS "errorCode",request_id AS "requestId",occurred_at AS "occurredAt"`;

async function appendAuditEvent(req,event={}){
  try{
    const route=auditRouteDetails(req.method,req.path);
    const eventType=auditClean(event.eventType||route.eventType,80);
    const action=auditClean(event.action||route.action,160);
    if(auditEventHidden(eventType,action))return;
    const session=req.session||{};
    // A salary screen's request keeps only its site, month, sheet no., employee no., remark and reason (auditSubmittedFields).
    const changes=event.changedFields||auditSubmittedFields(req.body,{path:req.path});
    const auditModule=auditClean(event.module||route.module,120);
    // Only the details the keep-list of this screen names, never a pay figure, bank detail, OTP or number (shared/audit-details.mjs).
    const details=auditDetailsRecord(event.details,{module:auditModule,action});
    await pool.query(`INSERT INTO audit_events
      (event_type,outcome,actor_login,actor_name,actor_role,module,action,target_type,target_reference,reason,changed_fields,ip_address,device_id,user_agent,session_id,
      request_method,request_path,status_code,duration_ms,error_code,request_id,details)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22::json)`,[
      eventType,auditClean(event.outcome||'Success',30),
      auditClean(event.actorLogin||session.login||req.body?.username,120),auditClean(event.actorName||session.name,160),auditClean(event.actorRole||auditRole(session),100),
      auditModule,action,auditClean(event.targetType||'',100),auditClean(event.targetReference||auditTargetReference(req),160),
      auditClean(event.reason||req.get?.(AUDIT_REASON_HEADER)||'',500),JSON.stringify(changes),auditIpAddress(req),auditClean(req.get?.(AUDIT_DEVICE_ID_HEADER),80),auditClean(req.get?.('user-agent'),500),auditSessionId(req),
      auditClean(req.method,12),auditClean(req.path,300),Number(event.statusCode||req.auditStatusCode||0)||null,Math.max(0,Number(event.durationMs||req.auditDurationMs||0))||0,
      auditClean(event.errorCode||req.auditErrorCode,80),auditClean(req.auditRequestId||req.get?.('x-request-id'),80),
      JSON.stringify(details),
    ]);
  }catch(error){console.error('Audit event could not be recorded:',error.message)}
}

async function appendScheduledBackupAudit(event={}){
  const request={
    method:'SYSTEM',path:'/system/backups/scheduled',headers:{},body:{},params:{},
    session:{login:'system',name:'Automatic schedule',assignedRole:'System'},socket:{},get:()=>'',
  };
  await appendAuditEvent(request,{
    eventType:'Administration',module:'Backup',action:'Create scheduled backup',
    targetType:'Database backup',actorLogin:'system',actorName:'Automatic schedule',actorRole:'System',
    changedFields:[],...event,
  });
}

async function publicWhatsAppSettings(){
  const settings=await storedWhatsAppSettings();
  const env=await metaWhatsAppRuntimeEnv();
  return {
    provider:String(env.WHATSAPP_PROVIDER||'meta'),
    phoneNumberId:String(env.META_WHATSAPP_PHONE_NUMBER_ID||''),
    businessAccountId:String(env.META_WHATSAPP_BUSINESS_ACCOUNT_ID||''),
    graphVersion:String(env.META_GRAPH_VERSION||'v25.0'),
    accessTokenConfigured:Boolean(env.META_WHATSAPP_ACCESS_TOKEN),
    accessTokenPreview:maskedSecret(env.META_WHATSAPP_ACCESS_TOKEN),
    providerApiKeyConfigured:Boolean(env.FAST2SMS_WHATSAPP_API_KEY),
    providerApiKeyPreview:maskedSecret(env.FAST2SMS_WHATSAPP_API_KEY),
    source:{
      phoneNumberId:settings.phoneNumberId?'database':(process.env.META_WHATSAPP_PHONE_NUMBER_ID?'environment':'missing'),
      accessToken:settings.accessToken?'database':(process.env.META_WHATSAPP_ACCESS_TOKEN?'environment':'missing'),
      businessAccountId:settings.businessAccountId?'database':(process.env.META_WHATSAPP_BUSINESS_ACCOUNT_ID?'environment':'missing'),
    },
  };
}

async function migrate(){
  await applySchemaMigration(pool,`
    CREATE TABLE IF NOT EXISTS maintenance_requests (
      id BIGSERIAL PRIMARY KEY,
      reference TEXT NOT NULL UNIQUE,
      equipment_name TEXT NOT NULL DEFAULT '',
      equipment_group TEXT NOT NULL DEFAULT '',
      requester_login TEXT NOT NULL DEFAULT '',
      requester_role TEXT NOT NULL DEFAULT '',
      door_number TEXT NOT NULL,
      registration_number TEXT NOT NULL DEFAULT '',
      chassis_number TEXT NOT NULL DEFAULT '',
      driver_name TEXT NOT NULL DEFAULT '',
      driver_name_source TEXT NOT NULL DEFAULT '',
      driver_synced_at TIMESTAMPTZ,
      ideal_requested_at TIMESTAMPTZ,
      ideal_requested_by TEXT NOT NULL DEFAULT '',
      ideal_approved_at TIMESTAMPTZ,
      ideal_approved_by TEXT NOT NULL DEFAULT '',
      idle_reason TEXT NOT NULL DEFAULT '',
      complaint_audio TEXT NOT NULL DEFAULT '',
      superior_name TEXT NOT NULL DEFAULT '',
      site TEXT NOT NULL DEFAULT 'Not assigned',
      category TEXT NOT NULL DEFAULT 'Maintenance request',
      complaint TEXT NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      accepted_at TIMESTAMPTZ,
      accepted_by TEXT NOT NULL DEFAULT '',
      acceptance_required BOOLEAN NOT NULL DEFAULT FALSE,
      arrival_flagged_at TIMESTAMPTZ,
      arrival_flagged_by TEXT NOT NULL DEFAULT '',
      arrival_flag_remark TEXT NOT NULL DEFAULT '',
      mis_flagged_at TIMESTAMPTZ,
      mis_flagged_by TEXT NOT NULL DEFAULT '',
      mis_flag_remark TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open',
      owner_name TEXT NOT NULL DEFAULT 'Normal User',
      closed_at TIMESTAMPTZ,
      closed_by TEXT NOT NULL DEFAULT '',
      maintenance_work TEXT NOT NULL DEFAULT '',
      maintenance_audio TEXT NOT NULL DEFAULT '',
      delayed_reason TEXT NOT NULL DEFAULT '',
      expected_completion_at TIMESTAMPTZ,
      expected_completion_changed_at TIMESTAMPTZ,
      verification_status TEXT NOT NULL DEFAULT 'Pending',
      verified_at TIMESTAMPTZ,
      verified_by TEXT NOT NULL DEFAULT '',
      first_trip_done BOOLEAN NOT NULL DEFAULT FALSE,
      first_trip_at TIMESTAMPTZ,
      first_trip_by TEXT NOT NULL DEFAULT '',
      first_trip_card_image TEXT NOT NULL DEFAULT '',
      meter_type TEXT NOT NULL DEFAULT '',
      opening_meter_reading TEXT NOT NULL DEFAULT '',
      opening_meter_file TEXT NOT NULL DEFAULT '',
      opening_meter_file_name TEXT NOT NULL DEFAULT '',
      closing_meter_reading TEXT NOT NULL DEFAULT '',
      closing_meter_file TEXT NOT NULL DEFAULT '',
      closing_meter_file_name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS maintenance_requests_created_at_idx
      ON maintenance_requests (created_at DESC);
    ${archiveSchemaSql}
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS equipment_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS equipment_group TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS requester_login TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS requester_role TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS chassis_number TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS driver_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS driver_name_source TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS driver_synced_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS complaint_language TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS maintenance_work_language TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS sub_category TEXT NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS text_translations (
      cache_key TEXT PRIMARY KEY,
      source_language TEXT NOT NULL,
      target_language TEXT NOT NULL,
      source_text TEXT NOT NULL,
      translated_text TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS ideal_requested_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS ideal_requested_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS ideal_approved_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS ideal_approved_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS idle_reason TEXT NOT NULL DEFAULT '';
    UPDATE maintenance_requests SET status='Idle' WHERE archived_at IS NULL AND status='Ideal';
    UPDATE maintenance_requests SET driver_name_source='Legacy'
      WHERE archived_at IS NULL AND driver_name_source='' AND driver_name<>'';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS complaint_audio TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS complaint_media JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS superior_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS closed_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS closed_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS maintenance_work TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS maintenance_audio TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS delayed_reason TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS request_shift TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS oem_responsibility TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS oem_responsibility_history JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS breakdown_reason_history JSONB NOT NULL DEFAULT '[]'::jsonb;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS expected_completion_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS expected_completion_changed_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS accepted_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS acceptance_required BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS arrival_flagged_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS arrival_flagged_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS arrival_flag_remark TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS mis_flagged_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS mis_flagged_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS mis_flag_remark TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'Pending';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS first_trip_done BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS first_trip_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS first_trip_by TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests
      ADD COLUMN IF NOT EXISTS first_trip_card_image TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS first_trip_remark TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS issues JSONB NOT NULL DEFAULT '[]';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS workflow_history JSONB NOT NULL DEFAULT '[]';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS running_bd_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS linked_request_references JSONB NOT NULL DEFAULT '[]';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS meter_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS opening_meter_reading TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS opening_meter_readings JSONB NOT NULL DEFAULT '{}';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS closing_meter_readings JSONB NOT NULL DEFAULT '{}';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS opening_meter_file TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS opening_meter_file_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS closing_meter_reading TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS closing_meter_file TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS closing_meter_file_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS in_progress_at TIMESTAMPTZ;
    ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS in_progress_by TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS maintenance_requests_requester_login_idx
      ON maintenance_requests (requester_login, created_at DESC);
    CREATE INDEX IF NOT EXISTS maintenance_requests_site_created_at_idx
      ON maintenance_requests (site, created_at DESC);
    CREATE INDEX IF NOT EXISTS maintenance_requests_timeline_idx
      ON maintenance_requests (started_at, closed_at);
    CREATE INDEX IF NOT EXISTS maintenance_requests_active_site_idx
      ON maintenance_requests (site, started_at, closed_at)
      WHERE lower(trim(status)) <> 'closed';
    CREATE TABLE IF NOT EXISTS maintenance_daily_remarks (
      id BIGSERIAL PRIMARY KEY,
      request_reference TEXT NOT NULL REFERENCES maintenance_requests(reference) ON DELETE CASCADE,
      remark TEXT NOT NULL,
      delay_reason TEXT NOT NULL,
      author_login TEXT NOT NULL,
      author_name TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS maintenance_daily_remarks_request_idx ON maintenance_daily_remarks (request_reference, created_at DESC);
    ALTER TABLE maintenance_daily_remarks ADD COLUMN IF NOT EXISTS delayed_reason TEXT NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS production_first_trip_acceptances (
      request_reference TEXT PRIMARY KEY REFERENCES maintenance_requests(reference) ON DELETE CASCADE,
      site TEXT NOT NULL DEFAULT '',
      equipment_group TEXT NOT NULL DEFAULT '',
      door_number TEXT NOT NULL DEFAULT '',
      chassis_number TEXT NOT NULL DEFAULT '',
      maintenance_closed_at TIMESTAMPTZ,
      production_first_trip_at TIMESTAMPTZ NOT NULL,
      production_first_trip_by TEXT NOT NULL DEFAULT '',
      production_first_trip_login TEXT NOT NULL DEFAULT '',
      production_first_trip_remark TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS production_first_trip_acceptances_site_idx
      ON production_first_trip_acceptances (site, production_first_trip_at DESC);
    CREATE TABLE IF NOT EXISTS request_corrections (
      id BIGSERIAL PRIMARY KEY,
      request_reference TEXT NOT NULL REFERENCES maintenance_requests(reference) ON DELETE RESTRICT,
      site TEXT NOT NULL,
      correction_type TEXT NOT NULL,
      original_values JSONB NOT NULL DEFAULT '{}'::jsonb,
      proposed_changes JSONB NOT NULL DEFAULT '{}'::jsonb,
      reason TEXT NOT NULL,
      evidence_data TEXT NOT NULL,
      evidence_name TEXT NOT NULL,
      evidence_type TEXT NOT NULL DEFAULT 'image/jpeg',
      status TEXT NOT NULL DEFAULT 'Pending PM approval',
      requested_by_login TEXT NOT NULL,
      requested_by_name TEXT NOT NULL,
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      reviewed_by_login TEXT NOT NULL DEFAULT '',
      reviewed_by_name TEXT NOT NULL DEFAULT '',
      reviewed_at TIMESTAMPTZ,
      review_remark TEXT NOT NULL DEFAULT '',
      applied_by_login TEXT NOT NULL DEFAULT '',
      applied_by_name TEXT NOT NULL DEFAULT '',
      applied_at TIMESTAMPTZ
    );
    ALTER TABLE request_corrections ADD COLUMN IF NOT EXISTS apply_error TEXT NOT NULL DEFAULT '';
    ALTER TABLE request_corrections ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ;
    ALTER TABLE request_corrections ADD COLUMN IF NOT EXISTS returned_by TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS request_corrections_request_idx ON request_corrections (request_reference,requested_at DESC);
    CREATE INDEX IF NOT EXISTS request_corrections_status_idx ON request_corrections (status,site,requested_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS request_corrections_open_idx ON request_corrections (request_reference,correction_type)
      WHERE status IN ('Pending PM approval','Approved');
    CREATE UNIQUE INDEX IF NOT EXISTS request_corrections_unresolved_idx ON request_corrections (request_reference,correction_type)
      WHERE status IN ('Pending PM approval','Approved','Returned for correction');
    CREATE TABLE IF NOT EXISTS master_records (
      id BIGSERIAL PRIMARY KEY,
      master_name TEXT NOT NULL,
      record_data JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS master_records_master_name_idx
      ON master_records (master_name, created_at DESC);
    ${EMPLOYEE_TRANSFER_SCHEMA}
    ${CDIR_DELETION_SCHEMA}
    CREATE INDEX IF NOT EXISTS master_records_user_login_idx
      ON master_records ((lower(trim(record_data->>'login'))))
      WHERE master_name='Users & employees';
    CREATE INDEX IF NOT EXISTS master_records_user_employee_idx
      ON master_records ((lower(trim(record_data->>'employee'))))
      WHERE master_name='Users & employees';
    CREATE INDEX IF NOT EXISTS master_records_user_first_name_idx
      ON master_records ((lower(split_part(trim(record_data->>'employee'),' ',1))))
      WHERE master_name='Users & employees';
    CREATE TABLE IF NOT EXISTS data_revisions (
      revision_key TEXT PRIMARY KEY,
      revision BIGINT NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    INSERT INTO data_revisions (revision_key) VALUES ('request-feed'),('master-data')
      ON CONFLICT (revision_key) DO NOTHING;
    CREATE OR REPLACE FUNCTION bump_data_revision() RETURNS TRIGGER AS $$
    BEGIN
      INSERT INTO data_revisions (revision_key,revision,updated_at)
        VALUES (TG_ARGV[0],2,NOW())
        ON CONFLICT (revision_key) DO UPDATE
          SET revision=data_revisions.revision+1,updated_at=NOW();
      RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;
    DROP TRIGGER IF EXISTS maintenance_requests_revision_trigger ON maintenance_requests;
    CREATE TRIGGER maintenance_requests_revision_trigger
      AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON maintenance_requests
      FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('request-feed');
    DROP TRIGGER IF EXISTS maintenance_daily_remarks_revision_trigger ON maintenance_daily_remarks;
    CREATE TRIGGER maintenance_daily_remarks_revision_trigger
      AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON maintenance_daily_remarks
      FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('request-feed');
    CREATE OR REPLACE FUNCTION bump_data_revision_if_changed() RETURNS TRIGGER AS $$
    BEGIN
    IF EXISTS (SELECT 1 FROM changed_rows) THEN
    INSERT INTO data_revisions (revision_key,revision,updated_at)
    VALUES (TG_ARGV[0],2,NOW())
    ON CONFLICT (revision_key) DO UPDATE
    SET revision=data_revisions.revision+1,updated_at=NOW();
    END IF;
    RETURN NULL;
    END;
    $$ LANGUAGE plpgsql;
    DROP TRIGGER IF EXISTS master_records_revision_trigger ON master_records;
    CREATE OR REPLACE TRIGGER master_records_revision_insert
    AFTER INSERT ON master_records REFERENCING NEW TABLE AS changed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision_if_changed('master-data');
    CREATE OR REPLACE TRIGGER master_records_revision_update
    AFTER UPDATE ON master_records REFERENCING NEW TABLE AS changed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision_if_changed('master-data');
    CREATE OR REPLACE TRIGGER master_records_revision_delete
    AFTER DELETE ON master_records REFERENCING OLD TABLE AS changed_rows
    FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision_if_changed('master-data');
    CREATE OR REPLACE TRIGGER master_records_revision_truncate
    AFTER TRUNCATE ON master_records
    FOR EACH STATEMENT EXECUTE FUNCTION bump_data_revision('master-data');
    UPDATE maintenance_requests AS request
      SET requester_role=CASE
        WHEN lower(COALESCE(NULLIF(employee.record_data->>'userGroup',''),NULLIF(employee.record_data->>'mobileRole',''),NULLIF(employee.record_data->>'assignedRole',''),NULLIF(employee.record_data->>'department',''),'')) LIKE '%production%' THEN 'Production User'
        WHEN lower(COALESCE(NULLIF(employee.record_data->>'userGroup',''),NULLIF(employee.record_data->>'mobileRole',''),NULLIF(employee.record_data->>'assignedRole',''),NULLIF(employee.record_data->>'department',''),'')) LIKE '%maintenance%' THEN 'Maintenance User'
        WHEN lower(COALESCE(NULLIF(employee.record_data->>'userGroup',''),NULLIF(employee.record_data->>'mobileRole',''),NULLIF(employee.record_data->>'assignedRole',''),NULLIF(employee.record_data->>'department',''),'')) LIKE '%mis%' THEN 'MIS User'
        ELSE ''
      END
      FROM master_records AS employee
      WHERE employee.master_name='Users & employees'
        AND request.archived_at IS NULL AND request.requester_role=''
        AND request.requester_login<>''
        AND lower(trim(request.requester_login))=lower(trim(COALESCE(employee.record_data->>'login','')));
    UPDATE maintenance_requests AS request
      SET equipment_group=COALESCE(NULLIF(equipment.record_data->>'group',''),NULLIF(equipment.record_data->>'equipmentGroup',''),'')
      FROM master_records AS equipment
      WHERE equipment.master_name='Equipment master'
        AND request.archived_at IS NULL AND request.equipment_group=''
        AND COALESCE(NULLIF(equipment.record_data->>'group',''),NULLIF(equipment.record_data->>'equipmentGroup',''),'')<>''
        AND lower(trim(request.door_number))=ANY(ARRAY[
          lower(trim(COALESCE(equipment.record_data->>'door',''))),
          lower(trim(COALESCE(equipment.record_data->>'registration',''))),
          lower(trim(COALESCE(equipment.record_data->>'reg',''))),
          lower(trim(COALESCE(equipment.record_data->>'equipmentName',''))),
          lower(trim(COALESCE(equipment.record_data->>'itemName',''))),
          lower(trim(COALESCE(equipment.record_data->>'manufacturerSerialNo','')))
        ]);
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token UUID PRIMARY KEY,
      role TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      login_name TEXT NOT NULL DEFAULT '',
      user_type TEXT NOT NULL DEFAULT '',
      assigned_role TEXT NOT NULL DEFAULT '',
      permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS login_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS user_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS assigned_role TEXT NOT NULL DEFAULT '';
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS session_public_id TEXT NOT NULL DEFAULT gen_random_uuid()::text;
    ALTER TABLE auth_sessions ALTER COLUMN session_public_id SET DEFAULT gen_random_uuid()::text;
    UPDATE auth_sessions SET session_public_id=gen_random_uuid()::text WHERE session_public_id='';
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS ip_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS device_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE auth_sessions ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS auth_sessions_created_at_idx ON auth_sessions (created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS auth_sessions_public_id_idx ON auth_sessions (session_public_id);
    CREATE INDEX IF NOT EXISTS auth_sessions_last_seen_idx ON auth_sessions (last_seen_at DESC);
    CREATE TABLE IF NOT EXISTS user_session_activity (
      session_id TEXT PRIMARY KEY,
      actor_login TEXT NOT NULL DEFAULT '',
      actor_name TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT '',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      active_seconds BIGINT NOT NULL DEFAULT 0,
      ip_address TEXT NOT NULL DEFAULT '',
      device_id TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS user_session_activity_login_idx ON user_session_activity (actor_login,last_seen_at DESC);
    CREATE INDEX IF NOT EXISTS user_session_activity_seen_idx ON user_session_activity (last_seen_at DESC);
    CREATE TABLE IF NOT EXISTS info_pulse_prompts (
      login TEXT PRIMARY KEY,
      shown_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS session_messages (
      id BIGSERIAL PRIMARY KEY,
      target_session_public_id TEXT NOT NULL,
      target_login TEXT NOT NULL DEFAULT '',
      target_name TEXT NOT NULL DEFAULT '',
      sender_login TEXT NOT NULL DEFAULT '',
      sender_name TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      dismissed_at TIMESTAMPTZ
    );
    ALTER TABLE session_messages ADD COLUMN IF NOT EXISTS audio_data TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS session_messages_target_idx ON session_messages (target_session_public_id, dismissed_at, created_at);
    CREATE INDEX IF NOT EXISTS session_messages_created_idx ON session_messages (created_at DESC);
    CREATE TABLE IF NOT EXISTS announcements (
      id BIGSERIAL PRIMARY KEY,
      message TEXT NOT NULL,
      sender_login TEXT NOT NULL DEFAULT '',
      sender_name TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      withdrawn_at TIMESTAMPTZ,
      withdrawn_by TEXT NOT NULL DEFAULT ''
    );
    ALTER TABLE announcements ALTER COLUMN message TYPE TEXT;
    ALTER TABLE announcements ADD COLUMN IF NOT EXISTS image_data TEXT NOT NULL DEFAULT '';
    CREATE TABLE IF NOT EXISTS announcement_acknowledgements (
      announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
      reader_key TEXT NOT NULL,
      reader_name TEXT NOT NULL DEFAULT '',
      acknowledged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (announcement_id, reader_key)
    );
    CREATE INDEX IF NOT EXISTS announcements_active_idx ON announcements (withdrawn_at, created_at DESC);
    CREATE TABLE IF NOT EXISTS saved_table_reports (
      id BIGSERIAL PRIMARY KEY,
      user_key TEXT NOT NULL,
      report_key TEXT NOT NULL,
      name TEXT NOT NULL,
      state JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (user_key, report_key, name)
    );
    CREATE TABLE IF NOT EXISTS remote_assistance_sessions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      target_session_public_id TEXT NOT NULL,
      target_login TEXT NOT NULL DEFAULT '',
      target_name TEXT NOT NULL DEFAULT '',
      requester_login TEXT NOT NULL DEFAULT '',
      requester_name TEXT NOT NULL DEFAULT '',
      access_level TEXT NOT NULL DEFAULT 'control',
      reason TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 15,
      status TEXT NOT NULL DEFAULT 'Pending',
      requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      responded_at TIMESTAMPTZ,
      started_at TIMESTAMPTZ,
      ended_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE INDEX IF NOT EXISTS remote_assistance_target_idx ON remote_assistance_sessions (target_session_public_id, requested_at DESC);
    CREATE INDEX IF NOT EXISTS remote_assistance_requester_idx ON remote_assistance_sessions (requester_login, requested_at DESC);
    CREATE TABLE IF NOT EXISTS remote_assistance_event_batches (
      id BIGSERIAL PRIMARY KEY,
      assistance_id UUID NOT NULL REFERENCES remote_assistance_sessions(id) ON DELETE CASCADE,
      payload JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS remote_assistance_events_idx ON remote_assistance_event_batches (assistance_id, id);
    CREATE TABLE IF NOT EXISTS remote_assistance_commands (
      id BIGSERIAL PRIMARY KEY,
      assistance_id UUID NOT NULL REFERENCES remote_assistance_sessions(id) ON DELETE CASCADE,
      command_type TEXT NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS remote_assistance_commands_idx ON remote_assistance_commands (assistance_id, id);
    CREATE TABLE IF NOT EXISTS audit_events (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL DEFAULT 'Activity',
      outcome TEXT NOT NULL DEFAULT 'Success',
      actor_login TEXT NOT NULL DEFAULT '',
      actor_name TEXT NOT NULL DEFAULT '',
      actor_role TEXT NOT NULL DEFAULT '',
      module TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL DEFAULT '',
      target_type TEXT NOT NULL DEFAULT '',
      target_reference TEXT NOT NULL DEFAULT '',
      reason TEXT NOT NULL DEFAULT '',
      changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
      ip_address TEXT NOT NULL DEFAULT '',
      device_id TEXT NOT NULL DEFAULT '',
      user_agent TEXT NOT NULL DEFAULT '',
      session_id TEXT NOT NULL DEFAULT '',
      request_method TEXT NOT NULL DEFAULT '',
      request_path TEXT NOT NULL DEFAULT '',
      status_code INTEGER,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      error_code TEXT NOT NULL DEFAULT '',
      request_id TEXT NOT NULL DEFAULT '',
      occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS audit_events_occurred_at_idx ON audit_events (occurred_at DESC);
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS device_id TEXT NOT NULL DEFAULT '';
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS request_method TEXT NOT NULL DEFAULT '';
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS request_path TEXT NOT NULL DEFAULT '';
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS status_code INTEGER;
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS duration_ms INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS error_code TEXT NOT NULL DEFAULT '';
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS request_id TEXT NOT NULL DEFAULT '';
    -- The safe details of an action (shared/audit-details.mjs). JSON, not JSONB: JSONB sorts the names, and the Audit Trail shows them in the order the screen gave them.
    ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS details JSON NOT NULL DEFAULT '{}'::json;
    CREATE INDEX IF NOT EXISTS audit_events_actor_idx ON audit_events (actor_login, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS audit_events_module_idx ON audit_events (module, occurred_at DESC);
    CREATE INDEX IF NOT EXISTS audit_events_outcome_idx ON audit_events (outcome, occurred_at DESC);
    CREATE TABLE IF NOT EXISTS audit_log_export_runs (
      slot_key TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'Sending',
      attempts INTEGER NOT NULL DEFAULT 1,
      audit_report_short_code TEXT NOT NULL DEFAULT '',
      user_activity_report_short_code TEXT NOT NULL DEFAULT '',
      exported_event_count INTEGER NOT NULL DEFAULT 0,
      purged_event_count INTEGER NOT NULL DEFAULT 0,
      mail_confirmed_at TIMESTAMPTZ,
      purged_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE audit_log_export_runs ADD COLUMN IF NOT EXISTS audit_report_short_code TEXT NOT NULL DEFAULT '';
    ALTER TABLE audit_log_export_runs ADD COLUMN IF NOT EXISTS user_activity_report_short_code TEXT NOT NULL DEFAULT '';
    ALTER TABLE audit_log_export_runs ADD COLUMN IF NOT EXISTS exported_event_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE audit_log_export_runs ADD COLUMN IF NOT EXISTS purged_event_count INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE audit_log_export_runs ADD COLUMN IF NOT EXISTS mail_confirmed_at TIMESTAMPTZ;
    ALTER TABLE audit_log_export_runs ADD COLUMN IF NOT EXISTS purged_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS audit_log_export_deliveries (
      slot_key TEXT NOT NULL REFERENCES audit_log_export_runs(slot_key) ON DELETE CASCADE,
      recipient_key TEXT NOT NULL,
      channel TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sending',
      attempts INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (slot_key,recipient_key,channel)
    );
    CREATE TABLE IF NOT EXISTS password_change_sessions (
      token UUID PRIMARY KEY,
      master_record_id BIGINT NOT NULL REFERENCES master_records(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      employee_name TEXT NOT NULL,
      login_name TEXT NOT NULL DEFAULT '',
      user_type TEXT NOT NULL DEFAULT '',
      assigned_role TEXT NOT NULL DEFAULT '',
      permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE password_change_sessions ADD COLUMN IF NOT EXISTS login_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_change_sessions ADD COLUMN IF NOT EXISTS user_type TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_change_sessions ADD COLUMN IF NOT EXISTS assigned_role TEXT NOT NULL DEFAULT '';
    ALTER TABLE password_change_sessions ADD COLUMN IF NOT EXISTS permissions JSONB NOT NULL DEFAULT '{}'::jsonb;
    CREATE TABLE IF NOT EXISTS password_reset_sessions (
      token UUID PRIMARY KEY,
      master_record_id BIGINT NOT NULL REFERENCES master_records(id) ON DELETE CASCADE,
      otp_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      requested_ip TEXT NOT NULL DEFAULT '',
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS password_reset_sessions_user_idx
      ON password_reset_sessions (master_record_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS password_reset_sessions_ip_idx
      ON password_reset_sessions (requested_ip, created_at DESC);
    CREATE TABLE IF NOT EXISTS app_metadata (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS app_settings (
      setting_key TEXT PRIMARY KEY,
      setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS backup_runs (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      file_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Running',
      trigger_type TEXT NOT NULL DEFAULT 'Manual',
      schedule_slot TEXT,
      storage_path TEXT NOT NULL DEFAULT '',
      size_bytes BIGINT NOT NULL DEFAULT 0,
      checksum TEXT NOT NULL DEFAULT '',
      table_counts JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_by_login TEXT NOT NULL DEFAULT '',
      created_by_name TEXT NOT NULL DEFAULT '',
      error_message TEXT NOT NULL DEFAULT '',
      attempts INTEGER NOT NULL DEFAULT 1,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMPTZ,
      expires_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS backup_runs_started_at_idx ON backup_runs (started_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS backup_runs_schedule_slot_idx
      ON backup_runs (schedule_slot) WHERE schedule_slot IS NOT NULL;
    CREATE TABLE IF NOT EXISTS telegram_user_links (
      login TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      telegram_username TEXT NOT NULL DEFAULT '',
      linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS telegram_link_tokens (
      token TEXT PRIMARY KEY,
      login TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS whatsapp_alert_history (
      id BIGSERIAL PRIMARY KEY,
      report_type TEXT NOT NULL,
      target_name TEXT NOT NULL,
      report_level TEXT NOT NULL DEFAULT '',
      recipient_name TEXT NOT NULL DEFAULT '',
      recipient_phone TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Prepared',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS whatsapp_alert_history_created_at_idx
      ON whatsapp_alert_history (created_at DESC);
    CREATE TABLE IF NOT EXISTS whatsapp_workflow_dispatches (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL,
      request_reference TEXT NOT NULL,
      recipient_login TEXT NOT NULL,
      slot_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sending',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(event_type,request_reference,recipient_login,slot_key)
    );
    CREATE TABLE IF NOT EXISTS whatsapp_consolidated_report_runs (
      id BIGSERIAL PRIMARY KEY,
      slot_key TEXT NOT NULL,
      recipient_login TEXT NOT NULL,
      scope_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Sending',
      attempts INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(slot_key,recipient_login,scope_key)
    );
    CREATE TABLE IF NOT EXISTS published_reports (
      id UUID PRIMARY KEY,
      short_code TEXT,
      filename TEXT NOT NULL,
      content_type TEXT NOT NULL,
      file_data BYTEA NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '14 days'
    );
    ALTER TABLE published_reports ADD COLUMN IF NOT EXISTS short_code TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS published_reports_short_code_idx
      ON published_reports (short_code) WHERE short_code IS NOT NULL;
    CREATE INDEX IF NOT EXISTS published_reports_expires_at_idx
      ON published_reports (expires_at);
    CREATE TABLE IF NOT EXISTS crm_tickets (
      id BIGSERIAL PRIMARY KEY,
      reference TEXT UNIQUE,
      creator_login TEXT NOT NULL,
      creator_name TEXT NOT NULL,
      creator_role TEXT NOT NULL DEFAULT '',
      site TEXT NOT NULL DEFAULT 'Not assigned',
      category TEXT NOT NULL DEFAULT 'General',
      priority TEXT NOT NULL DEFAULT 'Medium',
      message TEXT NOT NULL DEFAULT '',
      message_audio TEXT NOT NULL DEFAULT '',
      attachment_data TEXT NOT NULL DEFAULT '',
      attachment_name TEXT NOT NULL DEFAULT '',
      attachment_type TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Open',
      resolution_message TEXT NOT NULL DEFAULT '',
      resolution_audio TEXT NOT NULL DEFAULT '',
      resolution_attachment_data TEXT NOT NULL DEFAULT '',
      resolution_attachment_name TEXT NOT NULL DEFAULT '',
      resolution_attachment_type TEXT NOT NULL DEFAULT '',
      resolved_by TEXT NOT NULL DEFAULT '',
      resolved_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE crm_tickets ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'Medium';
    ALTER TABLE crm_tickets ADD COLUMN IF NOT EXISTS resolution_acknowledged_at TIMESTAMPTZ;
    ALTER TABLE crm_tickets ADD COLUMN IF NOT EXISTS resolution_audio TEXT NOT NULL DEFAULT '';
    ALTER TABLE crm_tickets ADD COLUMN IF NOT EXISTS resolution_attachment_data TEXT NOT NULL DEFAULT '';
    ALTER TABLE crm_tickets ADD COLUMN IF NOT EXISTS resolution_attachment_name TEXT NOT NULL DEFAULT '';
    ALTER TABLE crm_tickets ADD COLUMN IF NOT EXISTS resolution_attachment_type TEXT NOT NULL DEFAULT '';
    CREATE INDEX IF NOT EXISTS crm_tickets_creator_idx ON crm_tickets (creator_login, created_at DESC);
    CREATE INDEX IF NOT EXISTS crm_tickets_scope_idx ON crm_tickets (creator_role, site, created_at DESC);
    CREATE TABLE IF NOT EXISTS admin_lock_incidents (
      ticket_reference TEXT PRIMARY KEY REFERENCES crm_tickets(reference) ON DELETE CASCADE,
      ticket_created_at TIMESTAMPTZ NOT NULL,
      locked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      unlocked_at TIMESTAMPTZ,
      unlocked_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS crm_notifications (
      id BIGSERIAL PRIMARY KEY,
      recipient_login TEXT NOT NULL,
      ticket_reference TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    ALTER TABLE crm_notifications ADD COLUMN IF NOT EXISTS notification_key TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS crm_notifications_key_idx ON crm_notifications (notification_key) WHERE notification_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS crm_notifications_recipient_idx ON crm_notifications (recipient_login, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS crm_notifications_latest_idx ON crm_notifications (recipient_login, created_at DESC, id DESC);
    CREATE OR REPLACE FUNCTION signal_crm_notification() RETURNS trigger LANGUAGE plpgsql AS $notification$
    BEGIN
      PERFORM pg_notify('bdms_notifications',NEW.recipient_login);
      RETURN NEW;
    END;
    $notification$;
    CREATE OR REPLACE TRIGGER crm_notification_inserted AFTER INSERT ON crm_notifications
      FOR EACH ROW EXECUTE FUNCTION signal_crm_notification();
  `,[repairLegacySessionDefaults,initializeLoginHistory]);
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows}=await client.query("SELECT value FROM app_metadata WHERE key='ui_version' FOR UPDATE");
    if(rows[0]?.value!==currentAppVersion){
      // A UI deployment is a cache/version boundary, not a security event.
      // Keep active sessions valid; password changes still revoke only the
      // affected user's sessions in their dedicated routes below.
      await client.query(`INSERT INTO app_metadata (key,value,updated_at) VALUES ('ui_version',$1,NOW())
        ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,[currentAppVersion]);
    }
    const {rows:repairSeed}=await client.query("SELECT value FROM app_metadata WHERE key='repair_type_defaults_seeded' FOR UPDATE");
    if(!repairSeed.length){
      for(const repairType of repairTypeDefaults){
        await client.query(`INSERT INTO master_records (master_name,record_data)
          SELECT $1,$2::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM master_records
            WHERE master_name=$1
              AND lower(trim(record_data->>'repairType'))=lower(trim($3))
          )`,['Repair type master',JSON.stringify({repairType}),repairType]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('repair_type_defaults_seeded','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // One-time seed of the Breakdown Sub-Category master with the owner's list.
    // After this the Masters page owns the list: deleted rows stay deleted.
    const {rows:subCategorySeed}=await client.query("SELECT value FROM app_metadata WHERE key='breakdown_sub_category_defaults_seeded_v1' FOR UPDATE");
    if(!subCategorySeed.length){
      for(const subCategory of BREAKDOWN_SUB_CATEGORY_DEFAULTS){
        await client.query(`INSERT INTO master_records (master_name,record_data)
          SELECT $1,$2::jsonb
          WHERE NOT EXISTS (
            SELECT 1 FROM master_records
            WHERE master_name=$1
              AND lower(trim(record_data->>'subCategory'))=lower(trim($3))
          )`,['Breakdown Sub-Category',JSON.stringify({subCategory}),subCategory]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('breakdown_sub_category_defaults_seeded_v1','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    for(const delayedReason of DELAYED_REASON_DEFAULTS){
      await client.query(`INSERT INTO master_records (master_name,record_data)
        SELECT 'Delayed Reason',$1::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM master_records
          WHERE master_name='Delayed Reason'
            AND lower(trim(record_data->>'delayedReason'))=lower(trim($2))
        )`,[JSON.stringify({delayedReason,repairTypes:DELAYED_REASON_DEFAULT_REPAIR_TYPES[delayedReason]||'All'}),delayedReason]);
    }
    // One-time: record the approved breakdown types against the existing default reasons so admins can see and edit them.
    const {rows:delayedTypeSeed}=await client.query("SELECT value FROM app_metadata WHERE key='delayed_reason_repair_types_seeded_v1' FOR UPDATE");
    if(!delayedTypeSeed.length){
      for(const delayedReason of DELAYED_REASON_DEFAULTS){
        await client.query(`UPDATE master_records SET record_data=record_data||jsonb_build_object('repairTypes',$2::text)
          WHERE master_name='Delayed Reason'
            AND lower(trim(record_data->>'delayedReason'))=lower(trim($1))
            AND COALESCE(trim(record_data->>'repairTypes'),'')=''`,[delayedReason,DELAYED_REASON_DEFAULT_REPAIR_TYPES[delayedReason]||'All']);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('delayed_reason_repair_types_seeded_v1','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // One-time: the Delayed Reason master keeps only the approved reasons.
    const {rows:delayedApprovedOnly}=await client.query("SELECT value FROM app_metadata WHERE key='delayed_reason_master_approved_only_v1' FOR UPDATE");
    if(!delayedApprovedOnly.length){
      await client.query(`DELETE FROM master_records WHERE master_name='Delayed Reason'
        AND NOT (lower(trim(COALESCE(record_data->>'delayedReason',''))) = ANY($1::text[]))`,[DELAYED_REASON_DEFAULTS.map((reason)=>reason.trim().toLowerCase())]);
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('delayed_reason_master_approved_only_v1','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    const {rows:shiftSeed}=await client.query("SELECT value FROM app_metadata WHERE key='shift_master_defaults_seeded_v1' FOR UPDATE");
    if(!shiftSeed.length){
      for(const defaultRecord of SHIFT_MASTER_DEFAULTS){
        const record=normalizeOperationalSiteFields(normalizeShiftRecord(defaultRecord));
        await client.query(`INSERT INTO master_records (master_name,record_data) VALUES ('Shift Master',$1::jsonb)`,[JSON.stringify(record)]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('shift_master_defaults_seeded_v1','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    const {rows:eastShiftSeed}=await client.query("SELECT value FROM app_metadata WHERE key='dudhichua_east_shifts_seeded_v1' FOR UPDATE");
    if(!eastShiftSeed.length){
      const {rows:existingShifts}=await client.query("SELECT record_data FROM master_records WHERE master_name='Shift Master'");
      const identities=new Set(existingShifts.map(row=>shiftIdentity(normalizeOperationalSiteFields(row.record_data))));
      for(const defaults of DUDHICHUA_EAST_SHIFTS){
        const record=normalizeShiftRecord(defaults);
        if(!identities.has(shiftIdentity(record)))await client.query("INSERT INTO master_records (master_name,record_data) VALUES ('Shift Master',$1::jsonb)",[JSON.stringify(record)]);
      }
      await client.query("INSERT INTO app_metadata (key,value,updated_at) VALUES ('dudhichua_east_shifts_seeded_v1','true',NOW()) ON CONFLICT (key) DO NOTHING");
    }
    const {rows:majriTimingUpdated}=await client.query("SELECT value FROM app_metadata WHERE key='majri_shift_timings_0400_v1' FOR UPDATE");
    if(!majriTimingUpdated.length){
      const {rows:shifts}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' FOR UPDATE");
      for(const defaults of SHIFT_MASTER_DEFAULTS.filter(row=>row.site==='Majri OC')){
        const record=normalizeOperationalSiteFields(normalizeShiftRecord(defaults));
        const matches=shifts.filter(row=>shiftIdentity(normalizeOperationalSiteFields(row.record_data))===shiftIdentity(record));
        for(const row of matches)await client.query("UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND master_name='Shift Master'",[JSON.stringify({...row.record_data,startTime:record.startTime,endTime:record.endTime,...(row.record_data.start?{start:record.startTime}:{}),...(row.record_data.end?{end:record.endTime}:{})}),row.id]);
        if(!matches.length)await client.query("INSERT INTO master_records(master_name,record_data) VALUES('Shift Master',$1::jsonb)",[JSON.stringify(record)]);
      }
      await client.query("INSERT INTO app_metadata(key,value,updated_at) VALUES('majri_shift_timings_0400_v1','true',NOW()) ON CONFLICT(key) DO NOTHING");
    }
    const {rows:jayantTimingUpdated}=await client.query("SELECT value FROM app_metadata WHERE key='jayant_shift_timings_0500_v1' FOR UPDATE");
    if(!jayantTimingUpdated.length){
      const {rows:shifts}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' FOR UPDATE");
      for(const defaults of SHIFT_MASTER_DEFAULTS.filter(row=>row.site==='Jayant OC')){
        const record=normalizeOperationalSiteFields(normalizeShiftRecord(defaults));
        const matches=shifts.filter(row=>shiftIdentity(normalizeOperationalSiteFields(row.record_data))===shiftIdentity(record));
        for(const row of matches)await client.query("UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND master_name='Shift Master'",[JSON.stringify({...row.record_data,startTime:record.startTime,endTime:record.endTime,...(row.record_data.start?{start:record.startTime}:{}),...(row.record_data.end?{end:record.endTime}:{})}),row.id]);
        if(!matches.length)await client.query("INSERT INTO master_records(master_name,record_data) VALUES('Shift Master',$1::jsonb)",[JSON.stringify(record)]);
      }
      await client.query("INSERT INTO app_metadata(key,value,updated_at) VALUES('jayant_shift_timings_0500_v1','true',NOW()) ON CONFLICT(key) DO NOTHING");
    }
    const {rows:jayantDayNightSeed}=await client.query("SELECT value FROM app_metadata WHERE key='jayant_day_night_shifts_seeded_v1' FOR UPDATE");
    if(!jayantDayNightSeed.length){
      const {rows:existingShifts}=await client.query("SELECT record_data FROM master_records WHERE master_name='Shift Master'");
      const identities=new Set(existingShifts.map(row=>shiftIdentity(normalizeOperationalSiteFields(row.record_data))));
      for(const [shiftName,startTime,endTime,shortCode] of [['Shift Day','05:00','17:00','D'],['Shift Night','17:00','05:00','N']]){
        const record=normalizeOperationalSiteFields(normalizeShiftRecord({site:'Jayant OC',shiftName,startTime,endTime}));
        if(!identities.has(shiftIdentity(record))&&!identities.has(shiftIdentity({...record,shiftCode:shortCode}))){
          await client.query("INSERT INTO master_records (master_name,record_data) VALUES ('Shift Master',$1::jsonb)",[JSON.stringify(record)]);
        }
      }
      await client.query("INSERT INTO app_metadata(key,value,updated_at) VALUES('jayant_day_night_shifts_seeded_v1','true',NOW()) ON CONFLICT(key) DO NOTHING");
    }
    const {rows:jayantSecondUpdated}=await client.query("SELECT value FROM app_metadata WHERE key='jayant_second_shift_1200_2100_v1' FOR UPDATE");
    if(!jayantSecondUpdated.length){
      const {rows:shifts}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Shift Master' FOR UPDATE");
      for(const row of shifts){
        const data=row.record_data||{};
        if(!isJayantSecondShift(data))continue;
        await client.query("UPDATE master_records SET record_data=$1::jsonb WHERE id=$2",[JSON.stringify({...data,startTime:'12:00:00',endTime:'21:00:00',...(data.start?{start:'12:00:00'}:{}),...(data.end?{end:'21:00:00'}:{})}),row.id]);
      }
      await client.query("INSERT INTO app_metadata(key,value,updated_at) VALUES('jayant_second_shift_1200_2100_v1','true',NOW()) ON CONFLICT(key) DO NOTHING");
    }
    // Privileged accounts must be provisioned explicitly by an authorized
    // administrator, never recreated with a known password during startup.
    // Existing accounts and credentials are not changed by this policy.
    // One-time rewrite of stored user site names ("sasti ob", "Sasti ob") to
    // the single display form ("Sasti OB"). Only known sites are rewritten;
    // unrecognised values are kept exactly as entered so no data is lost.
    const {rows:siteNamesNormalized}=await client.query("SELECT value FROM app_metadata WHERE key='user_site_names_normalized' FOR UPDATE");
    if(!siteNamesNormalized.length){
      const {rows:userRows}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Users & employees' FOR UPDATE");
      for(const row of userRows){
        const normalized=normalizeUserSiteFields(row.record_data);
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('user_site_names_normalized','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // One-time rename of the stored MIS request submenu label
    // ("Verify closed requests" -> "MIS verification"). Every other field is
    // left untouched.
    const {rows:accessLabelsNormalized}=await client.query("SELECT value FROM app_metadata WHERE key='user_access_labels_normalized' FOR UPDATE");
    if(!accessLabelsNormalized.length){
      const {rows:userRows}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Users & employees' FOR UPDATE");
      for(const row of userRows){
        const normalized=normalizeUserAccessLabels(row.record_data);
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('user_access_labels_normalized','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // Directory is a core, account-scoped page. Persist it into existing menu
    // selections so User Master shows the mandatory checkbox consistently.
    const {rows:directoryAccessApplied}=await client.query("SELECT value FROM app_metadata WHERE key='directory_cd_required_v2' FOR UPDATE");
    if(!directoryAccessApplied.length){
      const {rows:userRows}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Users & employees' FOR UPDATE");
      for(const row of userRows){
        const normalized=ensureDirectoryMenuAccess(row.record_data);
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('directory_cd_required_v2','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // Canonicalize stored operational locations without deleting or re-syncing
    // records. Legacy/raw "Majri" values use the configured "Majri OB" name.
    const {rows:operationalSitesNormalized}=await client.query("SELECT value FROM app_metadata WHERE key='operational_site_names_normalized_v2' FOR UPDATE");
    if(!operationalSitesNormalized.length){
      const {rows:masterRows}=await client.query('SELECT id,master_name,record_data FROM master_records FOR UPDATE');
      for(const row of masterRows){
        const normalized=row.master_name==='Users & employees'
          ? normalizeUserSiteFields(row.record_data)
          : normalizeOperationalSiteFields(row.record_data);
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      await client.query("UPDATE maintenance_requests SET site='Majri OB' WHERE lower(trim(site)) IN ('majri','majri ii','majri ob')");
      await client.query("UPDATE crm_tickets SET site='Majri OB' WHERE lower(trim(site)) IN ('majri','majri ii','majri ob')");
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('operational_site_names_normalized_v2','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // Remove the legacy standalone "Sasti" location from every persisted
    // operational source. This uses a new marker because earlier deployments
    // only rewrote Majri in request and CRM tables.
    const {rows:sastiSitesNormalized}=await client.query("SELECT value FROM app_metadata WHERE key='sasti_site_name_normalized_v1' FOR UPDATE");
    if(!sastiSitesNormalized.length){
      const {rows:masterRows}=await client.query('SELECT id,master_name,record_data FROM master_records FOR UPDATE');
      for(const row of masterRows){
        const normalized=row.master_name==='Users & employees'
          ? normalizeUserSiteFields(row.record_data)
          : normalizeOperationalSiteFields(row.record_data);
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      await client.query("UPDATE maintenance_requests SET site='Sasti OB' WHERE regexp_replace(lower(trim(site)),'[^a-z0-9]+','','g') IN ('sasti','sastiii','sastiob')");
      await client.query("UPDATE crm_tickets SET site='Sasti OB' WHERE regexp_replace(lower(trim(site)),'[^a-z0-9]+','','g') IN ('sasti','sastiii','sastiob')");
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('sasti_site_name_normalized_v1','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // "Jayant OB 2nd" was merged into "Jayant OB" (NCL now has three sites).
    // One-time rewrite of every stored location so old records, users, region
    // rows, hierarchy site ticks, requests and CRM tickets all sit under
    // "Jayant OB". Unrecognised values are kept exactly as entered.
    const {rows:jayantSitesMerged}=await client.query("SELECT value FROM app_metadata WHERE key='jayant_ob_sites_merged_v1' FOR UPDATE");
    if(!jayantSitesMerged.length){
      const {rows:masterRows}=await client.query('SELECT id,master_name,record_data FROM master_records FOR UPDATE');
      for(const row of masterRows){
        const normalized=row.master_name==='Users & employees'
          ? normalizeUserSiteFields(row.record_data)
          : normalizeOperationalSiteFields(row.record_data);
        for(const key of ['sites','siteAccess']){
          if(typeof normalized[key]==='string'&&normalized[key].trim())normalized[key]=displaySiteSelection(normalized[key]).join(' | ');
        }
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      for(const table of ['maintenance_requests','crm_tickets','request_corrections'])
        await client.query(`UPDATE ${table} SET site='Jayant OB' WHERE regexp_replace(lower(trim(site)),'[^a-z0-9]+','','g') IN ('jayantob2nd','jayant2nd','jayantob2','jayantii','jayantobii')`);
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('jayant_ob_sites_merged_v1','true',NOW())
        ON CONFLICT (key) DO NOTHING`);
    }
    // Rename only location fields. Stable references, credentials, free-text
    // remarks and historical audit evidence remain untouched.
    const {rows:ocSiteNames}=await client.query("SELECT value FROM app_metadata WHERE key='site_ob_to_oc_v1' FOR UPDATE");
    if(!ocSiteNames.length){
      const {rows:masterRows}=await client.query('SELECT id,master_name,record_data FROM master_records FOR UPDATE');
      for(const row of masterRows){
        const normalized=row.master_name==='Users & employees'
          ?normalizeUserSiteFields(row.record_data):normalizeOperationalSiteFields(row.record_data);
        if(['Region master','Site master'].includes(row.master_name)){
          for(const key of ['name','siteName','regionName']){
            if(typeof normalized[key]==='string')normalized[key]=normalized[key].replace(/\bOB\b/gi,'OC');
          }
        }
        if(JSON.stringify(normalized)!==JSON.stringify(row.record_data))
          await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(normalized),row.id]);
      }
      for(const table of ['maintenance_requests','crm_tickets','request_corrections','production_first_trip_acceptances']){
        await client.query(`UPDATE ${table} SET site=regexp_replace(site,'\\mOB\\M','OC','gi') WHERE site ~* '\\mOB\\M'`);
      }
      await client.query("INSERT INTO app_metadata (key,value,updated_at) VALUES ('site_ob_to_oc_v1','true',NOW()) ON CONFLICT (key) DO NOTHING");
    }
    // Initialize the local master once. An intentional empty list stays empty.
    const regionMasterSeed=await client.query("INSERT INTO app_metadata (key,value,updated_at) VALUES ('local_region_site_master_v1','true',NOW()) ON CONFLICT (key) DO NOTHING RETURNING key");
    if(regionMasterSeed.rowCount)await client.query(`INSERT INTO master_records(master_name,record_data)
      SELECT 'Region master',value FROM jsonb_array_elements($1::jsonb) AS value
      WHERE NOT EXISTS (SELECT 1 FROM master_records WHERE master_name='Region master')`,[JSON.stringify(REGION_DATA.map(region=>({...region,sites:region.sites.join(' | ')})))]);
    // Keep a recoverable copy of the original closure fields. Idle entry is
    // the recorded maintenance-completion event; never substitute migration time.
    await client.query('ALTER TABLE maintenance_requests ADD COLUMN IF NOT EXISTS vehicle_idle BOOLEAN NOT NULL DEFAULT FALSE');
    const {rows:idleClosureMigration}=await client.query("SELECT value FROM app_metadata WHERE key='idle_maintenance_closed_v1' FOR UPDATE");
    if(!idleClosureMigration.length){
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        SELECT 'idle_maintenance_closed_v1_backup',COALESCE(json_agg(json_build_object('reference',reference,'status',status,'closed_at',closed_at,'closed_by',closed_by,'ideal_requested_at',ideal_requested_at,'ideal_approved_at',ideal_approved_at))::text,'[]'),NOW()
        FROM maintenance_requests WHERE status IN ('Idle','Ideal') ON CONFLICT (key) DO NOTHING`);
      await client.query(`UPDATE maintenance_requests SET status='Closed',vehicle_idle=TRUE,
        closed_at=CASE WHEN ideal_requested_at>=GREATEST(started_at,accepted_at) AND ideal_requested_at<=NOW() THEN ideal_requested_at ELSE closed_at END,
        closed_by=CASE WHEN ideal_requested_by<>'' THEN ideal_requested_by ELSE closed_by END
        WHERE status IN ('Idle','Ideal')`);
      await client.query("INSERT INTO app_metadata (key,value,updated_at) VALUES ('idle_maintenance_closed_v1','true',NOW()) ON CONFLICT (key) DO NOTHING");
    }
    // Repair the legacy ETC values that were saved before the future-only
    // selector and server guard existed. Exact AM/PM inversions retain the
    // intended clock time. Every other impossible value moves to the first
    // full minute after the breakdown, which is the approved deterministic
    // fallback. Each correction is recorded in the request timeline.
    const {rows:legacyEtcRepairMarker}=await client.query("SELECT value FROM app_metadata WHERE key='legacy_etc_backdates_repaired_v1' FOR UPDATE");
    if(!legacyEtcRepairMarker.length){
      const {rows:invalidEtcRows}=await client.query(`SELECT id,reference,started_at,expected_completion_at
        FROM maintenance_requests
        WHERE expected_completion_at IS NOT NULL AND expected_completion_at<=started_at
        ORDER BY id ASC FOR UPDATE`);
      const repairCounts={corrected:0,amPmInversion:0,firstValidMinute:0};
      for(const row of invalidEtcRows){
        const plan=legacyEtcRepairPlan(row.started_at,row.expected_completion_at);
        if(!plan)continue;
        const result=await client.query(`UPDATE maintenance_requests SET expected_completion_at=$1
          WHERE id=$2 AND started_at=$3 AND expected_completion_at=$4 RETURNING id`,
          [plan.after,row.id,row.started_at,row.expected_completion_at]);
        if(!result.rowCount)continue;
        const reason=legacyEtcRepairReason(plan.strategy);
        const changes=buildRequestTimelineChanges(
          {expectedCompletionAt:plan.before},
          {expectedCompletionAt:plan.after},
          {events:['expectedCompletionAt'],sources:{expectedCompletionAt:'system'},now:new Date(),actorLogin:'system',actorName:'System migration',reason,requireCorrectionReason:['expectedCompletionAt']},
        ).map(change=>({...change,requestId:String(row.id),repairStrategy:plan.strategy}));
        await client.query(`INSERT INTO audit_events (event_type,outcome,actor_login,actor_name,actor_role,module,action,target_type,target_reference,reason,changed_fields)
          VALUES ('Workflow timeline','Success','system','System migration','System','Maintenance Requests','Record workflow timestamps','Maintenance request',$1,$2,$3::jsonb)`,
          [row.reference,reason,JSON.stringify(changes)]);
        repairCounts.corrected+=1;
        if(plan.strategy==='am-pm-inversion')repairCounts.amPmInversion+=1;
        else repairCounts.firstValidMinute+=1;
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('legacy_etc_backdates_repaired_v1',$1,NOW())
        ON CONFLICT (key) DO NOTHING`,[JSON.stringify(repairCounts)]);
    }
    // Preserve the one-change rule for requests whose ETC was already revised
    // before the dedicated marker existed. System repairs do not consume the
    // user's single operational ETC change.
    const {rows:etcChangeLimitMarker}=await client.query("SELECT value FROM app_metadata WHERE key='expected_completion_single_change_backfilled_v1' FOR UPDATE");
    if(!etcChangeLimitMarker.length){
      const backfill=await client.query(`UPDATE maintenance_requests AS request
        SET expected_completion_changed_at=history.changed_at
        FROM (
          SELECT current_request.id,MIN(audit.occurred_at) AS changed_at
          FROM maintenance_requests AS current_request
          JOIN audit_events AS audit
            ON audit.event_type='Workflow timeline'
            AND audit.action='Record workflow timestamps'
            AND audit.outcome='Success'
            AND audit.target_type='Maintenance request'
            AND audit.target_reference=current_request.reference
          CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(audit.changed_fields)='array' THEN audit.changed_fields ELSE '[]'::jsonb END) AS timeline_change
          WHERE timeline_change->>'requestId'=current_request.id::text
            AND timeline_change->>'event'='expectedCompletionAt'
            AND timeline_change->>'source'='user'
            AND timeline_change->>'correction'='true'
          GROUP BY current_request.id
        ) AS history
        WHERE request.id=history.id AND request.expected_completion_changed_at IS NULL`);
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('expected_completion_single_change_backfilled_v1',$1,NOW())
        ON CONFLICT (key) DO NOTHING`,[String(backfill.rowCount||0)]);
    }
    await client.query('COMMIT');
  }catch(error){
    await client.query('ROLLBACK');
    throw error;
  }finally{client.release()}
}

// Large JSON payloads arrive as text/plain: the edge firewall rejects inspected
// bodies above 128 KB, see request-body-transport.mjs.
app.use((req,res,next)=>{
  if(!req.path.startsWith('/api/')||['/api/health','/api/app-version','/api/audit-events'].includes(req.path))return next();
  const startedAt=Date.now();
  req.auditRequestId=auditClean(req.get('x-request-id')||randomUUID(),80);
  const originalJson=res.json.bind(res);
  res.json=(body)=>{
    if(body?.error&&!req.auditResponseError)req.auditResponseError=auditClean(body.error,500);
    return originalJson(body);
  };
  res.on('finish',()=>{
    if(req.audit===false)return;
    const outcome=res.statusCode>=200&&res.statusCode<400?'Success':'Failed';
    if(!auditShouldRecord(req.method,req.path,{statusCode:res.statusCode,eventType:req.audit?.eventType}))return;
    // A refused payroll request of a signed-in person is recorded under its payroll event type (the Salary Tracker
    // reads it as a problem the person met); the same refusal is not recorded again for ten minutes.
    const refusal=auditPayrollRefusal(req.method,req.path,{statusCode:res.statusCode,signedIn:Boolean(req.session?.login),eventType:req.audit?.eventType,query:req.query,body:req.body});
    if(refusal&&!payrollRefusalFresh([req.session.login,req.method,req.path,res.statusCode,req.auditResponseError,JSON.stringify(refusal.changedFields)].join('|')))return;
    req.auditStatusCode=res.statusCode;
    req.auditDurationMs=Date.now()-startedAt;
    void appendAuditEvent(req,{
      ...(req.audit||{}),
      ...(refusal||{}),
      outcome,
      reason:req.audit?.reason||req.get(AUDIT_REASON_HEADER)||req.auditResponseError||(outcome==='Failed'?`HTTP ${res.statusCode}`:''),
    });
  });
  next();
});

// Audit interception is registered first so malformed and oversized request
// bodies are also logged.
const browserSecurityEnabled=!['off','issuer'].includes(process.env.MIS_SSO_MODE);
app.use(browserSessionMiddleware({publicUrl:process.env.PUBLIC_APP_URL||'https://pulse-ll.cmll.in',enabled:browserSecurityEnabled}));
app.use(['/api/login','/api/change-initial-password','/api/password-reset/request','/api/password-reset/confirm'],legacyPasswordRouteGuard());
app.use(['/api/login','/api/mis-credentials/login'],createLoginLimiter({limit:2000,maxEntries:1024,key:req=>req.socket.remoteAddress||'unknown'}));
app.use(['/api/login','/api/mis-credentials/login','/api/password-reset/request','/api/password-reset/confirm','/api/change-initial-password','/api/security/mfa/enroll','/api/security/mfa/confirm','/api/security/mfa/verify'],express.json({limit:'8kb',type:JSON_BODY_CONTENT_TYPES}));
app.use(express.json({limit:'20mb',type:JSON_BODY_CONTENT_TYPES}));
const accountSecurity=registerAccountSecurity(app,{pool,requireSession,store:()=>integrationSecrets,enabled:browserSecurityEnabled,requireMfa:false});
app.use('/api/login',createLoginLimiter());
const misCredentialClient=installMisCredentialClient(app,{pool,sessionStore});
app.post('/api/hr-workspace/session',requireSession,async(req,res)=>{
  req.audit=false;
  res.set('Cache-Control','no-store');
  if(!req.session.permissions?.separateMisCredentials)return res.status(403).json({error:'Open HR with your shared Pulse sign-in.'});
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    const {status,data}=await misCredentialClient.openHr(token);
    res.status(status===200||status===401||status===403?status:503).json(status===200||status===401||status===403?data:{error:'HR sign-in is temporarily unavailable.'});
  }catch{res.status(503).json({error:'HR sign-in is temporarily unavailable.'});}
});
const misLoginHandoff=installMisLoginHandoff(app,{pool,sessionStore,credentialClient:misCredentialClient});
const misSharedSignIn=registerMisSharedSignIn(app,{pool,sessionStore,requireSession,mode:process.env.MIS_SSO_MODE||'client'});

app.get('/api/app-version',(_req,res)=>{
  res.set('Cache-Control','no-store, no-cache, must-revalidate');
  res.json({version:currentAppVersion,commit:deploymentSha,environmentLabel});
});

// Print helper (QZ Tray): Smart Print sends reports straight to the printer on
// the chosen paper size. The helper prints without an "Allow" prompt only when
// the app presents its certificate and signs each request. Both answer 204
// until QZ_SIGNING_CERTIFICATE and QZ_SIGNING_PRIVATE_KEY are configured; the
// private key never leaves the server.
// The signing pair comes from the environment settings or, by default, from the pair the application creates
// for itself on the Print helper page and keeps in app_settings. It is cached; the key is never sent anywhere.
const PRINT_HELPER_SETTING_KEY='print_helper_signing';
let printHelperStoredCache=null;
async function currentPrintHelperSigning(){
  if(!printHelperStoredCache){
    const {rows}=await pool.query('SELECT setting_value,updated_at FROM app_settings WHERE setting_key=$1',[PRINT_HELPER_SETTING_KEY]);
    printHelperStoredCache={...(rows[0]?.setting_value||{}),createdAt:rows[0]?.updated_at||null};
  }
  return {...resolvePrintHelperSigning({stored:printHelperStoredCache}),createdAt:printHelperStoredCache.createdAt,createdBy:String(printHelperStoredCache.createdBy||'')};
}
const printHelperSetupView=(signing)=>({configured:signing.configured,source:signing.source,
  ...(signing.configured?certificateSummary(signing.certificate):{subject:'',validTo:'',fingerprint:''}),
  createdAt:signing.source==='database'?signing.createdAt:null,createdBy:signing.source==='database'?signing.createdBy:''});

app.get('/api/print-helper/certificate',requireSession,async(req,res,next)=>{
  try{
    req.audit=false;
    const {certificate,configured}=await currentPrintHelperSigning();
    res.set('Cache-Control','private, no-store');
    if(!configured)return res.status(204).end();
    res.type('text/plain').send(certificate);
  }catch(error){next(error)}
});
app.post('/api/print-helper/sign',requireSession,async(req,res,next)=>{
  try{
    req.audit=false;
    const {privateKey,configured}=await currentPrintHelperSigning();
    res.set('Cache-Control','private, no-store');
    if(!configured)return res.status(204).end();
    try{res.json({signature:signPrintRequest(req.body?.request,privateKey)})}
    catch(error){res.status(error.status||500).json({error:error.status?error.message:'Could not sign the print request.'})}
  }catch(error){next(error)}
});
// Print helper setup page (Admin and Super Admin): status, one-time certificate creation, and the public certificate file.
app.get('/api/print-helper/setup',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{res.set('Cache-Control','private, no-store');res.json(printHelperSetupView(await currentPrintHelperSigning()))}catch(error){next(error)}
});
app.post('/api/print-helper/setup',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const existing=await currentPrintHelperSigning();
    // Replacing a certificate would stop silent printing on every PC that already trusts the old one.
    if(existing.configured)return res.status(409).json({error:'A certificate already exists. Every PC that prints already trusts it, so it is not replaced.'});
    const created=await generatePrintHelperSigning();
    const createdBy=String(req.session?.login||'');
    const {rows}=await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW() RETURNING updated_at`,
      [PRINT_HELPER_SETTING_KEY,JSON.stringify({...created,createdBy})]);
    printHelperStoredCache={...created,createdBy,createdAt:rows[0]?.updated_at||new Date()};
    const view=printHelperSetupView(await currentPrintHelperSigning());
    req.audit={eventType:'Configuration',module:'Print helper',action:'Create print helper certificate',targetType:'Certificate',targetReference:view.subject,
      reason:`Valid until ${view.validTo}`,changedFields:[{field:'Certificate fingerprint',before:'',after:view.fingerprint}]};
    res.set('Cache-Control','private, no-store');
    res.status(201).json(view);
  }catch(error){next(error)}
});
app.get('/api/print-helper/setup/override.crt',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const {certificate,configured}=await currentPrintHelperSigning();
    if(!configured)return res.status(404).json({error:'Create the certificate first.'});
    res.set('Cache-Control','private, no-store');
    res.set('Content-Disposition','attachment; filename="override.crt"');
    res.type('application/x-x509-ca-cert').send(certificate);
  }catch(error){next(error)}
});

// Audit Trail housekeeping for Admin and Super Admin: permanently delete the
// entries recorded more than N days ago (N >= 1, so today's activity always
// stays). /api/audit-events is outside the automatic audit middleware, so the
// purge itself is written to the Audit Trail here with the count removed.
const AUDIT_PURGE_MAX_DAYS=3650;
// The deletion window for the housekeeping routes: either `olderThanDays`
// (1..3650) or `upToDate` (YYYY-MM-DD, an India calendar day, deleted
// inclusively). Today can never be chosen, so the current day always stays.
function housekeepingCutoff(source={},noun='records'){
  const upToDate=String(source.upToDate||'').trim();
  if(upToDate){
    const start=Date.parse(`${upToDate}T00:00:00+05:30`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(upToDate)||Number.isNaN(start))return {error:'Select a valid date (YYYY-MM-DD).'};
    if(upToDate>=auditIndiaDateKey())return {error:`Select a date before today. Today's ${noun} are never deleted.`};
    const cutoff=new Date(start+86400000);
    return {cutoff,label:`Up to ${formatDisplayDate(new Date(start))}`,fields:[{field:'Up to date (inclusive)',before:'',after:upToDate}],window:{upToDate}};
  }
  const days=Number(source.olderThanDays);
  if(!Number.isInteger(days)||days<1||days>AUDIT_PURGE_MAX_DAYS)return {error:`Enter how many days of ${noun} to keep (1 to ${AUDIT_PURGE_MAX_DAYS}), or a date to delete up to.`};
  return {cutoff:new Date(Date.now()-days*86400000),label:`Older than ${days} day${days===1?'':'s'}`,fields:[{field:'Older than (days)',before:'',after:String(days)}],window:{olderThanDays:days}};
}
app.delete('/api/audit-events',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const {error,cutoff,label,fields,window}=housekeepingCutoff({...(req.body||{}),...req.query},'Audit Trail');
    if(error)return res.status(400).json({error});
    const {rowCount}=await pool.query('DELETE FROM audit_events WHERE occurred_at<$1',[cutoff.toISOString()]);
    const deleted=Number(rowCount||0);
    await appendAuditEvent(req,{
      eventType:'Administration',module:'Audit Trail',action:'Delete old audit logs',targetType:'Audit Trail',
      targetReference:label,
      reason:`Deleted ${deleted} audit entr${deleted===1?'y':'ies'} recorded before ${formatDisplayDateTime(cutoff)}`,
      changedFields:[...fields,{field:'Entries deleted',before:'',after:String(deleted)}],
      statusCode:200,
    });
    res.set('Cache-Control','no-store');
    res.json({deleted,...window,cutoff:cutoff.toISOString()});
  }catch(error){next(error)}
});

// User activity housekeeping: delete login history and session activity rows
// whose last activity is more than N days old (N >= 1). Live sessions keep a
// recent last_seen_at, so they are never touched. The automatic audit
// middleware records this call; req.audit adds the counts removed.
app.delete('/api/user-login-history',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const {error,cutoff,label,fields,window}=housekeepingCutoff({...(req.body||{}),...req.query},'user activity');
    if(error)return res.status(400).json({error});
    const client=await pool.connect();
    let deletedHistory=0,deletedActivity=0;
    try{
      await client.query('BEGIN');
      const history=await client.query('DELETE FROM user_login_history WHERE last_seen_at<$1',[cutoff.toISOString()]);
      const activity=await client.query('DELETE FROM user_session_activity WHERE last_seen_at<$1',[cutoff.toISOString()]);
      deletedHistory=Number(history.rowCount||0);deletedActivity=Number(activity.rowCount||0);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
    finally{client.release()}
    req.audit={eventType:'Administration',module:'User activity',action:'Delete old user activity',targetType:'User activity',
      targetReference:label,
      reason:`Deleted ${deletedHistory} login history and ${deletedActivity} session activity record(s) last active before ${formatDisplayDateTime(cutoff)}`,
      changedFields:[...fields,{field:'Login history deleted',before:'',after:String(deletedHistory)},{field:'Session activity deleted',before:'',after:String(deletedActivity)}]};
    res.set('Cache-Control','no-store');
    res.json({deleted:deletedHistory+deletedActivity,deletedLoginHistory:deletedHistory,deletedSessionActivity:deletedActivity,...window,cutoff:cutoff.toISOString()});
  }catch(error){next(error)}
});

// Automatic log clean-up. Once per India calendar day (and at the first check
// after a deploy) the job keeps only the configured number of days of Audit
// Trail entries and, when enabled, of user activity. 0 turns a part off.
// Defaults: Audit Trail 5 days, user activity off.
const LOG_RETENTION_SETTING_KEY='log_retention';
// Every part defaults to off except the Audit Trail, so nothing new is ever
// deleted until an administrator chooses how many days to keep.
const LOG_RETENTION_DEFAULTS=Object.freeze({auditDays:5,activityDays:0,whatsappDays:0,notificationDays:0,mediaDays:0});
const LOG_RETENTION_KEYS=Object.freeze(Object.keys(LOG_RETENTION_DEFAULTS));
const LOG_RETENTION_LABELS=Object.freeze({auditDays:'Audit Trail',activityDays:'User activity',whatsappDays:'WhatsApp delivery history',
  notificationDays:'In-app notifications and dismissed messages',mediaDays:'Photos and audio on MIS-verified requests'});
const retentionDays=(value)=>{const days=Number(value);return Number.isInteger(days)&&days>=0&&days<=AUDIT_PURGE_MAX_DAYS?days:null;};
async function storedLogRetention(){
  const {rows}=await pool.query('SELECT setting_value,updated_at FROM app_settings WHERE setting_key=$1',[LOG_RETENTION_SETTING_KEY]);
  const stored=rows[0]?.setting_value||{};
  const {rows:last}=await pool.query("SELECT value,updated_at FROM app_metadata WHERE key='log_retention_last_run'");
  return {
    auditDays:retentionDays(stored.auditDays)??LOG_RETENTION_DEFAULTS.auditDays,
    activityDays:retentionDays(stored.activityDays)??LOG_RETENTION_DEFAULTS.activityDays,
    whatsappDays:retentionDays(stored.whatsappDays)??LOG_RETENTION_DEFAULTS.whatsappDays,
    notificationDays:retentionDays(stored.notificationDays)??LOG_RETENTION_DEFAULTS.notificationDays,
    mediaDays:retentionDays(stored.mediaDays)??LOG_RETENTION_DEFAULTS.mediaDays,
    updatedAt:rows[0]?.updated_at||null,updatedBy:String(stored.updatedBy||''),
    lastRunDate:last[0]?.value||'',lastRunAt:last[0]?.updated_at||null,maxDays:AUDIT_PURGE_MAX_DAYS,
  };
}
// One-time: on 22-09-2026 the owner asked to keep 2 days of Audit Trail and
// 10 days of WhatsApp delivery history and in-app notifications. Applied once at
// startup; the other parts keep their saved value, and any later change made in
// the Auto clean-up dialog wins.
const OWNER_LOG_RETENTION_MARKER='log_retention_owner_2026_09_22';
const OWNER_LOG_RETENTION=Object.freeze({auditDays:2,whatsappDays:10,notificationDays:10});
async function applyOwnerLogRetention(){
  const {rows:applied}=await pool.query('SELECT key FROM app_metadata WHERE key=$1',[OWNER_LOG_RETENTION_MARKER]);
  if(applied.length)return {skipped:true};
  const before=await storedLogRetention();
  const next={...Object.fromEntries(LOG_RETENTION_KEYS.map((key)=>[key,before[key]])),...OWNER_LOG_RETENTION};
  await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
    ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,
    [LOG_RETENTION_SETTING_KEY,JSON.stringify({...next,updatedBy:'Owner request 22-09-2026'})]);
  await pool.query("DELETE FROM app_metadata WHERE key='log_retention_last_run'");
  await pool.query(`INSERT INTO app_metadata (key,value,updated_at) VALUES ($1,'applied',NOW())
    ON CONFLICT (key) DO NOTHING`,[OWNER_LOG_RETENTION_MARKER]);
  return {before,next};
}
let logRetentionRunning=false;
async function runLogRetention(now=new Date()){
  if(!CONTENT_DELETION_POLICY.automaticPurges)return {skipped:true,reason:'Exact-item approval and WhatsApp OTP are required; automatic content cleanup is blocked.'};
  if(logRetentionRunning)return {skipped:true,reason:'already running'};
  logRetentionRunning=true;
  try{
    const retention=await storedLogRetention();
    if(!LOG_RETENTION_KEYS.some((key)=>retention[key]))return {skipped:true,reason:'automatic clean-up is off'};
    const todayKey=auditIndiaDateKey(now);
    if(retention.lastRunDate===todayKey)return {skipped:true,reason:'already ran today'};
    const result={date:todayKey,auditDays:retention.auditDays,activityDays:retention.activityDays,auditDeleted:0,loginHistoryDeleted:0,sessionActivityDeleted:0,
      whatsappDays:retention.whatsappDays,notificationDays:retention.notificationDays,mediaDays:retention.mediaDays,
      whatsappHistoryDeleted:0,notificationsDeleted:0,sessionMessagesDeleted:0,requestMediaCleared:0};
    const cutoffFor=(days)=>new Date(now.getTime()-days*86400000).toISOString();
    if(retention.auditDays){
      const cutoff=new Date(now.getTime()-retention.auditDays*86400000).toISOString();
      const {rowCount}=await pool.query('DELETE FROM audit_events WHERE occurred_at<$1',[cutoff]);
      result.auditDeleted=Number(rowCount||0);
    }
    if(retention.activityDays){
      const cutoff=new Date(now.getTime()-retention.activityDays*86400000).toISOString();
      const history=await pool.query('DELETE FROM user_login_history WHERE last_seen_at<$1',[cutoff]);
      const activity=await pool.query('DELETE FROM user_session_activity WHERE last_seen_at<$1',[cutoff]);
      result.loginHistoryDeleted=Number(history.rowCount||0);result.sessionActivityDeleted=Number(activity.rowCount||0);
    }
    // One row per recipient per message; the delivery outcome is only needed for
    // recent troubleshooting.
    if(retention.whatsappDays){
      const {rowCount}=await pool.query('DELETE FROM whatsapp_alert_history WHERE created_at<$1',[cutoffFor(retention.whatsappDays)]);
      result.whatsappHistoryDeleted=Number(rowCount||0);
    }
    // The bell only shows recent items. Messages an administrator sent are kept
    // until the reader has dismissed them, however old they are.
    if(retention.notificationDays){
      const cutoff=cutoffFor(retention.notificationDays);
      const notifications=await pool.query('DELETE FROM crm_notifications WHERE created_at<$1',[cutoff]);
      const messages=await pool.query('DELETE FROM session_messages WHERE dismissed_at IS NOT NULL AND created_at<$1',[cutoff]);
      result.notificationsDeleted=Number(notifications.rowCount||0);result.sessionMessagesDeleted=Number(messages.rowCount||0);
    }
    // Photos and audio are the largest part of the database. Only requests whose
    // whole cycle ended with MIS verification lose them; the request, its readings,
    // its remarks and its history stay. Backups taken earlier still hold the files.
    if(retention.mediaDays){
      const {rowCount}=await pool.query(`UPDATE maintenance_requests
        SET complaint_audio='',complaint_media='[]'::jsonb,maintenance_audio='',first_trip_card_image=''
        WHERE verified_at IS NOT NULL AND verified_at<$1
          AND (complaint_audio<>'' OR complaint_media<>'[]'::jsonb OR maintenance_audio<>'' OR first_trip_card_image<>'')`,[cutoffFor(retention.mediaDays)]);
      result.requestMediaCleared=Number(rowCount||0);
    }
    await pool.query(`INSERT INTO app_metadata (key,value,updated_at) VALUES ('log_retention_last_run',$1,NOW())
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,[todayKey]);
    return result;
  }finally{logRetentionRunning=false}
}
app.get('/api/log-retention',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{res.set('Cache-Control','no-store');res.json(await storedLogRetention());}catch(error){next(error)}
});
app.put('/api/log-retention',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const before=await storedLogRetention();
    // A page opened before this release sends only the first two numbers; the
    // others keep their saved value rather than failing the save.
    const next=Object.fromEntries(LOG_RETENTION_KEYS.map((key)=>[key,req.body?.[key]===undefined?before[key]:retentionDays(req.body[key])]));
    if(LOG_RETENTION_KEYS.some((key)=>next[key]==null))return res.status(400).json({error:`Enter whole numbers of days from 0 (off) to ${AUDIT_PURGE_MAX_DAYS}.`});
    const {auditDays,activityDays}=next;
    await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,
      [LOG_RETENTION_SETTING_KEY,JSON.stringify({...next,updatedBy:String(req.session?.login||'')})]);
    // A changed setting applies at the next check today, not tomorrow.
    await pool.query("DELETE FROM app_metadata WHERE key='log_retention_last_run'");
    req.audit={eventType:'Configuration',module:'Audit Trail',action:'Update automatic log clean-up',targetType:'Log retention',
      targetReference:LOG_RETENTION_KEYS.map((key)=>`${LOG_RETENTION_LABELS[key]} ${next[key]?`${next[key]} days`:'off'}`).join(' · '),
      changedFields:LOG_RETENTION_KEYS.filter((key)=>before[key]!==next[key]).map((key)=>({field:`${LOG_RETENTION_LABELS[key]} days kept`,before:String(before[key]),after:String(next[key])}))};
    res.set('Cache-Control','no-store');
    res.json(await storedLogRetention());
  }catch(error){next(error)}
});

// Admin > Database > Retention rules: run the automatic clean-up now instead of
// waiting for the next five-minute check.
app.post('/api/log-retention/run',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    await pool.query("DELETE FROM app_metadata WHERE key='log_retention_last_run'");
    const result=await runLogRetention();
    // Written directly: the audit middleware only keeps routes it knows as
    // administration, and this one is new.
    req.audit=false;
    await appendAuditEvent(req,{eventType:'Administration',module:'Database',action:'Run automatic clean-up now',targetType:'Log retention',
      targetReference:result?.skipped?`Skipped: ${result.reason}`:'Clean-up completed',
      changedFields:Object.entries(result||{}).filter(([key,value])=>/Deleted$|Cleared$/.test(key)&&value).map(([key,value])=>({field:key,before:'',after:String(value)})),
      statusCode:200});
    res.set('Cache-Control','no-store');
    res.json({result,retention:await storedLogRetention()});
  }catch(error){next(error)}
});

// Admin > Database > Purge data. GET lists what can be purged with the storage
// each part takes and, when a window is given, how many rows it would remove.
// Only logs, delivery history, notifications and old photos/audio are listed;
// business records can never be purged here.
async function housekeepingOverview(cutoff){
  const {rows:sizes}=await pool.query(`SELECT relname AS table,pg_total_relation_size(c.oid)::bigint AS bytes
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname=current_schema() AND c.relkind='r' AND relname=ANY($1)`,
    [[...new Set(HOUSEKEEPING_CATEGORIES.flatMap((category)=>category.tables))]]);
  const bytesFor=(tables)=>tables.reduce((sum,table)=>sum+Number(sizes.find((row)=>row.table===table)?.bytes||0),0);
  const retention=await storedLogRetention();
  const categories=[];
  for(const category of HOUSEKEEPING_CATEGORIES){
    const matching=cutoff?Number((await pool.query(category.count,[cutoff.toISOString()])).rows[0]?.count||0):null;
    categories.push({key:category.key,label:category.label,description:category.description,retentionKey:category.retentionKey,
      keepDays:retention[category.retentionKey],bytes:bytesFor(category.tables),size:formatBytes(bytesFor(category.tables)),matching});
  }
  const {rows:[database]}=await pool.query('SELECT pg_database_size(current_database())::bigint AS bytes');
  return {categories,databaseSize:formatBytes(Number(database?.bytes||0)),retention};
}
app.get('/api/data-housekeeping',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const hasWindow=req.query.olderThanDays!==undefined||req.query.upToDate!==undefined;
    const window=hasWindow?housekeepingCutoff(req.query):null;
    if(window?.error)return res.status(400).json({error:window.error});
    res.set('Cache-Control','no-store');
    res.json({...await housekeepingOverview(window?.cutoff),cutoff:window?.cutoff?.toISOString()||null,window:window?.label||''});
  }catch(error){next(error)}
});
app.post('/api/data-housekeeping/purge',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const body=req.body||{};
    const invalid=purgeRequestError(body);
    if(invalid)return res.status(400).json({error:invalid});
    const category=housekeepingCategory(body.category);
    const {error,cutoff,label,fields}=housekeepingCutoff({olderThanDays:body.olderThanDays,upToDate:body.upToDate},category.label);
    if(error)return res.status(400).json({error});
    const client=await pool.connect();
    let removed=0;
    try{
      await client.query('BEGIN');
      for(const statement of category.purge)removed+=Number((await client.query(statement,[cutoff.toISOString()])).rowCount||0);
      await client.query('COMMIT');
    }catch(purgeError){await client.query('ROLLBACK').catch(()=>{});throw purgeError}
    finally{client.release()}
    const reason=String(body.reason).trim().slice(0,500);
    // Written after the delete so an Audit Trail purge keeps its own entry.
    req.audit=false;
    await appendAuditEvent(req,{
      eventType:'Administration',module:'Database',action:'Purge data',targetType:category.label,targetReference:label,
      reason:`${reason} — ${category.key==='media'?'cleared photos and audio on':'removed'} ${removed} record(s) before ${formatDisplayDateTime(cutoff)}`,
      changedFields:[{field:'Data',before:'',after:category.label},...fields,{field:'Records affected',before:'',after:String(removed)}],
      statusCode:200});
    res.set('Cache-Control','no-store');
    res.json({category:category.key,removed,cutoff:cutoff.toISOString(),...await housekeepingOverview(null)});
  }catch(error){next(error)}
});

// Admin > Database > Storage management: where the space goes. Read-only; the
// page links to Purge data and Retention rules to free space.
async function backupDiskUsage(){
  // The backup folder may not exist yet; its nearest existing parent is on the same disk.
  for(let folder=backupStorageRoot;;folder=path.dirname(folder)){
    try{const stats=await fs.statfs(folder);return {totalBytes:Number(stats.blocks)*Number(stats.bsize),freeBytes:Number(stats.bavail)*Number(stats.bsize)};}
    catch{if(path.dirname(folder)===folder)return {totalBytes:0,freeBytes:0};}
  }
}
app.get('/api/storage-overview',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const [{rows:[database]},{rows:tables},{rows:[media]},{rows:[announcementImages]},{rows:[backups]},{settings:backupSettings},disk]=await Promise.all([
      pool.query('SELECT pg_database_size(current_database())::bigint AS bytes'),
      pool.query(`SELECT c.relname AS name,pg_total_relation_size(c.oid)::bigint AS total,pg_relation_size(c.oid)::bigint AS data,
          pg_indexes_size(c.oid)::bigint AS indexes,COALESCE(s.n_live_tup,0)::bigint AS live,COALESCE(s.n_dead_tup,0)::bigint AS dead,
          GREATEST(c.reltuples,0)::bigint AS estimate,
          GREATEST(s.last_vacuum,s.last_autovacuum) AS vacuumed
        FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_stat_user_tables s ON s.relid=c.oid
        WHERE n.nspname=current_schema() AND c.relkind='r' ORDER BY 2 DESC`),
      pool.query(`SELECT
          COALESCE(SUM(octet_length(complaint_audio)+octet_length(complaint_media::text)+octet_length(maintenance_audio)+octet_length(first_trip_card_image)),0)::bigint AS total,
          COALESCE(SUM(octet_length(complaint_audio)+octet_length(complaint_media::text)+octet_length(maintenance_audio)+octet_length(first_trip_card_image)) FILTER (WHERE verified_at IS NOT NULL),0)::bigint AS verified,
          COUNT(*) FILTER (WHERE complaint_audio<>'' OR complaint_media<>'[]'::jsonb OR maintenance_audio<>'' OR first_trip_card_image<>'')::int AS requests,
          COUNT(*) FILTER (WHERE verified_at IS NOT NULL AND (complaint_audio<>'' OR complaint_media<>'[]'::jsonb OR maintenance_audio<>'' OR first_trip_card_image<>''))::int AS "verifiedRequests"
        FROM maintenance_requests`),
      pool.query("SELECT COALESCE(SUM(octet_length(image_data)),0)::bigint AS bytes,COUNT(*) FILTER (WHERE image_data<>'')::int AS count FROM announcements"),
      pool.query(`SELECT COUNT(*)::int AS count,COALESCE(SUM(size_bytes),0)::bigint AS bytes,MAX(completed_at) AS latest
        FROM backup_runs WHERE status='Completed' AND storage_path<>''`),
      readBackupSettings(),
      backupDiskUsage(),
    ]);
    const databaseBytes=Number(database?.bytes||0);
    const retention=await storedLogRetention();
    res.set('Cache-Control','no-store');
    res.json({
      checkedAt:new Date().toISOString(),
      database:{bytes:databaseBytes,size:formatBytes(databaseBytes),tableCount:tables.length},
      tables:tables.map((table)=>({name:table.name,label:tableLabel(table.name),bytes:Number(table.total),size:formatBytes(table.total),
        dataSize:formatBytes(table.data),indexSize:formatBytes(table.indexes),rows:Math.max(Number(table.estimate),Number(table.live)),deadPercent:deadRowShare(table.live,table.dead),
        share:sharePercent(table.total,databaseBytes),purgeable:PURGEABLE_TABLES.has(table.name),vacuumedAt:table.vacuumed||null})),
      media:{bytes:Number(media.total),size:formatBytes(media.total),requests:media.requests,
        verifiedBytes:Number(media.verified),verifiedSize:formatBytes(media.verified),verifiedRequests:media.verifiedRequests,
        mediaDays:retention.mediaDays,
        announcementBytes:Number(announcementImages.bytes),announcementSize:formatBytes(announcementImages.bytes),announcementImages:announcementImages.count},
      backups:{count:backups.count,bytes:Number(backups.bytes),size:formatBytes(backups.bytes),latestAt:backups.latest||null,
        maxBackups:backupSettings.maxBackups,retentionDays:backupSettings.retentionDays},
      disk:{...diskState(disk.totalBytes,disk.freeBytes),total:disk.totalBytes?formatBytes(disk.totalBytes):'',free:disk.totalBytes?formatBytes(disk.freeBytes):''},
    });
  }catch(error){next(error)}
});

// The preferred language chosen at sign-in is remembered on the user record so
// speech input and complaint translation follow it on every device.
app.post('/api/preferred-language',requireSession,async(req,res,next)=>{
  try{
    const language=normalizeLanguage(req.body?.preferredLanguage);
    const secondary=normalizeLanguage(req.body?.secondaryLanguage);
    if(!language)return res.status(400).json({error:'Choose a supported language as Language 1.'});
    if(secondary&&secondary===language)return res.status(400).json({error:'Language 2 must differ from Language 1.'});
    const login=String(req.session.login||'').trim().toLowerCase();
    const name=String(req.session.name||'').trim().toLowerCase();
    const {rows}=await pool.query(`SELECT id,record_data FROM master_records
      WHERE master_name='Users & employees' AND (
        ($1 <> '' AND lower(trim(record_data->>'login'))=$1) OR
        ($2 <> '' AND lower(trim(record_data->>'employee'))=$2)
      ) ORDER BY CASE WHEN lower(trim(record_data->>'login'))=$1 THEN 0 ELSE 1 END,created_at DESC LIMIT 1`,[login,name]);
    const row=rows[0];
    if(row&&(normalizeLanguage(row.record_data?.preferredLanguage)!==language||normalizeLanguage(row.record_data?.secondaryLanguage)!==secondary)){
      await pool.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify({...row.record_data,preferredLanguage:language,secondaryLanguage:secondary}),row.id]);
    }
    res.json({preferredLanguage:language,secondaryLanguage:secondary,saved:Boolean(row)});
  }catch(error){next(error)}
});

// Written complaints are translated into the reader's preferred language; the
// original text and audio stay untouched. Results are cached per text/language.
const translatorPromise=translatorFromEnvironment();
app.post('/api/translate',requireSession,async(req,res,next)=>{
  try{
    const text=String(req.body?.text||'').trim();
    const from=normalizeLanguage(req.body?.from),to=normalizeLanguage(req.body?.to);
    if(!text)return res.status(400).json({error:'Text to translate is required.'});
    if(text.length>MAX_TRANSLATION_CHARS)return res.status(400).json({error:`Text longer than ${MAX_TRANSLATION_CHARS} characters cannot be translated.`});
    if(!from||!to)return res.status(400).json({error:'Choose supported source and target languages.'});
    if(from===to)return res.json({text,from,to,translated:false,configured:true});
    const translator=await translatorPromise;
    if(!translator.configured)return res.json({text,from,to,translated:false,configured:false});
    const cacheKey=translationCacheKey(text,from,to);
    const cached=await pool.query('SELECT translated_text FROM text_translations WHERE cache_key=$1',[cacheKey]);
    if(cached.rows.length)return res.json({text:cached.rows[0].translated_text,from,to,translated:true,configured:true,cached:true});
    const result=await translator.translate({text,from,to});
    if(result.translated)await pool.query(`INSERT INTO text_translations (cache_key,source_language,target_language,source_text,translated_text)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (cache_key) DO NOTHING`,[cacheKey,from,to,text,result.text]);
    res.json({text:result.text,from,to,translated:result.translated,configured:true,cached:false});
  }catch(error){
    if(error?.status&&error.status<500)return res.status(error.status).json({error:error.message});
    console.error('Translation failed:',error.message);
    res.status(502).json({error:'The translation service is unavailable right now. The original text is shown instead.'});
  }
});

app.post('/api/user-activity',requireSession,async(req,res,next)=>{
  try{
    const moduleName=auditClean(req.body?.module||'Application',120);
    const action=auditClean(req.body?.action||'Use application',160);
    const targetReference=auditClean(req.body?.targetReference||'',160);
    const reason=auditClean(req.body?.reason||'',500);
    await appendAuditEvent(req,{eventType:'Activity',module:moduleName,action,targetType:'Application view',targetReference,reason,changedFields:[]});
    req.audit=false;
    res.status(204).end();
  }catch(error){next(error)}
});

app.post('/api/exports/pdf',requireSession,async(req,res,next)=>{
  try{
    // A bundled export uses one compact report plus a complete detail appendix.
    // Keep a small section ceiling so a print request cannot become unbounded.
    const maxReportSections=6;
    const title=String(req.body?.title||'Caliber Pulse report').replace(/\s+/g,' ').trim().slice(0,2000)||'Caliber Pulse report';
    // The "Generate report" line of the Audit Trail names the report (7 Dec 2026); it had no name.
    req.audit={targetType:'Report',targetReference:title.slice(0,160)};
    let reportCharacters=0;
    const pageSize=String(req.body?.pageSize||'').trim().toUpperCase()==='A4'?'A4':'A3';
    // Text size chosen in Smart Print (6 Dec 2026): normal, big or extra; anything else is normal.
    const fontScale=({big:1.25,extra:1.5})[String(req.body?.font??'').trim().toLowerCase()]||1;
    let reportRows=0;
    const cleanTable=(input={},index=0)=>{
      const requestedColumns=Array.isArray(input?.columns)?input.columns:[];
      const requestedRows=Array.isArray(input?.rows)?input.rows:[];
      // Shared tables already send their Sr. No. column; it does not count against the data-column limit.
      const dataColumnCount=requestedColumns.length-(String(requestedColumns[0]?.label??'').trim()==='Sr. No.'?1:0);
      if(dataColumnCount<1||dataColumnCount>48){const error=new Error('Select between 1 and 48 report columns.');error.status=400;throw error;}
      reportRows+=requestedRows.length;
      if(reportRows>5000){const error=new Error('This report has too many rows to export at once. Apply a filter and try again.');error.status=413;throw error;}
      const columns=requestedColumns.map((column,columnIndex)=>({...(['error','corrected'].includes(column?.tone)?{tone:column.tone}:{}),label:String(column?.label||`Column ${columnIndex+1}`).replace(/\s+/g,' ').trim().slice(0,100)||`Column ${columnIndex+1}`}));
      const rows=[];
      for(const row of requestedRows){
        const cells=columns.map((_,columnIndex)=>Array.isArray(row)?String(row[columnIndex]??'').replace(/\s+/g,' ').trim():'—');
        if(cells.some((cell)=>cell.length>10000)){const error=new Error('A report field exceeds the 10,000-character PDF limit. Export as Excel to preserve the complete text.');error.status=413;throw error;}
        reportCharacters+=cells.reduce((total,cell)=>total+cell.length,0);
        if(reportCharacters>1000000){const error=new Error('This PDF report contains too much text. Apply a filter or export as Excel to preserve all details.');error.status=413;throw error;}
        rows.push(cells);
      }
      const highlights=(Array.isArray(input?.highlights)?input.highlights:[]).map(Number).filter((rowIndex)=>Number.isInteger(rowIndex)&&rowIndex>=0&&rowIndex<rows.length);
      return {title:String(input?.title||`Report ${index+1}`).replace(/\s+/g,' ').trim().slice(0,200)||`Report ${index+1}`,columns,rows,highlights};
    };
    const requestedTables=Array.isArray(req.body?.tables)?req.body.tables:null;
    if(requestedTables?.length>maxReportSections)return res.status(400).json({error:`Select no more than ${maxReportSections} report sections.`});
    let pdf;
    if(requestedTables?.length){
      const tables=requestedTables.map(cleanTable);
      pdf=await buildTableBundlePdf({title,tables,pageSize,fontScale});
    }else{
      const {columns,rows,highlights}=cleanTable({title,columns:req.body?.columns,rows:req.body?.rows,highlights:req.body?.highlights});
      pdf=await buildTableExportPdf({title,columns,rows,highlights,pageSize,fontScale});
    }
    res.set('Cache-Control','no-store');
    res.type('application/pdf');
    res.attachment(reportFilename('Report',title,new Date().toISOString().slice(0,10)));
    res.send(pdf);
  }catch(error){if(error?.status)return res.status(error.status).json({error:error.message});next(error)}
});

app.get('/api/reports/director/timing',requireSuper,(_req,res)=>{
  const window=directorReportWindow(new Date());
  res.json({level:'Director',schedule:'Daily 07:00:00 PM IST',nextSlotKey:window.slotKey,nextWindowEnd:window.end.toISOString(),reportCount:13});
});

// Report links ask for the sign-in (owner, 7 Dec 2026: "SIGN-IN"; shared/report-link.mjs). Until that day this address
// handed the stored file to whoever held the link, with no session and no line in the Audit Trail. Now the address a
// message carries hands out nothing and reads no stored report: it only opens the app at /?report=<code>. The app asks
// for the Pulse-II sign-in as for every page and then asks for the file at /api/reports/links/<code>/download below.
// Links sent before that day take the same way, so they ask for the sign-in too.
app.get(['/reports/published/:id','/r/:id'],(req,res)=>{
  const id=reportLinkId(req.params.id);
  if(!id)return res.status(404).send('Report not found');
  res.set('Cache-Control','no-store');
  res.redirect(302,reportLinkPage(id));
});

// The one address that hands out a stored report file. requireSession: no session, no file. Then who may open which file
// (mayOpenReportLink): the Audit Trail and User Activity workbooks only an MIS administrator, the fleet and ticket reports
// a login with the Reports menu. The bytes are read only after that, and never cached. Every opening and every refused
// try is a line in the Audit Trail (who, which file, the outcome); nothing of the file's content is kept there.
// The MIS login list lets every signed-in MIS login ask here and this handler is the one place that decides, so that a
// refused try is written with the login's name and the file's name. Do not move the rule into the list.
// Nothing stored is changed here: a link past its days is refused, its file stays as it is.
app.get('/api/reports/links/:id/download',requireSession,async(req,res,next)=>{
  try{
    const id=reportLinkId(req.params.id);
    // Only this address exactly as it is written. The server matches an address whatever its letter case, and with a
    // slash at its end, but the Audit Trail and the cookie session know only /api/ as written: a file opened by another
    // spelling (/API/reports/…) would leave no line. Another spelling is not this address: nothing is opened by it.
    if(!id||req.path!==reportLinkDownload(id))return res.status(404).json({error:REPORT_LINK_WORDS.unknown});
    const {rows}=await pool.query(`SELECT p.id::text AS id,p.filename,p.content_type AS "contentType",p.expires_at>NOW() AS live,
        COALESCE(p.short_code,'')<>'' AND EXISTS(SELECT 1 FROM audit_log_export_runs r WHERE r.audit_report_short_code=p.short_code OR r.user_activity_report_short_code=p.short_code) AS "auditExport"
      FROM published_reports p WHERE p.id::text=$1 OR p.short_code=$1 ORDER BY p.created_at DESC LIMIT 1`,[id]);
    const file=rows[0];
    if(!file)return res.status(404).json({error:REPORT_LINK_WORDS.unknown});
    const filename=reportLinkFileName(file.filename),kind=reportLinkKind(file.filename,{auditExport:file.auditExport===true});
    req.audit={eventType:'Report',module:'Report links',action:'Open a report link',targetType:'Report file',targetReference:filename,changedFields:[]};
    if(!mayOpenReportLink(req.session,kind))return res.status(403).json({error:reportLinkRefusal(kind)});
    if(file.live!==true)return res.status(410).json({error:REPORT_LINK_WORDS.expired});
    const stored=await pool.query(`SELECT file_data FROM published_reports WHERE id::text=$1`,[file.id]);
    if(!stored.rows.length)return res.status(404).json({error:REPORT_LINK_WORDS.unknown});
    res.set('Cache-Control','private, no-store');
    res.set('X-Content-Type-Options','nosniff');
    res.set('Content-Type',file.contentType||'application/octet-stream');
    res.set('Content-Disposition',`attachment; filename="${filename}"`);
    res.send(stored.rows[0].file_data);
  }catch(error){next(error)}
});

function privilegeForUser(rows, identifiers){
  let privilege={};
  for(const row of rows){
    const record=row.record_data||{};
    const username=String(record.username||'').trim().toLowerCase();
    if(username&&identifiers.has(username))privilege=mergePrivilegeRecords(privilege,record);
  }
  return privilege;
}

function loginPayload({token,profile,employee,login}){
  return {
    token,
    role:profile.sessionRole,
    name:employee.employee,
    login,
    userType:profile.userType,
    assignedRole:profile.assignedRole,
    permissions:profile.permissions,
    preferredLanguage:normalizeLanguage(employee.preferredLanguage)||'en',
    secondaryLanguage:normalizeLanguage(employee.secondaryLanguage)||'',
  };
}


async function auditAdminLockIncidents(client=pool){
  if(ADMIN_LOCK_POLICY_PAUSED)return;
  await client.query(`INSERT INTO admin_lock_incidents (ticket_reference,ticket_created_at)
    SELECT reference,created_at FROM crm_tickets
    WHERE created_at >= $1::timestamptz AND created_at <= NOW()-INTERVAL '72 hours'
      AND lower(status) NOT IN ('resolved','closed')
    ON CONFLICT (ticket_reference) DO NOTHING`,[ADMIN_LOCK_TICKET_CUTOFF]);
}

async function activeAdminLockIncidents(client=pool){
  if(ADMIN_LOCK_POLICY_PAUSED)return [];
  await auditAdminLockIncidents(client);
  const {rows}=await client.query(`SELECT ticket_reference AS "ticketReference",ticket_created_at AS "ticketCreatedAt",locked_at AS "lockedAt"
    FROM admin_lock_incidents WHERE unlocked_at IS NULL ORDER BY locked_at DESC`);
  return rows;
}

function requireTrueSuperAdmin(req,res,next){
  if(req.session?.role==='super'&&isTrueSuperAdmin(req.session.permissions))return next();
  return res.status(403).json({error:'Only a Super Admin can perform this action.'});
}

function requireWhatsAppAdministrator(req,res,next){
  if(req.session?.role==='super'&&req.session?.permissions?.adminLevel!=='Manager')return next();
  return res.status(403).json({error:'Only an Admin or Super Admin can change Meta WhatsApp settings.'});
}

function requireAdministrator(req,res,next){
  if(isSessionViewOnlyUser(req.session)&&req.method!=='GET'&&/^\/api\/(?:user-sessions|user-login-history|announcements|remote-assistance)(?:\/|$)/.test(req.path||''))
    return res.status(403).json({error:'Your User Sessions access is view only.'});
  const adminLevel=String(req.session?.permissions?.adminLevel||'').trim().toLowerCase();
  if(req.session?.role==='super'&&['admin','super admin'].includes(adminLevel))return next();
  return res.status(403).json({error:'Only an Admin or Super Admin can use this administration feature.'});
}

const REMOTE_ASSISTANCE_LIVE_STATUSES=['Pending','Approved','Active'];
const REMOTE_ASSISTANCE_DURATIONS=new Set([5,10,15]);

function validRemoteAssistanceId(value){
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value||''));
}

async function expireRemoteAssistanceSessions(){
  const {rows}=await pool.query(`UPDATE remote_assistance_sessions
    SET status='Expired',ended_at=COALESCE(ended_at,NOW())
    WHERE status=ANY($1::text[]) AND expires_at<=NOW()
    RETURNING id`,[REMOTE_ASSISTANCE_LIVE_STATUSES]);
  if(rows.length){
    const ids=rows.map(row=>row.id);
    await Promise.all([
      pool.query('DELETE FROM remote_assistance_event_batches WHERE assistance_id=ANY($1::uuid[])',[ids]),
      pool.query('DELETE FROM remote_assistance_commands WHERE assistance_id=ANY($1::uuid[])',[ids]),
    ]);
  }
  return rows.length;
}
// Polled routes (every signed-in screen's check, the viewer's event poll) call this one: the
// expiry update then runs at most once every 30 s for all of them together, and the cleanup
// timer runs it every minute anyway. Their reads skip expired rows by expires_at themselves.
const REMOTE_ASSISTANCE_EXPIRY_THROTTLE_MS=30_000;
let remoteAssistanceExpiryRanAt=0;
let remoteAssistanceExpiryPending=null;
function expireRemoteAssistanceSessionsThrottled(now=Date.now()){
  if(remoteAssistanceExpiryPending)return remoteAssistanceExpiryPending;
  if(now-remoteAssistanceExpiryRanAt<REMOTE_ASSISTANCE_EXPIRY_THROTTLE_MS)return Promise.resolve(0);
  remoteAssistanceExpiryRanAt=now;
  remoteAssistanceExpiryPending=expireRemoteAssistanceSessions().finally(()=>{remoteAssistanceExpiryPending=null;});
  return remoteAssistanceExpiryPending;
}

function remoteAssistancePayload(row){
  if(!row)return null;
  return {
    id:row.id,
    status:row.status,
    accessLevel:row.accessLevel,
    reason:row.reason,
    durationMinutes:Number(row.durationMinutes||15),
    requesterLogin:row.requesterLogin,
    requesterName:row.requesterName,
    targetLogin:row.targetLogin,
    targetName:row.targetName,
    requestedAt:row.requestedAt,
    respondedAt:row.respondedAt,
    startedAt:row.startedAt,
    expiresAt:row.expiresAt,
  };
}

function backupFolder(settings=DEFAULT_BACKUP_SETTINGS){
  const folder=path.resolve(backupStorageRoot,normalizeBackupSettings(settings).storageFolder);
  const rootPrefix=`${backupStorageRoot}${path.sep}`;
  if(folder!==backupStorageRoot&&!folder.startsWith(rootPrefix))throw Object.assign(new Error('The backup folder must stay inside protected backup storage.'),{status:400});
  return folder;
}

async function readBackupSettings(){
  const {rows}=await pool.query('SELECT setting_value,updated_at FROM app_settings WHERE setting_key=$1',[BACKUP_SETTING_KEY]);
  return {
    settings:normalizeBackupSettings(rows[0]?.setting_value||DEFAULT_BACKUP_SETTINGS),
    updatedAt:rows[0]?.updated_at||null,
  };
}

async function sha256File(filePath){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(filePath))hash.update(chunk);
  return hash.digest('hex');
}

async function inspectBackupFile(filePath){
  let header=null;
  let footer=null;
  let currentTable='';
  const actualCounts={};
  for await(const record of readBackupRecords(filePath)){
    if(record.type==='header'){
      if(header)throw new Error('The backup contains more than one header.');
      if(record.format!==BACKUP_FORMAT)throw new Error('This is not a supported Caliber Pulse backup file.');
      header=record;
    }else if(record.type==='table'){
      if(!header)throw new Error('The backup file does not begin with a valid header.');
      currentTable=String(record.name||'');
      if(!currentTable)throw new Error('A backup table has no name.');
      actualCounts[currentTable]=0;
    }else if(record.type==='row'){
      if(!currentTable)throw new Error('A backup row appears outside a table.');
      actualCounts[currentTable]=(actualCounts[currentTable]||0)+1;
    }else if(record.type==='table-end'){
      if(String(record.name||'')!==currentTable)throw new Error('A backup table is incomplete.');
      if(Number(record.rowCount)!==actualCounts[currentTable])throw new Error(`Row count mismatch for ${currentTable}.`);
      currentTable='';
    }else if(record.type==='footer')footer=record;
  }
  if(!header)throw new Error('The backup file has no valid header.');
  if(currentTable||!footer)throw new Error('The backup file is incomplete and cannot be restored.');
  for(const [table,count] of Object.entries(footer.tables||{})){
    if(Number(count)!==Number(actualCounts[table]||0))throw new Error(`Footer row count mismatch for ${table}.`);
  }
  return {
    format:header.format,
    version:Number(header.version||1),
    createdAt:header.createdAt||null,
    serverVersion:header.serverVersion||'',
    tables:actualCounts,
    tableCount:Object.keys(actualCounts).length,
    totalRows:Object.values(actualCounts).reduce((total,count)=>total+Number(count||0),0),
  };
}

async function prunePendingBackupImports(now=Date.now()){
  for(const [token,pending] of pendingBackupImports){
    if(pending.expiresAt>=now)continue;
    pendingBackupImports.delete(token);
    await fs.rm(pending.filePath,{force:true}).catch(()=>{});
  }
}

async function createStoredBackup({triggerType='Manual',actor={},scheduleSlot=null,folderOverride='',fileNameOverride=''}={}){
  const {settings}=await readBackupSettings();
  const destination=folderOverride?path.resolve(folderOverride):backupFolder(settings);
  const rootPrefix=`${backupStorageRoot}${path.sep}`;
  if(destination!==backupStorageRoot&&!destination.startsWith(rootPrefix))throw Object.assign(new Error('The backup destination is outside protected backup storage.'),{status:400});
  await fs.mkdir(destination,{recursive:true});
  const fileName=fileNameOverride||backupFileName(new Date(),{prefix:'Caliber Pulse-Full-Backup'});
  const filePath=path.join(destination,fileName);
  const insert=await pool.query(`INSERT INTO backup_runs
    (file_name,status,trigger_type,schedule_slot,storage_path,created_by_login,created_by_name,expires_at)
    VALUES ($1,'Running',$2,$3,$4,$5,$6,NOW()+($7::text||' days')::interval)
    ON CONFLICT (schedule_slot) WHERE schedule_slot IS NOT NULL DO UPDATE SET
      file_name=EXCLUDED.file_name,status='Running',storage_path=EXCLUDED.storage_path,
      created_by_login=EXCLUDED.created_by_login,created_by_name=EXCLUDED.created_by_name,
      expires_at=EXCLUDED.expires_at,attempts=backup_runs.attempts+1,error_message='',started_at=NOW(),completed_at=NULL
    WHERE backup_runs.status='Failed'
    RETURNING id`,[
      fileName,triggerType,scheduleSlot,filePath,String(actor.login||''),String(actor.name||triggerType),String(settings.retentionDays)
    ]);
  if(!insert.rowCount)return {skipped:true,reason:'This scheduled backup has already completed.'};
  const id=insert.rows[0].id;
  const client=await pool.connect();
  let locked=false;
  try{
    const {rows:locks}=await client.query("SELECT pg_try_advisory_lock(hashtext('bdms_backup_operation')) AS locked");
    locked=Boolean(locks[0]?.locked);
    if(!locked)throw Object.assign(new Error('Another backup or restore is already running. Try again after it completes.'),{status:409});
    const result=await withoutRowSecurityRequest(()=>exportDatabase({client,output:filePath}));
    const stat=await fs.stat(filePath);
    const checksum=await sha256File(filePath);
    await pool.query(`UPDATE backup_runs SET status='Completed',size_bytes=$1,checksum=$2,table_counts=$3::jsonb,completed_at=NOW(),error_message=''
      WHERE id=$4`,[stat.size,checksum,JSON.stringify(result.tables),id]);
    return {id,fileName,filePath,sizeBytes:stat.size,checksum,tableCounts:result.tables,status:'Completed'};
  }catch(error){
    await fs.rm(filePath,{force:true}).catch(()=>{});
    await pool.query(`UPDATE backup_runs SET status='Failed',error_message=$1,completed_at=NOW() WHERE id=$2`,[String(error?.message||'Backup failed').slice(0,500),id]).catch(()=>{});
    throw error;
  }finally{
    if(locked)await client.query("SELECT pg_advisory_unlock(hashtext('bdms_backup_operation'))").catch(()=>{});
    client.release();
  }
}

async function pruneStoredBackups(){
  if(!CONTENT_DELETION_POLICY.automaticPurges)return;
  const {settings}=await readBackupSettings();
  const {rows}=await pool.query(`SELECT id,storage_path FROM backup_runs
    WHERE storage_path<>'' AND trigger_type<>'Manual export' AND status='Completed'
    ORDER BY completed_at DESC NULLS LAST,started_at DESC`);
  const expired=rows.slice(settings.maxBackups);
  const rootPrefix=`${backupStorageRoot}${path.sep}`;
  for(const row of expired){
    const target=path.resolve(row.storage_path);
    if(target.startsWith(rootPrefix))await fs.rm(target,{force:true}).catch(()=>{});
    await pool.query("UPDATE backup_runs SET status='Expired',storage_path='' WHERE id=$1",[row.id]);
  }
  const {rows:dated}=await pool.query(`SELECT id,storage_path FROM backup_runs
    WHERE storage_path<>'' AND expires_at<NOW()`);
  for(const row of dated){
    const target=path.resolve(row.storage_path);
    if(target.startsWith(rootPrefix))await fs.rm(target,{force:true}).catch(()=>{});
    await pool.query("UPDATE backup_runs SET status='Expired',storage_path='' WHERE id=$1",[row.id]);
  }
}

let scheduledBackupRunning=false;
async function runScheduledBackup(now=new Date()){
  if(scheduledBackupRunning||!databaseReady)return {skipped:true,reason:'Backup service is busy.'};
  scheduledBackupRunning=true;
  try{
    const {settings}=await readBackupSettings();
    if(!scheduledBackupDue(settings,now))return {skipped:true,reason:'No backup is due.'};
    const slot=indiaBackupSlot(now);
    const result=await createStoredBackup({triggerType:'Scheduled',scheduleSlot:slot.slotKey,actor:{name:'Automatic schedule'}});
    if(!result.skipped)await pruneStoredBackups();
    if(!result.skipped)await appendScheduledBackupAudit({targetReference:result.fileName,reason:`Completed ${result.sizeBytes} bytes; SHA-256 ${result.checksum}`});
    return result;
  }catch(error){
    const safe=auditSafeError(error);
    await appendScheduledBackupAudit({outcome:'Failed',reason:safe.message,errorCode:safe.code});
    throw error;
  }finally{scheduledBackupRunning=false}
}

app.post('/api/logout',requireSession,async(req,res,next)=>{
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    req.audit={eventType:'Security',module:'Authentication',action:'Logout',targetType:'User account',targetReference:req.session.login||req.session.name,changedFields:[]};
    if(req.session.permissions?.separateMisCredentials)await misCredentialClient.revokeSession(token);
    await pool.query('DELETE FROM auth_sessions WHERE token=$1',[token]);
    res.status(204).end();
  }catch(error){next(error)}
});

installTenderIdentity(app,pool);

app.post('/api/login',async(req,res,next)=>{
  try{
    const username=String(req.body?.username||'').trim().toLowerCase();
    const password=String(req.body?.password||'');
    if(!username||!password)return res.status(400).json({error:'User name and password are required.'});
    // Fetch only records that can match this sign-in. The two expressions have
    // partial indexes created during startup, so concurrent logins no longer
    // scan and transfer the complete employee master through the shared pool.
    const {rows:loginRows}=await pool.query(`SELECT id,record_data FROM master_records
      WHERE master_name='Users & employees' AND (
        lower(trim(record_data->>'login'))=$1
        OR lower(split_part(trim(record_data->>'employee'),' ',1))=$1
      )`,[username]);
    const candidates=loginRows.filter(row=>{
      const record=row.record_data;
      const passwordMatches=record.passwordHash
        ? verifyPassword(password,record.passwordHash)
        : String(record.phone||'').trim()===password;
      return passwordMatches&&userLoginCandidates(record).includes(username);
    });
    const exactLoginCandidates=candidates.filter(row=>String(row.record_data.login||'').trim().toLowerCase()===username);
    const matchingRows=exactLoginCandidates.length?exactLoginCandidates:candidates;
    if(!matchingRows.length)return res.status(401).json({error:'Invalid employee first name or password.'});
    if(matchingRows.length>1)return res.status(409).json({error:'More than one account uses this login. A Super User must assign a unique Login name in Users & employees.'});
    const employeeRow=matchingRows[0];
    const employee=employeeRow.record_data;
    const login=String(employee.login||userLoginCandidates(employee)[0]||username).trim();
    const identifiers=new Set([...userLoginCandidates(employee),login.toLowerCase(),username]);
    const {rows:privilegeRows}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Privilege'`);
    const fleetRoles=assignedUserRoles(employee).filter(role=>!['Account User','Tender User'].includes(role));
    const desktopAccount=String(employee.userType||'').toLowerCase().includes('super');
    if(req.body.portal==='accounts'&&!hasAccountRole(employee))return res.status(403).json({error:'This ID is not assigned to Accounts. Select Fleet operations.'});
    if(req.body.portal!=='accounts'&&!desktopAccount&&fleetRoles.length>1&&!req.body.selectedRole)return res.json({requiresRoleSelection:true,roles:fleetRoles});
    if(req.body.portal!=='accounts'&&req.body.selectedRole&&!fleetRoles.includes(req.body.selectedRole))return res.status(403).json({error:'This workspace is not assigned to your ID.'});
    const profile=resolveMobileAccess({user:employee,privilege:privilegeForUser(privilegeRows,identifiers),portal:req.body.portal,selectedRole:req.body.selectedRole});
    req.audit={
      actorLogin:login,
      actorName:employee.employee,
      actorRole:profile.permissions?.adminLevel||profile.assignedRole||profile.userType,
      eventType:'Security',
      module:'Authentication',
      action:profile.sessionRole==='super'?'Administrator login':'User login',
      targetType:'User account',
      targetReference:login,
      changedFields:[],
    };
    if(req.body.portal==='accounts'&&(profile.userType!=='Account User'||!ibossAccountsAllowed({role:profile.sessionRole,userType:profile.userType,assignedRole:profile.assignedRole,permissions:profile.permissions})))return res.status(403).json({error:'This ID is not an Account User. Select Fleet operations to sign in with your fleet ID.'});
    if(req.body.portal!=='accounts'&&profile.userType==='Account User')return res.status(403).json({error:'This is an Account User ID. Select Accounts before signing in.'});
    if(!profile.userType)return res.status(403).json({error:'This account does not have an application user type. Set it to Super User or Mobile User in Users & employees.'});
    if(profile.userType==='Mobile User'&&!profile.assignedRole)return res.status(403).json({error:'This Mobile User does not have an assigned User Group. Set Production User, Maintenance User, MIS User, General User, or HR User in Users & employees.'});
    if(!ADMIN_LOCK_POLICY_PAUSED&&profile.sessionRole==='super'&&isLockableAdmin(profile.permissions)){
      const incidents=await activeAdminLockIncidents();
      if(incidents.length)return res.status(423).json({error:`This admin account is locked because CRM ticket ${incidents[0].ticketReference} has remained open for 72 hours. Contact a Super Admin.`});
    }
    if(employee.mustChangePassword===true){
      req.audit.reason='Initial password change required';
      const changeToken=randomUUID();
      await pool.query(`INSERT INTO password_change_sessions
        (token,master_record_id,role,employee_name,login_name,user_type,assigned_role,permissions)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[
          changeToken,employeeRow.id,profile.sessionRole,employee.employee,login,profile.userType,profile.assignedRole,JSON.stringify(profile.permissions)
        ]);
      return res.json({requiresPasswordChange:true,changeToken,name:employee.employee});
    }
    const token=randomUUID();
    await sessionStore.create({token,role:profile.sessionRole,name:employee.employee,login,userType:profile.userType,assignedRole:profile.assignedRole,permissions:profile.permissions});
    req.auditSessionToken=token;
    res.json(loginPayload({token,profile,employee,login}));
  }catch(error){next(error)}
});

const passwordResetRequestMessage='If the user name has a registered mobile number or connected Telegram, a 6-digit OTP has been sent by WhatsApp or Telegram.';
const passwordResetPhone=(record={})=>String(record.phone||record.phoneNo||record.phoneNumber||'').trim();
const passwordResetDeliveryError='The OTP could not be delivered to your registered WhatsApp number. Ask an administrator to check WhatsApp Integration > alert history.';
const passwordResetPausedError='WhatsApp OTP delivery is switched off in Report settings. Ask an administrator to turn on WhatsApp delivery and the "Password reset OTPs" switch.';
async function recordPasswordResetDelivery({username='',user={},phone='',status=''}){
  try{
    await pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
      ['Password reset OTP',String(username||'').slice(0,120),'',String(user.employee||user.name||user.login||username||'').slice(0,120),String(phone||'').slice(0,40),String(status||'').slice(0,300)]);
  }catch(error){console.error('Could not record password reset OTP delivery:',error.message)}
}

app.post('/api/password-reset/request',async(req,res,next)=>{
  try{
    res.set('Cache-Control','no-store');
    const username=String(req.body?.username||'').trim().toLowerCase();
    req.audit={eventType:'Security',module:'Authentication',action:'Request password reset',actorLogin:username,targetType:'User account',targetReference:username,changedFields:[]};
    if(!username)return res.status(400).json({error:'Enter your user name.'});
    const fallbackToken=randomUUID();
    const {rows:userRows}=await pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Users & employees'`);
    const loginRows=loginRecordCandidates(userRows,username);
    const exactRows=loginRows.filter(row=>String(row.record_data.login||'').trim().toLowerCase()===username);
    const candidates=exactRows.length?exactRows:loginRows;
    if(candidates.length!==1||(!passwordResetPhone(candidates[0].record_data)&&!await linkedTelegramChat(candidates[0].record_data.login))){
      await recordPasswordResetDelivery({username,user:candidates[0]?.record_data||{},
        status:candidates.length===0?'Skipped - no user with this user name':candidates.length>1?`Skipped - ${candidates.length} users match this user name`:'Skipped - phone number missing'});
      return res.status(202).json({message:passwordResetRequestMessage,resetToken:fallbackToken});
    }

    const user=candidates[0],requestedIp=String(req.ip||req.socket?.remoteAddress||'').slice(0,100);
    const {rows:limits}=await pool.query(`SELECT
      COUNT(*) FILTER (WHERE master_record_id=$1 AND created_at>NOW()-INTERVAL '1 hour')::int AS account_requests,
      COUNT(*) FILTER (WHERE requested_ip=$2 AND requested_ip<>'' AND created_at>NOW()-INTERVAL '1 hour')::int AS ip_requests
      FROM password_reset_sessions`,[user.id,requestedIp]);
    if(Number(limits[0]?.account_requests||0)>=PASSWORD_RESET_MAX_REQUESTS_PER_HOUR||Number(limits[0]?.ip_requests||0)>=20){
      await recordPasswordResetDelivery({username,user:user.record_data,phone:passwordResetPhone(user.record_data),
        status:`Skipped - rate limit (${limits[0]?.account_requests||0} requests for this account, ${limits[0]?.ip_requests||0} from ${requestedIp||'unknown IP'} in the last hour)`});
      return res.status(202).json({message:passwordResetRequestMessage,resetToken:fallbackToken});
    }

    const resetToken=randomUUID(),otp=generatePasswordResetOtp();
    await pool.query('UPDATE password_reset_sessions SET used_at=NOW() WHERE master_record_id=$1 AND used_at IS NULL',[user.id]);
    await pool.query(`INSERT INTO password_reset_sessions
      (token,master_record_id,otp_hash,requested_ip,expires_at)
      VALUES ($1,$2,$3,$4,NOW()+($5::text||' minutes')::interval)`,[
        resetToken,user.id,hashPassword(otp),requestedIp,PASSWORD_RESET_OTP_TTL_MINUTES
      ]);
    const phone=passwordResetPhone(user.record_data);
    const whatsappEnv=await metaWhatsAppRuntimeEnv();
    let status='Sent',paused=false;
    // Users who connected Telegram also get the OTP in their private bot chat
    // (never a group), so a reset still works when WhatsApp is paused.
    const telegramChat=await linkedTelegramChat(user.record_data.login);
    const telegramOtp=telegramChat?await sendTelegramText({chatId:telegramChat,purpose:'passwordResetOtp',privateChat:true,
      message:`Caliber Pulse password reset OTP: ${otp}\nIt expires in ${PASSWORD_RESET_OTP_TTL_MINUTES} minutes. Do not share this code.`})
      .then(()=>true,error=>{console.error('Password reset OTP Telegram delivery failed:',error.message);return false}):false;
    try{
      if(!phone)throw Object.assign(new Error('Phone number missing'),{code:'NO_PHONE'});
      await sendMetaWhatsAppTemplate({to:phone,templateKey:'passwordResetOtp',parameters:[otp]},{env:whatsappEnv});
    }catch(templateError){
      console.warn('Password reset OTP template unavailable; using WhatsApp text fallback:',templateError.message);
      try{
        if(['WHATSAPP_POLICY_PAUSED','NO_PHONE'].includes(templateError.code))throw templateError;
        await sendMetaWhatsAppText({to:phone,purpose:'passwordResetOtp',message:`Caliber Pulse password reset OTP: ${otp}. It expires in ${PASSWORD_RESET_OTP_TTL_MINUTES} minutes. Do not share this code.`},{env:whatsappEnv});
        // Meta accepts free-form text but only delivers it inside an open 24-hour
        // conversation, so flag it clearly instead of reporting a plain "Sent".
        status=`Sent as plain text (delivered only if the user messaged the business number in the last 24 hours). Template failed: ${templateError.message}`;
      }catch(deliveryError){
        console.error('Password reset OTP delivery failed:',deliveryError.message);
        paused=deliveryError.code==='WHATSAPP_POLICY_PAUSED';
        status=paused?'Failed - paused by Report settings':`Failed - ${deliveryError.message} (template: ${templateError.message})`;
        if(telegramOtp){status=`Sent by Telegram only. WhatsApp: ${status}`;paused=false}
        else await pool.query('UPDATE password_reset_sessions SET used_at=NOW() WHERE token=$1',[resetToken]);
      }
    }
    if(telegramOtp&&status==='Sent')status='Sent by WhatsApp and Telegram';
    await recordPasswordResetDelivery({username,user:user.record_data,phone,status});
    if(status.startsWith('Failed'))return res.status(paused?409:502).json({error:paused?passwordResetPausedError:passwordResetDeliveryError});
    res.status(202).json({message:passwordResetRequestMessage,resetToken});
  }catch(error){next(error)}
});

app.post('/api/password-reset/confirm',async(req,res,next)=>{
  const client=await pool.connect();
  try{
    res.set('Cache-Control','no-store');
    const resetToken=String(req.body?.resetToken||'').trim();
    const otp=String(req.body?.otp||'').trim();
    const password=String(req.body?.password||'');
    const confirmation=String(req.body?.confirmation||'');
    if(!resetToken||!validPasswordResetOtp(otp))return res.status(400).json({error:'Enter the valid 6-digit OTP sent to your mobile.'});
    if(password.length<8)return res.status(400).json({error:'The new password must contain at least 8 characters.'});
    if(password!==confirmation)return res.status(400).json({error:'The password confirmation does not match.'});
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT token,master_record_id,otp_hash,attempts FROM password_reset_sessions
      WHERE token=$1 AND used_at IS NULL AND expires_at>NOW() FOR UPDATE`,[resetToken]);
    const reset=rows[0];
    if(!reset){await client.query('ROLLBACK');return res.status(400).json({error:'This OTP is invalid or has expired. Request a new OTP.'})}
    if(Number(reset.attempts)>=PASSWORD_RESET_MAX_ATTEMPTS){
      await client.query('UPDATE password_reset_sessions SET used_at=NOW() WHERE token=$1',[resetToken]);
      await client.query('COMMIT');
      return res.status(429).json({error:'Too many incorrect OTP attempts. Request a new OTP.'});
    }
    const attempts=Number(reset.attempts)+1;
    if(!verifyPassword(otp,reset.otp_hash)){
      await client.query(`UPDATE password_reset_sessions SET attempts=$2,used_at=CASE WHEN $2>=$3 THEN NOW() ELSE used_at END WHERE token=$1`,[resetToken,attempts,PASSWORD_RESET_MAX_ATTEMPTS]);
      await client.query('COMMIT');
      return res.status(400).json({error:attempts>=PASSWORD_RESET_MAX_ATTEMPTS?'Too many incorrect OTP attempts. Request a new OTP.':'The OTP is incorrect.'});
    }
    const userResult=await client.query(`SELECT record_data FROM master_records
      WHERE id=$1 AND master_name='Users & employees' FOR UPDATE`,[reset.master_record_id]);
    const user=userResult.rows[0]?.record_data;
    if(!user){await client.query('ROLLBACK');return res.status(400).json({error:'This OTP is invalid or has expired. Request a new OTP.'})}
    req.audit={eventType:'Security',module:'Authentication',action:'Complete password reset',actorLogin:String(user.login||'').trim(),actorName:user.employee,targetType:'User account',targetReference:String(user.login||reset.master_record_id),changedFields:[{field:'password',before:'[protected]',after:'[protected]'}]};
    const validationError=passwordResetValidationError({password,confirmation,phone:passwordResetPhone(user)});
    if(validationError){await client.query('ROLLBACK');return res.status(400).json({error:validationError})}
    const updated={...user,passwordHash:hashPassword(password),mustChangePassword:false};
    await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(updated),reset.master_record_id]);
    await client.query('UPDATE password_reset_sessions SET used_at=NOW() WHERE master_record_id=$1 AND used_at IS NULL',[reset.master_record_id]);
    await client.query('DELETE FROM password_change_sessions WHERE master_record_id=$1',[reset.master_record_id]);
    const login=String(user.login||userLoginCandidates(user)[0]||'').trim().toLowerCase();
    if(login)await client.query('DELETE FROM auth_sessions WHERE lower(login_name)=$1',[login]);
    await client.query('COMMIT');
    res.json({message:'Password reset successfully. Sign in with your new password.'});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

app.post('/api/change-initial-password',async(req,res,next)=>{
  try{
    const changeToken=String(req.body?.changeToken||'');
    const password=String(req.body?.password||'');
    const confirmation=String(req.body?.confirmation||'');
    if(password.length<8)return res.status(400).json({error:'The new password must contain at least 8 characters.'});
    if(password!==confirmation)return res.status(400).json({error:'The password confirmation does not match.'});
    const {rows}=await pool.query(`SELECT token,master_record_id,role,employee_name,login_name,user_type,assigned_role,permissions
      FROM password_change_sessions WHERE token=$1 AND created_at>NOW()-INTERVAL '30 minutes'`,[changeToken]);
    const reset=rows[0];
    if(!reset)return res.status(401).json({error:'This password-change session has expired. Please sign in again.'});
    const userResult=await pool.query(`SELECT record_data FROM master_records
      WHERE id=$1 AND master_name='Users & employees'`,[reset.master_record_id]);
    const user=userResult.rows[0]?.record_data;
    if(!user)return res.status(404).json({error:'The user account no longer exists.'});
    req.audit={eventType:'Security',module:'Authentication',action:'Change initial password',actorLogin:reset.login_name,actorName:reset.employee_name,actorRole:reset.permissions?.adminLevel||reset.assigned_role||reset.user_type,targetType:'User account',targetReference:reset.login_name,changedFields:[{field:'password',before:'[protected]',after:'[protected]'}]};
    if(password===String(user.phone||'').trim())return res.status(400).json({error:'Choose a password different from your registered phone number.'});
    const updated={...user,passwordHash:hashPassword(password),mustChangePassword:false};
    await pool.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(updated),reset.master_record_id]);
    await pool.query('DELETE FROM password_change_sessions WHERE master_record_id=$1',[reset.master_record_id]);
    const token=randomUUID();
    const profile={sessionRole:reset.role,userType:reset.user_type,assignedRole:reset.assigned_role,permissions:reset.permissions||{}};
    await sessionStore.create({token,role:profile.sessionRole,name:reset.employee_name,login:reset.login_name,userType:profile.userType,assignedRole:profile.assignedRole,permissions:profile.permissions});
    req.auditSessionToken=token;
    res.json(loginPayload({token,profile,employee:{employee:reset.employee_name,preferredLanguage:updated.preferredLanguage,secondaryLanguage:updated.secondaryLanguage},login:reset.login_name}));
  }catch(error){next(error)}
});

async function readSession(req){
  const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(token))return null;
  const local=await sessionStore.get(token);
  req.securitySession=local;
  return local&&(process.env.MIS_SSO_MODE||'client')==='client'?{...local,sharedPulseIdentity:true}:local;
}

function sessionActivityDetails(req){
  return {
    ipAddress:auditIpAddress(req),
    deviceId:auditClean(req.get?.(AUDIT_DEVICE_ID_HEADER),80),
    userAgent:auditClean(req.get?.('user-agent'),500),
  };
}

// The statement below changes nothing when the session was seen in the last 5 seconds, so a busy
// screen (several polls every few seconds) need not send it at all. A failed write is tried again.
const sessionActivityTouched=new Map();
async function touchUserSessionActivity(req,session={}){
  const sessionId=auditClean(session.sessionId,80);
  if(!sessionId)return;
  const touchedAt=Date.now();
  if(touchedAt-(sessionActivityTouched.get(sessionId)||0)<5000)return;
  if(sessionActivityTouched.size>5000)for(const [key,at] of sessionActivityTouched)if(touchedAt-at>=5000)sessionActivityTouched.delete(key);
  sessionActivityTouched.set(sessionId,touchedAt);
  try{await recordUserSessionActivity(req,session,sessionId);}catch(error){if(sessionActivityTouched.get(sessionId)===touchedAt)sessionActivityTouched.delete(sessionId);throw error;}
}
async function recordUserSessionActivity(req,session,sessionId){
  const details=sessionActivityDetails(req);
  await pool.query(`INSERT INTO user_session_activity
    (session_id,actor_login,actor_name,actor_role,started_at,last_seen_at,active_seconds,ip_address,device_id,user_agent)
    VALUES ($1,$2,$3,$4,COALESCE($5::timestamptz,NOW()),NOW(),0,$6,$7,$8)
    ON CONFLICT (session_id) DO UPDATE SET
      actor_login=EXCLUDED.actor_login,actor_name=EXCLUDED.actor_name,actor_role=EXCLUDED.actor_role,
      active_seconds=user_session_activity.active_seconds+LEAST(1800,GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (NOW()-user_session_activity.last_seen_at)))))::bigint,
      last_seen_at=NOW(),ip_address=EXCLUDED.ip_address,device_id=EXCLUDED.device_id,user_agent=EXCLUDED.user_agent
    WHERE user_session_activity.last_seen_at<=NOW()-INTERVAL '5 seconds'`,[
      sessionId,auditClean(session.login,120),auditClean(session.name,160),auditRole(session),session.created_at||session.createdAt||null,
      details.ipAddress,details.deviceId,details.userAgent,
    ]);
}

async function requireSession(req,res,next){
  try{
    const scannerSession=typeof scannerConnectorAuth==='undefined'?null:await scannerConnectorAuth.authenticate(req);
    const session=scannerSession||await readSession(req);
    if(!session)return res.status(401).json({error:'Your sign-in has expired. Please sign in again.'});
    if(typeof signInLocationGuard==='function'&&await signInLocationGuard(req,res,session,{machine:Boolean(scannerSession)}))return;
    if(session.permissions?.separateMisCredentials&&!await authorizeMisRequest(session,req,pool))return res.status(403).json({error:'This MIS menu is not assigned to your login.'});
    req.session=session;
    req.auditSessionId=session.sessionId;
    if(typeof touchUserSessionActivity==='function')void touchUserSessionActivity(req,session).catch(error=>console.error('User session activity could not be recorded:',error.message));
    if(session.assignedRole==='General User'){
      const menu=req.path.startsWith('/api/tickets')?'Tickets'
        :req.path.startsWith('/api/report')?'Reports'
        :req.path==='/api/requests'&&req.method==='GET'
          ?req.query.scope==='dashboard'?'Dashboard':req.query.scope==='reports'?'Reports':'Requests'
        :req.path.startsWith('/api/requests/')||req.path==='/api/oracle/driver'?'Requests':null;
      if(menu&&!generalUserCanAccessMenu(session,menu))return res.status(403).json({error:`You do not have access to ${menu}.`});
    }
    next();
  }catch(error){next(error)}
}

function requirePermission(permission,{role}={}){
  return (req,res,next)=>{
    if(role&&((req.session?.role==='super'&&req.session?.permissions?.adminLevel==='Manager')||(req.session?.role!=='super'&&req.session?.assignedRole!==role)))return res.status(403).json({error:'Your assigned user role is not authorized for this action.'});
    if(req.session?.permissions?.[permission]===true)return next();
    return res.status(403).json({error:'Your Maintenance Head has not granted this permission.'});
  };
}

// Maintenance Managers may edit and post daily updates on active requests at the sites they manage.
function maintenanceManagerSession(session){
  if(session?.role!=='super'||session?.permissions?.adminLevel!=='Manager')return false;
  const permissions=session.permissions;
  return managerRoleSelection(permissions.managerRoles?.length?permissions.managerRoles:permissions.managerRole).includes('Maintenance Manager');
}
function productionFirstTripSession(session){
  if(session?.role==='normal'&&session.assignedRole==='Production User')return true;
  if(session?.role!=='super'||session?.permissions?.adminLevel!=='Manager')return false;
  const permissions=session.permissions;
  return managerRoleSelection(permissions.managerRoles?.length?permissions.managerRoles:permissions.managerRole).includes('Production Manager');
}
function requireMaintenanceUpdatePermission(permission){
  const maintenanceUser=requirePermission(permission,{role:'Maintenance User'});
  return (req,res,next)=>maintenanceManagerSession(req.session)?next():maintenanceUser(req,res,next);
}

async function requireSuper(req,res,next){
  try{
    const session=await readSession(req);
    if(!session)return res.status(401).json({error:'Your sign-in has expired. Please sign in again.'});
    if(typeof signInLocationGuard==='function'&&await signInLocationGuard(req,res,session))return;
    if(session.permissions?.separateMisCredentials&&!await authorizeMisRequest(session,req,pool))return res.status(403).json({error:'This MIS menu is not assigned to your login.'});
    if(['HR User','HR Manager'].includes(session.assignedRole)&&isCdirMaster(req.params?.master?decodeURIComponent(req.params.master):'')){
      req.session=session;return next();
    }
    if(session.role!=='super')return res.status(403).json({error:'Only a Super User can perform this action.'});
    const requestedMaster=req.params?.master?decodeURIComponent(req.params.master):'';
    if(requestedMaster&&!masterAccessAllows(session.permissions,requestedMaster)&&!masterAccessAllows(session.permissions,requestedMaster,'mobileMasterAccess'))
      return res.status(403).json({error:'You do not have access to this master.'});
    if(req.path.startsWith('/api/whatsapp')&&!accessAllows(session.permissions?.tabAccess,'WhatsApp Integration')&&!accessAllows(session.permissions?.mobileTabAccess,'WhatsApp Integration'))
      return res.status(403).json({error:'You do not have access to WhatsApp Integration.'});
    req.session=session;
    req.auditSessionId=session.sessionId;
    if(typeof touchUserSessionActivity==='function')void touchUserSessionActivity(req,session).catch(error=>console.error('User session activity could not be recorded:',error.message));
    next();
  }catch(error){next(error)}
}

app.post('/api/session-heartbeat',requireSession,async(req,res,next)=>{
  try{
    const token=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    await sessionStore.touch(token,sessionActivityDetails(req));
    res.status(204).end();
  }catch(error){next(error)}
});

app.get('/api/session-messages',requireSession,async(req,res,next)=>{
  try{
    const {rows}=await pool.query(`SELECT id,message,audio_data AS "audioData",sender_name AS "senderName",sender_login AS "senderLogin",created_at AS "createdAt"
      FROM session_messages
      WHERE target_session_public_id=$1 AND dismissed_at IS NULL
      ORDER BY created_at ASC,id ASC`,[req.session.sessionId]);
    res.set('Cache-Control','no-store');
    res.json({messages:rows});
  }catch(error){next(error)}
});

app.patch('/api/session-messages/:messageId/dismiss',requireSession,async(req,res,next)=>{
  try{
    const messageId=Number(req.params.messageId);
    if(!Number.isSafeInteger(messageId)||messageId<1)return res.status(400).json({error:'Invalid session message.'});
    const result=await pool.query(`UPDATE session_messages SET dismissed_at=NOW()
      WHERE id=$1 AND target_session_public_id=$2 AND dismissed_at IS NULL RETURNING id`,[messageId,req.session.sessionId]);
    if(!result.rowCount)return res.status(404).json({error:'This message is no longer active.'});
    req.audit={eventType:'Security',module:'User sessions',action:'Close session message',targetType:'Session message',targetReference:String(messageId),changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

// Announcements: an Admin or Super Admin broadcasts a short text to every user.
// Each user sees it as a blocking popup until they close it; closing is stored
// per user (login), so it does not come back on another device.
// All signed-in roles can read history without acknowledging popups or gaining management rights.
app.get('/api/announcements/history',requireSession,async(req,res,next)=>{
  try{
    const before=req.query.before===undefined?null:Number(req.query.before);
    if(before!==null&&(!Number.isSafeInteger(before)||before<1))return res.status(400).json({error:'Invalid announcement cursor.'});
    const {rows}=await pool.query(`SELECT id,message,sender_name AS "senderName",created_at AS "createdAt",(image_data<>'') AS "hasImage"
      FROM announcements WHERE withdrawn_at IS NULL AND ($1::bigint IS NULL OR id<$1)
      ORDER BY id DESC LIMIT 51`,[before]);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({announcements:rows.slice(0,50),nextCursor:rows.length>50?String(rows[49].id):null});
  }catch(error){next(error)}
});

app.get('/api/announcements/pending',requireSession,async(req,res,next)=>{
  try{
    // The image itself is fetched once from /image; this list is polled every few seconds.
    const {rows}=await pool.query(`SELECT a.id,a.message,a.sender_name AS "senderName",a.sender_login AS "senderLogin",a.created_at AS "createdAt",
      (a.image_data<>'') AS "hasImage"
      FROM announcements a
      WHERE a.withdrawn_at IS NULL AND a.created_at>NOW()-make_interval(days => $2::int)
        AND NOT EXISTS (SELECT 1 FROM announcement_acknowledgements k WHERE k.announcement_id=a.id AND k.reader_key=ANY($1::text[]))
      ORDER BY a.created_at ASC,a.id ASC`,[announcementReaderKeys(req.session),ANNOUNCEMENT_ACTIVE_DAYS]);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({announcements:rows});
  }catch(error){next(error)}
});

app.get('/api/announcements/:announcementId/image',requireSession,async(req,res,next)=>{
  try{
    req.audit=false;
    const announcementId=Number(req.params.announcementId);
    if(!Number.isSafeInteger(announcementId)||announcementId<1)return res.status(400).json({error:'Invalid announcement.'});
    const {rows}=await pool.query('SELECT image_data FROM announcements WHERE id=$1',[announcementId]);
    const image=announcementImageBinary(rows[0]?.image_data);
    if(!image)return res.status(404).json({error:'This announcement has no image.'});
    // An announcement's image never changes, so each browser downloads it once.
    res.set('Cache-Control','private, max-age=2592000, immutable');
    res.type(image.contentType).send(image.bytes);
  }catch(error){next(error)}
});

app.patch('/api/announcements/:announcementId/acknowledge',requireSession,async(req,res,next)=>{
  try{
    const announcementId=Number(req.params.announcementId);
    if(!Number.isSafeInteger(announcementId)||announcementId<1)return res.status(400).json({error:'Invalid announcement.'});
    const active=await pool.query('SELECT id FROM announcements WHERE id=$1 AND withdrawn_at IS NULL',[announcementId]);
    if(!active.rowCount)return res.status(404).json({error:'This announcement is no longer active.'});
    await pool.query(`INSERT INTO announcement_acknowledgements (announcement_id,reader_key,reader_name)
      VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,[announcementId,announcementReaderKey(req.session),String(req.session.name||'')]);
    req.audit={eventType:'Security',module:'Announcements',action:'Close announcement',targetType:'Announcement',targetReference:String(announcementId),changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

app.get('/api/announcements',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const {rows}=await pool.query(`SELECT a.id,a.message,a.sender_name AS "senderName",a.sender_login AS "senderLogin",a.created_at AS "createdAt",
      a.withdrawn_at AS "withdrawnAt",a.withdrawn_by AS "withdrawnBy",(a.image_data<>'') AS "hasImage",
      (SELECT COUNT(*)::int FROM announcement_acknowledgements k WHERE k.announcement_id=a.id) AS "acknowledgedCount"
      FROM announcements a ORDER BY a.created_at DESC,a.id DESC LIMIT 20`);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({announcements:rows});
  }catch(error){next(error)}
});

app.post('/api/announcements',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    if(!canMessageUsers(req.session))return res.status(403).json({error:'Only an MIS administrator can send a message or an announcement.'});
    const message=normalizeAnnouncement(req.body?.message);
    const image=typeof req.body?.image==='string'?req.body.image.trim():'';
    const validationError=announcementImageError(image)||announcementValidationError(message,{hasImage:Boolean(image)});
    if(validationError)return res.status(400).json({error:validationError});
    const {rows}=await pool.query(`INSERT INTO announcements (message,sender_login,sender_name,image_data) VALUES ($1,$2,$3,$4)
      RETURNING id,created_at AS "createdAt"`,[message,String(req.session.login||''),String(req.session.name||''),image]);
    req.audit={eventType:'Security',module:'Announcements',action:'Send announcement',targetType:'Announcement',targetReference:String(rows[0].id),reason:`Announcement to all users (${message.length} characters)`,changedFields:[]};
    res.status(201).json({id:rows[0].id,createdAt:rows[0].createdAt});
  }catch(error){next(error)}
});

app.patch('/api/announcements/:announcementId/withdraw',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    if(!canMessageUsers(req.session))return res.status(403).json({error:'Only an MIS administrator can send a message or an announcement.'});
    const announcementId=Number(req.params.announcementId);
    if(!Number.isSafeInteger(announcementId)||announcementId<1)return res.status(400).json({error:'Invalid announcement.'});
    const result=await pool.query(`UPDATE announcements SET withdrawn_at=NOW(),withdrawn_by=$2
      WHERE id=$1 AND withdrawn_at IS NULL RETURNING id`,[announcementId,String(req.session.name||req.session.login||'')]);
    if(!result.rowCount)return res.status(404).json({error:'This announcement is already withdrawn.'});
    req.audit={eventType:'Security',module:'Announcements',action:'Withdraw announcement',targetType:'Announcement',targetReference:String(announcementId),changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

// Saved table reports: a user's named views (columns, filters, sort, date range)
// of any Actions table, kept per user so they follow the user to every device.
app.get('/api/saved-reports',requireSession,async(req,res,next)=>{
  try{
    const key=String(req.query.key||'').trim().slice(0,400);
    if(!key)return res.status(400).json({error:'A table key is required.'});
    const {rows}=await pool.query(`SELECT id,name,state,created_at AS "createdAt",updated_at AS "updatedAt"
      FROM saved_table_reports WHERE user_key=$1 AND report_key=$2 ORDER BY lower(name) ASC`,[savedReportUserKey(req.session),key]);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({reports:rows});
  }catch(error){next(error)}
});

app.post('/api/saved-reports',requireSession,async(req,res,next)=>{
  try{
    const key=String(req.body?.key||'').trim().slice(0,400);
    const name=normalizeSavedReportName(req.body?.name);
    const state=serializeTableView(req.body?.state||{});
    const validationError=savedReportValidationError({name,key,state});
    if(validationError)return res.status(400).json({error:validationError});
    const {rows}=await pool.query(`INSERT INTO saved_table_reports (user_key,report_key,name,state) VALUES ($1,$2,$3,$4::jsonb)
      ON CONFLICT (user_key,report_key,name) DO UPDATE SET state=EXCLUDED.state,updated_at=NOW()
      RETURNING id,name,(xmax=0) AS created`,[savedReportUserKey(req.session),key,name,JSON.stringify(state)]);
    req.audit={eventType:'Data',module:'Reports',action:rows[0].created?'Save table report':'Replace table report',targetType:'Saved report',targetReference:name,changedFields:[]};
    res.status(rows[0].created?201:200).json({id:rows[0].id,name:rows[0].name,replaced:!rows[0].created});
  }catch(error){next(error)}
});

app.delete('/api/saved-reports/:reportId',requireSession,async(req,res,next)=>{
  try{
    const reportId=Number(req.params.reportId);
    if(!Number.isSafeInteger(reportId)||reportId<1)return res.status(400).json({error:'Invalid saved report.'});
    const result=await pool.query('DELETE FROM saved_table_reports WHERE id=$1 AND user_key=$2 RETURNING name',[reportId,savedReportUserKey(req.session)]);
    if(!result.rowCount)return res.status(404).json({error:'This saved report no longer exists.'});
    req.audit={eventType:'Data',module:'Reports',action:'Delete table report',targetType:'Saved report',targetReference:result.rows[0].name,changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

app.get('/api/remote-assistance/current',requireSession,async(req,res,next)=>{
  try{
    await expireRemoteAssistanceSessionsThrottled();
    const {rows}=await pool.query(`SELECT id,status,access_level AS "accessLevel",reason,duration_minutes AS "durationMinutes",
      requester_login AS "requesterLogin",requester_name AS "requesterName",target_login AS "targetLogin",target_name AS "targetName",
      requested_at AS "requestedAt",responded_at AS "respondedAt",started_at AS "startedAt",expires_at AS "expiresAt"
      FROM remote_assistance_sessions
      WHERE target_session_public_id=$1 AND status=ANY($2::text[]) AND expires_at>NOW()
      ORDER BY requested_at DESC LIMIT 1`,[req.session.sessionId,REMOTE_ASSISTANCE_LIVE_STATUSES]);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({assistance:remoteAssistancePayload(rows[0])});
  }catch(error){next(error)}
});

app.post('/api/user-sessions/:sessionId/assistance',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    await expireRemoteAssistanceSessions();
    const targetSessionId=String(req.params.sessionId||'').trim();
    const currentToken=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    const reason=String(req.body?.reason||'').replace(/\s+/g,' ').trim();
    const accessLevel=String(req.body?.accessLevel||'control').trim().toLowerCase();
    const durationMinutes=Number(req.body?.durationMinutes||15);
    if(reason.length<5||reason.length>500)return res.status(400).json({error:'Enter an assistance reason between 5 and 500 characters.'});
    if(!['view','control'].includes(accessLevel))return res.status(400).json({error:'Select view-only or Caliber Pulse control access.'});
    if(!REMOTE_ASSISTANCE_DURATIONS.has(durationMinutes))return res.status(400).json({error:'Assistance duration must be 5, 10, or 15 minutes.'});
    const {rows:targets}=await pool.query(`SELECT token,session_public_id AS "sessionId",employee_name AS name,login_name AS login,
      last_seen_at>NOW()-INTERVAL '2 minutes' AS online
      FROM auth_sessions WHERE session_public_id=$1`,[targetSessionId]);
    const target=targets[0];
    if(!target)return res.status(404).json({error:'This user session is no longer active.'});
    if(target.token===currentToken)return res.status(400).json({error:'You cannot request control of your current session.'});
    if(!target.online)return res.status(409).json({error:'Assistance can only be requested while the user is online in Caliber Pulse.'});
    const existing=await pool.query(`SELECT id FROM remote_assistance_sessions
      WHERE target_session_public_id=$1 AND status=ANY($2::text[]) AND expires_at>NOW() LIMIT 1`,[targetSessionId,REMOTE_ASSISTANCE_LIVE_STATUSES]);
    if(existing.rowCount)return res.status(409).json({error:'This user already has an active or pending assistance request.'});
    const {rows}=await pool.query(`INSERT INTO remote_assistance_sessions
      (target_session_public_id,target_login,target_name,requester_login,requester_name,access_level,reason,duration_minutes,status,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Pending',NOW()+INTERVAL '5 minutes')
      RETURNING id,status,access_level AS "accessLevel",reason,duration_minutes AS "durationMinutes",
        requester_login AS "requesterLogin",requester_name AS "requesterName",target_login AS "targetLogin",target_name AS "targetName",
        requested_at AS "requestedAt",responded_at AS "respondedAt",started_at AS "startedAt",expires_at AS "expiresAt"`,[
          target.sessionId,target.login,target.name,String(req.session.login||''),String(req.session.name||''),accessLevel,reason,durationMinutes
        ]);
    req.audit={eventType:'Security',module:'Remote assistance',action:'Request Caliber Pulse assistance',targetType:'User session',targetReference:target.login||target.name||targetSessionId,reason:`${accessLevel==='control'?'Caliber Pulse control':'View only'} for ${durationMinutes} minutes: ${reason}`,changedFields:[]};
    res.status(201).json({assistance:remoteAssistancePayload(rows[0])});
  }catch(error){next(error)}
});

app.patch('/api/remote-assistance/:assistanceId/respond',requireSession,async(req,res,next)=>{
  try{
    const assistanceId=String(req.params.assistanceId||'');
    const decision=String(req.body?.decision||'').trim().toLowerCase();
    if(!validRemoteAssistanceId(assistanceId))return res.status(400).json({error:'Invalid assistance request.'});
    if(!['approve','decline'].includes(decision))return res.status(400).json({error:'Choose approve or decline.'});
    const {rows}=await pool.query(`UPDATE remote_assistance_sessions SET
      status=$1,responded_at=NOW(),ended_at=CASE WHEN $1='Declined' THEN NOW() ELSE ended_at END,
      expires_at=CASE WHEN $1='Approved' THEN NOW()+(duration_minutes*INTERVAL '1 minute') ELSE NOW() END
      WHERE id=$2 AND target_session_public_id=$3 AND status='Pending' AND expires_at>NOW()
      RETURNING id,status,access_level AS "accessLevel",reason,duration_minutes AS "durationMinutes",
        requester_login AS "requesterLogin",requester_name AS "requesterName",target_login AS "targetLogin",target_name AS "targetName",
        requested_at AS "requestedAt",responded_at AS "respondedAt",started_at AS "startedAt",expires_at AS "expiresAt"`,[
          decision==='approve'?'Approved':'Declined',assistanceId,req.session.sessionId
        ]);
    if(!rows.length)return res.status(409).json({error:'This assistance request has expired or was already answered.'});
    const assistance=rows[0];
    req.audit={eventType:'Security',module:'Remote assistance',action:decision==='approve'?'Approve Caliber Pulse assistance':'Decline Caliber Pulse assistance',targetType:'Remote assistance',targetReference:assistanceId,reason:assistance.reason,changedFields:[]};
    res.json({assistance:remoteAssistancePayload(assistance)});
  }catch(error){next(error)}
});

app.post('/api/remote-assistance/:assistanceId/events',requireSession,async(req,res,next)=>{
  try{
    const assistanceId=String(req.params.assistanceId||'');
    const events=Array.isArray(req.body?.events)?req.body.events:[];
    if(!validRemoteAssistanceId(assistanceId))return res.status(400).json({error:'Invalid assistance session.'});
    if(!events.length||events.length>100)return res.status(400).json({error:'An assistance update must contain between 1 and 100 events.'});
    if(JSON.stringify(events).length>15*1024*1024)return res.status(413).json({error:'The assistance update is too large.'});
    const active=await pool.query(`UPDATE remote_assistance_sessions SET status='Active',started_at=COALESCE(started_at,NOW())
      WHERE id=$1 AND target_session_public_id=$2 AND status=ANY($3::text[]) AND expires_at>NOW()
      RETURNING id`,[assistanceId,req.session.sessionId,['Approved','Active']]);
    if(!active.rowCount)return res.status(409).json({error:'This assistance session is not active.'});
    const {rows}=await pool.query(`INSERT INTO remote_assistance_event_batches (assistance_id,payload)
      VALUES ($1,$2::jsonb) RETURNING id`,[assistanceId,JSON.stringify(events)]);
    req.audit=false;
    res.status(201).json({batchId:rows[0].id});
  }catch(error){next(error)}
});

app.get('/api/remote-assistance/:assistanceId/events',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    await expireRemoteAssistanceSessionsThrottled();
    const assistanceId=String(req.params.assistanceId||'');
    const after=Math.max(0,Number(req.query.after)||0);
    if(!validRemoteAssistanceId(assistanceId))return res.status(400).json({error:'Invalid assistance session.'});
    const {rows:sessions}=await pool.query(`SELECT id,status,access_level AS "accessLevel",reason,duration_minutes AS "durationMinutes",
      requester_login AS "requesterLogin",requester_name AS "requesterName",target_login AS "targetLogin",target_name AS "targetName",
      requested_at AS "requestedAt",responded_at AS "respondedAt",started_at AS "startedAt",expires_at AS "expiresAt"
      FROM remote_assistance_sessions WHERE id=$1 AND requester_login=$2`,[assistanceId,String(req.session.login||'')]);
    if(!sessions.length)return res.status(404).json({error:'Assistance session not found.'});
    const {rows:batches}=await pool.query(`SELECT id,payload AS events FROM remote_assistance_event_batches
      WHERE assistance_id=$1 AND id>$2 ORDER BY id ASC LIMIT 100`,[assistanceId,after]);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({assistance:remoteAssistancePayload(sessions[0]),batches});
  }catch(error){next(error)}
});

app.post('/api/remote-assistance/:assistanceId/commands',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const assistanceId=String(req.params.assistanceId||'');
    const commandType=String(req.body?.type||'').trim().toLowerCase();
    const payload=req.body?.payload&&typeof req.body.payload==='object'?req.body.payload:{};
    if(!validRemoteAssistanceId(assistanceId))return res.status(400).json({error:'Invalid assistance session.'});
    if(!['click','input','scroll'].includes(commandType))return res.status(400).json({error:'Unsupported assistance command.'});
    if(JSON.stringify(payload).length>5000)return res.status(413).json({error:'Assistance command is too large.'});
    const active=await pool.query(`SELECT target_login,target_name FROM remote_assistance_sessions
      WHERE id=$1 AND requester_login=$2 AND access_level='control' AND status=ANY($3::text[]) AND expires_at>NOW()`,[
        assistanceId,String(req.session.login||''),['Approved','Active']
      ]);
    if(!active.rowCount)return res.status(409).json({error:'Caliber Pulse control is not active for this session.'});
    const {rows}=await pool.query(`INSERT INTO remote_assistance_commands (assistance_id,command_type,payload)
      VALUES ($1,$2,$3::jsonb) RETURNING id`,[assistanceId,commandType,JSON.stringify(payload)]);
    const target=active.rows[0];
    // Scroll and input are sent per event and keystroke; only clicks are audited.
    req.audit=commandType!=='click'?false:{eventType:'Security',module:'Remote assistance',action:`Remote ${commandType}`,targetType:'User session',targetReference:target.target_login||target.target_name||assistanceId,reason:'Action performed inside the approved Caliber Pulse tab',changedFields:[]};
    res.status(201).json({commandId:rows[0].id});
  }catch(error){next(error)}
});

app.get('/api/remote-assistance/:assistanceId/commands',requireSession,async(req,res,next)=>{
  try{
    const assistanceId=String(req.params.assistanceId||'');
    const after=Math.max(0,Number(req.query.after)||0);
    if(!validRemoteAssistanceId(assistanceId))return res.status(400).json({error:'Invalid assistance session.'});
    const active=await pool.query(`SELECT id,status,expires_at AS "expiresAt" FROM remote_assistance_sessions
      WHERE id=$1 AND target_session_public_id=$2 AND status=ANY($3::text[]) AND expires_at>NOW()`,[
        assistanceId,req.session.sessionId,['Approved','Active']
      ]);
    if(!active.rowCount)return res.status(409).json({error:'This assistance session has ended.'});
    const {rows}=await pool.query(`SELECT id,command_type AS type,payload FROM remote_assistance_commands
      WHERE assistance_id=$1 AND id>$2 ORDER BY id ASC LIMIT 100`,[assistanceId,after]);
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json({commands:rows,expiresAt:active.rows[0].expiresAt});
  }catch(error){next(error)}
});

app.patch('/api/remote-assistance/:assistanceId/end',requireSession,async(req,res,next)=>{
  try{
    const assistanceId=String(req.params.assistanceId||'');
    if(!validRemoteAssistanceId(assistanceId))return res.status(400).json({error:'Invalid assistance session.'});
    const adminLevel=String(req.session?.permissions?.adminLevel||'').trim().toLowerCase();
    const administrator=req.session?.role==='super'&&['admin','super admin'].includes(adminLevel);
    const {rows}=await pool.query(`UPDATE remote_assistance_sessions SET status='Ended',ended_at=NOW(),expires_at=NOW()
      WHERE id=$1 AND status=ANY($2::text[]) AND (target_session_public_id=$3 OR ($4::boolean AND requester_login=$5))
      RETURNING target_login AS "targetLogin",target_name AS "targetName"`,[
        assistanceId,REMOTE_ASSISTANCE_LIVE_STATUSES,req.session.sessionId,administrator,String(req.session.login||'')
      ]);
    if(!rows.length)return res.status(404).json({error:'This assistance session is no longer active.'});
    await Promise.all([
      pool.query('DELETE FROM remote_assistance_event_batches WHERE assistance_id=$1',[assistanceId]),
      pool.query('DELETE FROM remote_assistance_commands WHERE assistance_id=$1',[assistanceId]),
    ]);
    const target=rows[0];
    req.audit={eventType:'Security',module:'Remote assistance',action:'End Caliber Pulse assistance',targetType:'User session',targetReference:target.targetLogin||target.targetName||assistanceId,changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

registerLoginHistoryRoutes(app,{pool,requireSuper:requireSession,requireAdministrator:requireUserSessionView,locationName:userSessionLocationName});
registerSignInLocationRoute(app,{pool,requireSession});
// Tab Usage (owner, 6 Dec 2026): how many times each tab is opened a day; the report is for MIS administrators.
registerTabUsageRoutes(app,{pool,requireSession,requireAdministrator:requireMisAdministrator});
// Prints and downloads in the Audit Trail (owner, 7 Dec 2026: "Yes, record them").
registerPrintDownloadLog(app,{requireSession});
registerOemEmailAdmin(app,{pool,requireSuper,requireAdministrator,loadData:loadOemEmailData,scheduledJobsEnabled});
app.get('/api/user-sessions',requireSession,requireUserSessionView,async(req,res,next)=>{
  try{
    await sessionStore.pruneExpired();
    await expireRemoteAssistanceSessions();
    const currentToken=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    const {rows}=await pool.query(`SELECT sessions.token,sessions.session_public_id AS "sessionId",sessions.employee_name AS "name",sessions.login_name AS "login",
      COALESCE(NULLIF(sessions.permissions->>'adminLevel',''),NULLIF(sessions.assigned_role,''),NULLIF(sessions.user_type,''),sessions.role) AS "roleLabel",
      COALESCE(sessions.permissions->>'application','BDMS') AS application,sessions.user_type AS "userType",sessions.assigned_role AS "assignedRole",sessions.created_at AS "createdAt",sessions.last_seen_at AS "lastSeenAt",
      sessions.ip_address AS "ipAddress",sessions.device_id AS "deviceId",sessions.user_agent AS "userAgent",user_master.record_data AS "userRecord",
      assistance.id AS "assistanceId",assistance.status AS "assistanceStatus",assistance.access_level AS "assistanceAccessLevel",
      assistance.reason AS "assistanceReason",assistance.duration_minutes AS "assistanceDurationMinutes",assistance.expires_at AS "assistanceExpiresAt"
      FROM auth_sessions AS sessions
      LEFT JOIN LATERAL (
        SELECT users.record_data
        FROM master_records AS users
        WHERE users.master_name='Users & employees'
          AND ((sessions.login_name<>'' AND lower(trim(users.record_data->>'login'))=lower(trim(sessions.login_name)))
            OR (sessions.employee_name<>'' AND lower(trim(users.record_data->>'employee'))=lower(trim(sessions.employee_name))))
        ORDER BY CASE WHEN lower(trim(users.record_data->>'login'))=lower(trim(sessions.login_name)) THEN 0 ELSE 1 END,users.created_at DESC
        LIMIT 1
      ) AS user_master ON TRUE
      LEFT JOIN LATERAL (
        SELECT remote.id,remote.status,remote.access_level,remote.reason,remote.duration_minutes,remote.expires_at
        FROM remote_assistance_sessions AS remote
        WHERE remote.target_session_public_id=sessions.session_public_id
          AND remote.requester_login=$1
          AND remote.status=ANY($2::text[])
          AND remote.expires_at>NOW()
        ORDER BY remote.requested_at DESC LIMIT 1
      ) AS assistance ON TRUE
      WHERE sessions.created_at>NOW()-INTERVAL '30 days'
      ORDER BY sessions.last_seen_at DESC,sessions.created_at DESC`,[String(req.session.login||''),REMOTE_ASSISTANCE_LIVE_STATUSES]);
    const now=Date.now();
    const sessions=rows.map(({token,userRecord,...row})=>({
      ...row,
      location:userSessionLocationName(userRecord||{},row.roleLabel),
      current:token===currentToken,
      online:now-new Date(row.lastSeenAt||row.createdAt).getTime()<=120000,
    }));
    res.set('Cache-Control','no-store');
    res.json({
      sessions,
      summary:{
        active:sessions.length,
        online:sessions.filter(session=>session.online).length,
        users:new Set(sessions.map(session=>String(session.login||session.name).toLowerCase()).filter(Boolean)).size,
        devices:new Set(sessions.map(session=>session.deviceId).filter(Boolean)).size,
      },
    });
  }catch(error){next(error)}
});

app.post('/api/user-sessions/:sessionId/messages',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    if(!canMessageUsers(req.session))return res.status(403).json({error:'Only an MIS administrator can send a message or an announcement.'});
    const sessionId=String(req.params.sessionId||'').trim();
    const message=normalizeSessionMessage(req.body?.message);
    const audioData=String(req.body?.audioData||'');
    const validationError=sessionMessagePayloadValidationError({message,audioData});
    if(validationError)return res.status(400).json({error:validationError});
    const {rows:targets}=await pool.query(`SELECT session_public_id AS "sessionId",employee_name AS "name",login_name AS "login",
      last_seen_at>NOW()-INTERVAL '2 minutes' AS online
      FROM auth_sessions WHERE session_public_id=$1 AND created_at>NOW()-INTERVAL '30 days'`,[sessionId]);
    const target=targets[0];
    if(!target)return res.status(404).json({error:'This session is no longer active.'});
    if(!target.online)return res.status(409).json({error:'Messages can only be sent to a user who is online.'});
    const {rows}=await pool.query(`INSERT INTO session_messages
      (target_session_public_id,target_login,target_name,sender_login,sender_name,message,audio_data)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      RETURNING id,created_at AS "createdAt"`,[
        target.sessionId,target.login,target.name,String(req.session.login||''),String(req.session.name||''),message,audioData
      ]);
    req.audit={eventType:'Security',module:'User sessions',action:'Send session message',targetType:'User session',targetReference:target.login||target.name||sessionId,reason:audioData?`Administrative voice message${message?` with ${message.length} text characters`:''}`:`Administrative message (${message.length} characters)`,changedFields:[]};
    res.status(201).json({id:rows[0].id,createdAt:rows[0].createdAt});
  }catch(error){next(error)}
});

app.delete('/api/user-sessions/:sessionId',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    // An MIS login force closes a session only as an MIS administrator (owner, 6 Dec 2026: "Yes, add it"). Every MIS login
    // carries the Admin label, so requireAdministrator above passes all of them; the MIS login list is asked first, and this
    // line asks the same rule again, so a slip in that list cannot hand a site login another person's session.
    if(!canForceCloseUserSessions(req.session))return res.status(403).json({error:'Only an MIS administrator can force close a session.'});
    const sessionId=String(req.params.sessionId||'').trim();
    const currentToken=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    const target=await pool.query(`SELECT token,employee_name AS name,login_name AS login
      FROM auth_sessions WHERE session_public_id=$1`,[sessionId]);
    if(!target.rows.length)return res.status(404).json({error:'This session is no longer active.'});
    if(target.rows[0].token===currentToken)return res.status(400).json({error:'Your current session cannot be force closed from this page. Use Sign out instead.'});
    await pool.query(`UPDATE remote_assistance_sessions SET status='Ended',ended_at=NOW(),expires_at=NOW()
      WHERE target_session_public_id=$1 AND status=ANY($2::text[])`,[sessionId,REMOTE_ASSISTANCE_LIVE_STATUSES]);
    await pool.query('DELETE FROM auth_sessions WHERE session_public_id=$1',[sessionId]);
    req.audit={eventType:'Security',module:'User sessions',action:'Force close session',targetType:'User session',targetReference:target.rows[0].login||target.rows[0].name||sessionId,changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

app.get('/api/backups',requireSuper,requireAdministrator,async(_req,res,next)=>{
  try{
    const [{settings,updatedAt},{rows}]=await Promise.all([
      readBackupSettings(),
      pool.query(`SELECT id,file_name AS "fileName",status,trigger_type AS "triggerType",size_bytes AS "sizeBytes",
        checksum,table_counts AS "tableCounts",created_by_name AS "createdBy",error_message AS "errorMessage",
        started_at AS "startedAt",completed_at AS "completedAt",expires_at AS "expiresAt",storage_path<>'' AS downloadable
        FROM backup_runs ORDER BY started_at DESC LIMIT 100`),
    ]);
    res.set('Cache-Control','no-store');
    res.json({settings,updatedAt,storageRoot:backupStorageRoot,history:rows});
  }catch(error){next(error)}
});

app.put('/api/backups/settings',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const settings=normalizeBackupSettings(req.body||{});
    await fs.mkdir(backupFolder(settings),{recursive:true});
    await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[BACKUP_SETTING_KEY,JSON.stringify(settings)]);
    req.audit={eventType:'Administration',module:'Backup',action:'Update backup schedule',targetType:'Backup settings',targetReference:settings.storageFolder,changedFields:['enabled','scheduleTime','weekdays','storageFolder','retentionDays','maxBackups']};
    res.json({settings,storageRoot:backupStorageRoot});
  }catch(error){next(error)}
});

app.post('/api/backups/run',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const result=await createStoredBackup({triggerType:'Manual schedule',actor:req.session});
    await pruneStoredBackups();
    req.audit={eventType:'Administration',module:'Backup',action:'Create stored backup',targetType:'Database backup',targetReference:result.fileName,reason:`Completed ${result.sizeBytes} bytes; SHA-256 ${result.checksum}`,changedFields:[]};
    const {filePath:storedPath,...publicResult}=result;
    res.status(201).json(publicResult);
  }catch(error){next(error)}
});

app.post('/api/backups/export',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const folder=path.join(backupStorageRoot,'manual-exports');
    const result=await createStoredBackup({triggerType:'Manual export',actor:req.session,folderOverride:folder});
    req.audit={eventType:'Administration',module:'Backup',action:'Export full backup',targetType:'Database backup',targetReference:result.fileName,reason:`Exported ${result.sizeBytes} bytes; SHA-256 ${result.checksum}`,changedFields:[]};
    res.set('Cache-Control','no-store');
    res.set('X-Backup-Checksum',result.checksum);
    res.download(result.filePath,result.fileName,async(error)=>{
      await fs.rm(result.filePath,{force:true}).catch(()=>{});
      await pool.query("UPDATE backup_runs SET storage_path='',status=$1,error_message=$2 WHERE id=$3",[
        error?'Failed':'Exported',error?String(error.message||'Download interrupted').slice(0,500):'',result.id
      ]).catch(()=>{});
      if(error&&!res.headersSent)next(error);
    });
  }catch(error){next(error)}
});

app.delete('/api/backups/:backupId',requireSuper,requireAdministrator,async(req,res,next)=>{
  const backupId=String(req.params.backupId||'').trim();
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(backupId))return res.status(400).json({error:'Invalid backup reference.'});
  const client=await pool.connect();
  let locked=false,transactionStarted=false,originalPath='',stagedPath='';
  try{
    const {rows:locks}=await client.query("SELECT pg_try_advisory_lock(hashtext('bdms_backup_operation')) AS locked");
    locked=Boolean(locks[0]?.locked);
    if(!locked)return res.status(409).json({error:'A backup or restore is currently running. Try deleting this history after it completes.'});
    await client.query('BEGIN');transactionStarted=true;
    const {rows}=await client.query('SELECT file_name,storage_path,status FROM backup_runs WHERE id=$1 FOR UPDATE',[backupId]);
    const backup=rows[0];
    if(!backup){await client.query('ROLLBACK');transactionStarted=false;return res.status(404).json({error:'Backup history record not found.'});}
    if(backup.storage_path){
      originalPath=path.resolve(backup.storage_path);
      if(!originalPath.startsWith(`${backupStorageRoot}${path.sep}`))throw Object.assign(new Error('The recorded backup path is outside protected storage.'),{status:409});
      if(existsSync(originalPath)){
        stagedPath=`${originalPath}.deleting-${backupId}`;
        await fs.rename(originalPath,stagedPath);
      }
    }
    await client.query('DELETE FROM backup_runs WHERE id=$1',[backupId]);
    await client.query('COMMIT');transactionStarted=false;
    if(stagedPath)await fs.rm(stagedPath,{force:true}).catch(error=>console.error('Deleted backup file cleanup failed:',error.message));
    req.audit={eventType:'Administration',module:'Backup',action:'Delete backup',targetType:'Database backup',targetReference:backup.file_name,reason:`Deleted ${backup.status} backup history${originalPath?' and recovery file':''}`,changedFields:['history','recoveryFile']};
    res.status(204).end();
  }catch(error){
    if(transactionStarted)await client.query('ROLLBACK').catch(()=>{});
    if(stagedPath&&originalPath&&existsSync(stagedPath))await fs.rename(stagedPath,originalPath).catch(()=>{});
    next(error);
  }finally{
    if(locked)await client.query("SELECT pg_advisory_unlock(hashtext('bdms_backup_operation'))").catch(()=>{});
    client.release();
  }
});

app.get('/api/backups/:backupId/download',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const backupId=String(req.params.backupId||'').trim();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(backupId))return res.status(400).json({error:'Invalid backup reference.'});
    const {rows}=await pool.query(`SELECT file_name,storage_path FROM backup_runs WHERE id=$1 AND status='Completed'`,[backupId]);
    const backup=rows[0];
    if(!backup?.storage_path)return res.status(404).json({error:'This backup file is no longer available.'});
    const target=path.resolve(backup.storage_path);
    if(!target.startsWith(`${backupStorageRoot}${path.sep}`)||!existsSync(target))return res.status(404).json({error:'This backup file is no longer available.'});
    req.audit={eventType:'Administration',module:'Backup',action:'Download stored backup',targetType:'Database backup',targetReference:backup.file_name,changedFields:[]};
    res.set('Cache-Control','no-store');
    res.download(target,backup.file_name);
  }catch(error){next(error)}
});

// ---- Scheduled copy to a PC: revocable keys + keyed download of the latest completed backup.
const pcBackupLimited=createAttemptLimiter({limit:30,windowMs:3600000});
async function readPcBackupKeys(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[PC_BACKUP_KEY_SETTING]);
  return normalizePcBackupKeys(rows[0]?.setting_value);
}
async function writePcBackupKeys(keys){
  await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
    ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[PC_BACKUP_KEY_SETTING,JSON.stringify({keys})]);
}
app.get('/api/backups/pc-keys',requireSuper,requireAdministrator,async(_req,res,next)=>{
  try{res.set('Cache-Control','no-store');res.json({keys:publicPcBackupKeys(await readPcBackupKeys())});}catch(error){next(error)}
});
app.post('/api/backups/pc-keys',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const keys=await readPcBackupKeys();
    if(keys.length>=PC_BACKUP_KEY_LIMIT)return res.status(409).json({error:`Revoke an unused PC key first (at most ${PC_BACKUP_KEY_LIMIT}).`});
    const {key,record}=createPcBackupKey({label:req.body?.label,createdBy:req.session.name||req.session.login});
    await writePcBackupKeys([...keys,record]);
    req.audit={eventType:'Security',module:'Backup',action:'Create PC backup key',targetType:'PC backup key',targetReference:`${record.label} (...${record.hint})`,changedFields:[]};
    res.set('Cache-Control','no-store');
    res.status(201).json({key,record:publicPcBackupKeys([record])[0]});
  }catch(error){next(error)}
});
app.delete('/api/backups/pc-keys/:keyId',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const keys=await readPcBackupKeys();
    const target=keys.find((item)=>item.id===String(req.params.keyId||''));
    if(!target)return res.status(404).json({error:'PC backup key not found.'});
    await writePcBackupKeys(keys.filter((item)=>item.id!==target.id));
    req.audit={eventType:'Security',module:'Backup',action:'Revoke PC backup key',targetType:'PC backup key',targetReference:`${target.label} (...${target.hint})`,changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});
app.get('/api/backups/pc-download/latest',async(req,res,next)=>{
  try{
    const address=auditIpAddress(req)||'unknown';
    res.set('Cache-Control','no-store');
    if(pcBackupLimited(address))return res.status(429).json({error:'Too many backup copy attempts. Try again in an hour.'});
    const keys=await readPcBackupKeys();
    const match=matchPcBackupKey(keys,req.get('x-backup-key'));
    if(!match){
      req.audit={eventType:'Security',module:'Backup',action:'Refuse PC backup copy',targetType:'Database backup',targetReference:'latest',actorLogin:'pc-backup',actorName:'Unknown PC',actorRole:'PC backup key',changedFields:[]};
      return res.status(401).json({error:'This PC backup key is not valid or has been revoked.'});
    }
    const {rows}=await pool.query(`SELECT id,file_name,storage_path,checksum,size_bytes FROM backup_runs
      WHERE status='Completed' AND storage_path<>'' ORDER BY completed_at DESC NULLS LAST,started_at DESC LIMIT 5`);
    const backup=rows.find((row)=>{const file=path.resolve(row.storage_path);return file.startsWith(`${backupStorageRoot}${path.sep}`)&&existsSync(file);});
    if(!backup)return res.status(404).json({error:'No completed backup is stored on the server yet. Run a backup or wait for the schedule.'});
    const usedAt=new Date().toISOString();
    await writePcBackupKeys(keys.map((item)=>item.id===match.id?{...item,lastUsedAt:usedAt,lastUsedIp:address}:item)).catch(()=>{});
    req.audit={eventType:'Administration',module:'Backup',action:'Copy backup to PC',targetType:'Database backup',targetReference:backup.file_name,
      actorLogin:`pc-backup:${match.hint}`,actorName:match.label,actorRole:'PC backup key',reason:`Copied ${backup.size_bytes} bytes to ${match.label}`,changedFields:[]};
    res.set('X-Backup-File',backup.file_name);
    res.set('X-Backup-Checksum',String(backup.checksum||''));
    res.set('X-Backup-Id',String(backup.id));
    res.download(path.resolve(backup.storage_path),backup.file_name);
  }catch(error){next(error)}
});

app.post('/api/backups/import/inspect',requireSuper,requireTrueSuperAdmin,async(req,res,next)=>{
  let filePath='';
  try{
    await prunePendingBackupImports();
    const contentLength=Number(req.get('content-length')||0);
    const maxBytes=2*1024*1024*1024;
    if(contentLength>maxBytes)return res.status(413).json({error:'Backup files larger than 2 GB must be restored with the server restore script.'});
    const originalName=String(req.get('x-backup-file-name')||'').replace(/[^a-z0-9._-]+/gi,'-').slice(0,180);
    if(!originalName.toLowerCase().endsWith('.ndjson.gz'))return res.status(400).json({error:'Select a Caliber Pulse .ndjson.gz backup file.'});
    await fs.mkdir(backupImportRoot,{recursive:true});
    const token=randomUUID();
    filePath=path.join(backupImportRoot,`${token}.ndjson.gz`);
    let received=0;
    const meter=new Transform({transform(chunk,_encoding,callback){
      received+=chunk.length;
      callback(received>maxBytes?Object.assign(new Error('Backup file exceeds the 2 GB upload limit.'),{status:413}):null,chunk);
    }});
    await pipeline(req,meter,createWriteStream(filePath));
    if(!received)throw Object.assign(new Error('The selected backup file is empty.'),{status:400});
    const [details,checksum]=await Promise.all([inspectBackupFile(filePath),sha256File(filePath)]);
    const expiresAt=Date.now()+30*60*1000;
    pendingBackupImports.set(token,{filePath,originalName,login:String(req.session.login||''),expiresAt,details,checksum,sizeBytes:received});
    req.audit={eventType:'Administration',module:'Backup',action:'Inspect imported backup',targetType:'Database backup',targetReference:originalName,reason:`Verified ${received} bytes; SHA-256 ${checksum}`,changedFields:[]};
    res.set('Cache-Control','no-store');
    res.json({token,fileName:originalName,sizeBytes:received,checksum,expiresAt:new Date(expiresAt).toISOString(),...details});
  }catch(error){
    if(filePath)await fs.rm(filePath,{force:true}).catch(()=>{});
    next(error);
  }
});

app.post('/api/backups/import/restore',requireSuper,requireTrueSuperAdmin,async(req,res,next)=>{
  const token=String(req.body?.token||'').trim();
  const pending=pendingBackupImports.get(token);
  try{
    if(String(req.body?.confirmation||'').trim()!=='RESTORE Caliber Pulse')return res.status(400).json({error:'Type RESTORE Caliber Pulse exactly to confirm the recovery operation.'});
    if(!pending||pending.expiresAt<Date.now()||pending.login!==String(req.session.login||''))return res.status(410).json({error:'This inspected backup has expired. Inspect the file again.'});
    const safety=await createStoredBackup({triggerType:'Pre-restore',actor:req.session,folderOverride:path.join(backupStorageRoot,'pre-restore')});
    const client=await pool.connect();
    let restored;
    let locked=false;
    try{
      const {rows:locks}=await client.query("SELECT pg_try_advisory_lock(hashtext('bdms_backup_operation')) AS locked");
      locked=Boolean(locks[0]?.locked);
      if(!locked)throw Object.assign(new Error('Another backup or restore is already running. Try again after it completes.'),{status:409});
      restored=await withoutRowSecurityRequest(()=>restoreDatabase({client,input:pending.filePath}));
    }finally{
      if(locked)await client.query("SELECT pg_advisory_unlock(hashtext('bdms_backup_operation'))").catch(()=>{});
      client.release();
    }
    pendingBackupImports.delete(token);
    await fs.rm(pending.filePath,{force:true}).catch(()=>{});
    req.audit={eventType:'Administration',module:'Backup',action:'Restore imported backup',targetType:'Database backup',targetReference:pending.originalName,reason:`Safety backup: ${safety.fileName}`,changedFields:Object.keys(restored.tables||{})};
    res.json({restored,safetyBackup:{fileName:safety.fileName,checksum:safety.checksum},signInAgain:true});
  }catch(error){
    if(pending&&pending.expiresAt<Date.now()){
      pendingBackupImports.delete(token);
      await fs.rm(pending.filePath,{force:true}).catch(()=>{});
    }
    next(error);
  }
});

app.get('/api/audit-events',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    const paged=String(req.query.paged||'').toLowerCase()==='true';
    const limit=Math.min(5000,Math.max(1,Number(req.query.limit)||1000));
    const beforeAt=String(req.query.beforeAt||'').trim();
    const beforeId=Number(req.query.beforeId)||0;
    const {fromDate,toDate}=auditDateRange(req.query);
    const params=[fromDate,toDate];
    const conditions=[
      `($1::date IS NULL OR occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata'))`,
      `($2::date IS NULL OR occurred_at < ((($2::date+1)::timestamp) AT TIME ZONE 'Asia/Kolkata'))`,
      AUDIT_VISIBLE_SCOPE_SQL,
    ];
    if(paged&&beforeAt&&beforeId){
      params.push(beforeAt,beforeId);
      conditions.push(`(occurred_at,id)<($${params.length-1}::timestamptz,$${params.length}::bigint)`);
    }
    params.push(paged?limit+1:limit);
    const limitParameter=`$${params.length}`;
    const where=`WHERE ${conditions.join(' AND ')}`;
    const {rows}=await pool.query(`SELECT ${AUDIT_EVENT_PROJECTION}
      FROM audit_events ${where} ORDER BY occurred_at DESC,id DESC LIMIT ${limitParameter}`,params);
    res.set('Cache-Control','no-store');
    if(!paged)return res.json(rows);
    const hasMore=rows.length>limit;
    const events=rows.slice(0,limit);
    const last=events.at(-1);
    let summary=null;
    if(String(req.query.summary||'').toLowerCase()==='true'){
      const {rows:summaryRows}=await pool.query(`SELECT COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE outcome='Failed')::int AS failed,
        COUNT(DISTINCT NULLIF(actor_login,''))::int AS users,
        COUNT(DISTINCT NULLIF(device_id,''))::int AS devices FROM audit_events
        WHERE ($1::date IS NULL OR occurred_at >= ($1::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
          AND ($2::date IS NULL OR occurred_at < ((($2::date+1)::timestamp) AT TIME ZONE 'Asia/Kolkata'))
          AND ${AUDIT_VISIBLE_SCOPE_SQL}`,[fromDate,toDate]);
      summary=summaryRows[0]||{total:0,failed:0,users:0,devices:0};
    }
    res.json({events,summary,range:{fromDate,toDate},hasMore,nextCursor:hasMore&&last?{beforeAt:last.occurredAt,beforeId:last.id}:null});
  }catch(error){next(error)}
});

app.get('/api/navigation-settings',requireSuper,async(_req,res,next)=>{
  try{
    const {rows}=await pool.query("SELECT setting_value FROM app_settings WHERE setting_key='mobile_navigation'");
    res.json(normalizeMobileNavigationVisibility(rows[0]?.setting_value||{}));
  }catch(error){next(error)}
});

app.get('/api/admin-locks',requireSuper,requireTrueSuperAdmin,async(_req,res,next)=>{
  try{
    res.set('Cache-Control','no-store');
    if(ADMIN_LOCK_POLICY_PAUSED)return res.json({paused:true,locked:false,incidents:[],accounts:[]});
    const incidents=await activeAdminLockIncidents();
    const {rows}=await pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Users & employees' ORDER BY created_at ASC`);
    const accounts=rows.map(row=>({id:row.id,...publicUserRecord(row.record_data)})).filter(row=>isLockableAdmin(row));
    res.json({paused:false,locked:incidents.length>0,incidents,accounts:incidents.length?accounts:[]});
  }catch(error){next(error)}
});

app.post('/api/admin-locks/unlock',requireSuper,requireTrueSuperAdmin,async(req,res,next)=>{
  try{
    if(ADMIN_LOCK_POLICY_PAUSED)return res.status(409).json({error:'Automatic ticket-based account locking is paused. Existing incidents are preserved and do not block login.'});
    await auditAdminLockIncidents();
    const result=await pool.query(`UPDATE admin_lock_incidents SET unlocked_at=NOW(),unlocked_by=$1 WHERE unlocked_at IS NULL`,[req.session.name||req.session.login||'Super Admin']);
    res.json({unlocked:result.rowCount});
  }catch(error){next(error)}
});

app.put('/api/navigation-settings',requireSuper,async(req,res,next)=>{
  try{
    const settings=normalizeMobileNavigationVisibility(req.body||{});
    await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ('mobile_navigation',$1::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[JSON.stringify(settings)]);
    res.json(settings);
  }catch(error){next(error)}
});

function canManageAllReportSchedules(session){
  return session?.role==='super'&&session?.permissions?.adminLevel!=='Manager';
}

async function readWhatsAppReportSettingsDetails(){
  const [{rows},approvals]=await Promise.all([
    pool.query('SELECT setting_value,updated_at FROM app_settings WHERE setting_key=$1',[WHATSAPP_REPORT_SETTING_KEY]),
    storedWhatsAppTemplateApprovals(),
  ]);
  const settings=normalizeWhatsAppReportSettings(rows[0]?.setting_value);
  return {settings,revision:rows[0]?new Date(rows[0].updated_at).toISOString():null,templateState:reportTemplateState(settings,approvals)};
}

registerWhatsAppReportSettingsApi(app,{
  requireSession,authorize:currentDashboardAuthorization,read:readWhatsAppReportSettingsDetails,
  save:async(settings,revision)=>{
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[WHATSAPP_REPORT_SETTING_KEY]);
      const {rows}=await client.query('SELECT updated_at FROM app_settings WHERE setting_key=$1',[WHATSAPP_REPORT_SETTING_KEY]);
      const currentRevision=rows[0]?new Date(rows[0].updated_at).toISOString():null;
      if(revision!==currentRevision)throw Object.assign(new Error('Report settings changed in another session. Reload before saving.'),{status:409});
      await client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
        ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[WHATSAPP_REPORT_SETTING_KEY,JSON.stringify(settings)]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK');throw error;}finally{client.release();}
  },
  syncTemplates:async(action)=>{
    const [settings,previous,env]=await Promise.all([storedWhatsAppReportSettings(),storedWhatsAppTemplateApprovals(),metaWhatsAppRuntimeEnv()]);
    const candidates=new Map(PURPOSE_OPTIONS.map(({key})=>{const template=requestedReportTemplate(key,settings);return [template.name,template];}));
    const templates=Object.fromEntries(candidates);
    const statuses=action==='submit'?await submitMetaWhatsAppTemplates({env,templates}):await metaWhatsAppTemplateStatuses({env,templates});
    const checkedAt=new Date().toISOString();
    const approvals={...previous,...Object.fromEntries([...candidates.keys()].map(name=>[name,{status:'NOT_SUBMITTED',checkedAt}]))};
    for(const template of statuses)approvals[template.name]={status:template.status,checkedAt};
    await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[WHATSAPP_APPROVAL_SETTING_KEY,JSON.stringify(approvals)]);
  },
});

async function reportScheduleScope(session,settings,{personal=false}={}){
  if(!personal&&canManageAllReportSchedules(session)){
    const {rows}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Hierarchy master' ORDER BY created_at ASC`);
    let roleSettings=normalizeHierarchyReportScheduleSettings(settings);
    for(const [key,designation] of Object.entries(HIERARCHY_REPORT_DESIGNATIONS)){
      const rule=hierarchyRuleForDesignation(rows,{key,...designation});
      if(rule)roleSettings=applyHierarchyDeliveryRule(roleSettings,key,rule);
    }
    return {canManageAll:true,allowedDesignationKeys:Object.keys(settings.designations||{}),allowedReports:DIRECTOR_REPORT_TITLES,roleSettings};
  }
  const user=await currentUserRecord(session);
  const resolved=resolveMobileAccess({user});
  const profile={...resolved,assignedRole:session?.assignedRole||resolved.assignedRole,permissions:{...resolved.permissions,...(session?.permissions||{})}};
  const designation=flowDesignationForUser(user,profile);
  if(!designation)return null;
  // The role default a user customises is the one the sender would use: the
  // administrator's schedule after any Hierarchy master days/times rule.
  const {rows:hierarchyRows}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Hierarchy master' ORDER BY created_at ASC`);
  const hierarchyRule=hierarchyRuleForDesignation(hierarchyRows,designation);
  const roleSettings=hierarchyRule?applyHierarchyDeliveryRule(settings,designation.key,hierarchyRule):normalizeHierarchyReportScheduleSettings(settings);
  return {
    canManageAll:false,
    allowedDesignationKeys:[designation.key],
    allowedReports:reportsAssignedToDesignation(roleSettings,designation.key),
    user,
    login:reportRecipientLogin(user)||String(session?.login||'').trim().toLowerCase(),
    name:String(user.employee||user.name||session?.name||user.login||'').trim(),
    roleSettings,
  };
}

function scopedReportScheduleSettings(settings,scope){
  if(scope.canManageAll)return scope.roleSettings||settings;
  const key=scope.allowedDesignationKeys[0];
  return {designations:{[key]:(scope.roleSettings||settings).designations[key]}};
}

async function reportScheduleResponse(scope,settings,extra={}){
  const designationKey=scope.allowedDesignationKeys[0];
  const userSchedule=scope.canManageAll?null:normalizeUserReportSchedule(await storedUserReportSchedule(scope.login),{designationKey,allowedReports:scope.allowedReports,roleSchedules:(scope.roleSettings||settings).designations[designationKey]?.schedules});
  return {
    settings:scopedReportScheduleSettings(settings,scope),
    canManageAll:scope.canManageAll,
    allowedDesignationKeys:scope.allowedDesignationKeys,
    allowedReports:scope.allowedReports,
    userName:scope.name||'',
    userLogin:scope.login||'',
    userSchedule,
    ...extra,
  };
}

app.get('/api/report-schedule-settings',requireSession,async(req,res,next)=>{
  try{
    const [{rows},settings]=await Promise.all([
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees' ORDER BY created_at ASC`),
      storedHierarchyReportScheduleSettings(),
    ]);
    const scope=await reportScheduleScope(req.session,settings,{personal:req.query.scope==='personal'});
    if(!scope)return res.status(403).json({error:'No report designation is assigned to this profile.'});
    const recipients={};
    for(const row of rows){
      const user=row.record_data||{};
      const designation=flowDesignationForUser(user,resolveMobileAccess({user}));
      const login=String(user.login||user.employee||user.name||'').trim().toLowerCase();
      if(!designation||!login||!scope.allowedDesignationKeys.includes(designation.key))continue;
      (recipients[designation.key]??=[]).push({login,name:String(user.employee||user.name||user.login||login).trim(),hasPhone:Boolean(String(user.phone||user.phoneNo||user.phoneNumber||'').trim())});
    }
    res.json(await reportScheduleResponse(scope,settings,{recipients}));
  }catch(error){next(error)}
});

app.put('/api/report-schedule-settings',requireSession,async(req,res,next)=>{
  try{
    const current=await storedHierarchyReportScheduleSettings();
    const scope=await reportScheduleScope(req.session,current,{personal:req.query.scope==='personal'});
    if(!scope)return res.status(403).json({error:'No report designation is assigned to this profile.'});
    const body=req.body&&typeof req.body==='object'?req.body:{};
    if(scope.canManageAll){
      // Administrators save the role defaults every user in that role starts from.
      const settings=normalizeHierarchyReportScheduleSettings({designations:{...(scope.roleSettings||current).designations,...body.designations}});
      for(const [key,designation] of Object.entries(settings.designations)){
        if(body.designations?.[key])designation.managedByReportSettings=true;
      }
      await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
        ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[
        HIERARCHY_REPORT_SCHEDULE_SETTING_KEY,JSON.stringify(settings),
      ]);
      return res.json(await reportScheduleResponse(await reportScheduleScope(req.session,settings),settings));
    }
    // Every other user saves a personal copy; the shared role default is never rewritten here.
    if(!scope.login)return res.status(400).json({error:'Your account has no login name, so a personal report schedule cannot be saved.'});
    const settingKey=userReportScheduleSettingKey(scope.login);
    if(body.resetToDefault===true||body.userSchedule===null){
      await pool.query('DELETE FROM app_settings WHERE setting_key=$1',[settingKey]);
    }else{
      const designationKey=scope.allowedDesignationKeys[0];
      const submitted=body.userSchedule&&typeof body.userSchedule==='object'?body.userSchedule:body.designations?.[designationKey];
      if(!submitted||typeof submitted!=='object')return res.status(400).json({error:'Your report schedule was not provided.'});
      const personal=normalizeUserReportSchedule({...submitted,designationKey,updatedAt:new Date().toISOString()},{designationKey,allowedReports:scope.allowedReports,roleSchedules:(scope.roleSettings||current).designations[designationKey]?.schedules});
      const validationError=userReportScheduleValidationError(personal);
      if(validationError)return res.status(400).json({error:validationError});
      await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
        ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[settingKey,JSON.stringify(personal)]);
    }
    res.json(await reportScheduleResponse(scope,current));
  }catch(error){next(error)}
});

app.get('/api/whatsapp-alert-history',requireSuper,async(req,res,next)=>{
  try{
    // Optional from/to (ISO) widen the window for usage reviews; without them the newest 1,000 rows are returned as before.
    const from=req.query?.from?new Date(String(req.query.from)):null,to=req.query?.to?new Date(String(req.query.to)):null;
    if((from&&Number.isNaN(from.getTime()))||(to&&Number.isNaN(to.getTime())))return res.status(400).json({error:'Enter valid from and to dates.'});
    const ranged=Boolean(from||to);
    const {rows}=await pool.query(`SELECT id,report_type AS "reportType",target_name AS "targetName",
      report_level AS "reportLevel",recipient_name AS "recipientName",recipient_phone AS "recipientPhone",
      status,created_at AS "createdAt" FROM whatsapp_alert_history
      WHERE ($1::timestamptz IS NULL OR created_at>=$1) AND ($2::timestamptz IS NULL OR created_at<$2)
      ORDER BY created_at DESC LIMIT $3`,[from,to,ranged?200000:1000]);
    res.json(rows);
  }catch(error){next(error)}
});

app.post('/api/whatsapp-alert-history',requireSuper,async(req,res,next)=>{
  try{
    const {reportType,targetName,reportLevel='',recipientName='',recipientPhone='',status='Prepared'}=req.body||{};
    if(!reportType||!targetName)return res.status(400).json({error:'Report type and target are required.'});
    const {rows}=await pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)
      RETURNING id,report_type AS "reportType",target_name AS "targetName",report_level AS "reportLevel",
        recipient_name AS "recipientName",recipient_phone AS "recipientPhone",status,created_at AS "createdAt"`,
      [reportType,targetName,reportLevel,recipientName,recipientPhone,status]);
    res.status(201).json(rows[0]);
  }catch(error){next(error)}
});

// The 4 a.m. run's last night and last pass (report-prebuild.mjs); null until the log books are set up further down.
const prebuildStats=()=>{try{return logBooks.reportPrebuild.stats();}catch{return null;}};
// The OT step reading (Stage 2b, ot-steps-api.mjs): readings held, the step thread, joins asked and failed.
const otStepsStats=()=>{try{return logBooks.otSteps.stats();}catch{return null;}};
app.get('/api/health',async(_req,res)=>{
  if(!databaseInitialized)return res.set('Retry-After','5').status(503).json({status:'starting',database:'initializing',transient:true,error:'The server is preparing scan entries. Please retry in a moment.',environmentLabel});
  try{
    const result=await pool.query('SELECT NOW() AS database_time');
    databaseReady=true;
    databaseError='';
    res.json({
      status:'ok',database:'connected',databaseTime:result.rows[0].database_time,commit:deploymentSha,scheduledJobsEnabled,environmentLabel,
      scanDuplicates:scanDuplicateFlags(),
      hotScanStorage:{enabled:process.env.MIS_SCAN_BLOB_ENABLED==='true',ready:scanBlobReady},
      // The line to HR Pulse and the Pulse HR grant check (server/services/hr-link.mjs, hr-attendance-access.mjs).
      hrLink:{...sharedHrLink().status(),grants:sharedHrGrantCheck().status()},
      pulseBreakdownCopy:pulseBreakdownMirror?(({readAt,ageSeconds,rows,fresh,lastError,lastTookMs,failuresInRow,nextReadAt,changes})=>({readAt,ageSeconds,rows,fresh,lastError,lastTookMs,failuresInRow,nextReadAt,changes}))(pulseBreakdownMirror.status()):{enabled:false},
      scanReading:(()=>{try{const s=bulkScanning.status();return {mode:s.mode,reading:s.reading,liveEngines:s.liveEngines,siteLanes:s.lanes.length,blocked:s.outages,entryReads:s.entryReadLane,entryReadSteps:s.entryReadSteps,savedCardNumberIndex:s.savedCardNumberIndex,logBookPeople:{state:s.logBookPeople?.state},progressReads:s.progressReadLane};}catch{return null;}})(),
      automaticMisVerification:{enabled:pulseTripVerification.status().enabled,connected:pulseTripVerification.status().connected,lastCheckedAt:pulseTripVerification.status().lastRun},
      crmAdminLockPolicyPaused:ADMIN_LOCK_POLICY_PAUSED,
      oemEmailSchedule:{enabled:scheduledJobsEnabled,mailConfigured:ticketEmailConfiguration().configured,timeZone:'Asia/Kolkata',hour:17},
      cdirRosterRevision,
      performance:{...releaseHealth.health(workflowTimings.snapshot()),databasePool:{total:pool.totalCount,idle:pool.idleCount,waiting:pool.waitingCount,connectionWaiting:workPriorityQueue?.connectionWaiting()??pool.waitingCount},vlbPageSteps:pageStepStats(),vlbPageReuse:pageReuseStatus(),readLane:readLane.status(),reportLane:reportLane.stats(),attendanceCache:attendanceAnswerCache.stats(),attendanceAnswers:attendanceReadyAnswers.stats(),attendanceDays:attendanceDayPieces.stats(),otDays:otDayCards.stats(),attendanceReads:attendanceReadTimes.stats(),otReads:otWeekReadTimes.stats(),requestFeedCache:requestFeedCache.stats,slowRequestThresholdMs,prebuild:prebuildStats(),otSteps:otStepsStats()},
    });
  }catch(error){
    databaseReady=false;
    databaseError=error instanceof Error?error.message:'Database connection failed.';
    res.status(503).json({status:'degraded',database:'disconnected',error:databaseError,environmentLabel});
  }
});

async function passwordResetTemplateStatus(env){
  const templateName=META_WORKFLOW_TEMPLATES.passwordResetOtp.name;
  const reportSettings=env.WHATSAPP_REPORT_SETTINGS||normalizeWhatsAppReportSettings();
  if(env.META_WHATSAPP_DELIVERY_PAUSED==='true'||!whatsappPurposeEnabled(reportSettings,'passwordResetOtp'))
    return {name:templateName,status:'PAUSED',detail:'Switched off in Report settings. Turn on WhatsApp delivery and "Password reset OTPs".'};
  if(!env.META_WHATSAPP_BUSINESS_ACCOUNT_ID)return {name:templateName,status:'UNKNOWN',detail:'Add the WhatsApp Business Account ID to check template approval.'};
  try{
    const templates=await metaWhatsAppTemplateStatuses({env});
    const template=templates.find((item)=>item.name===templateName);
    return template?{name:templateName,status:String(template.status||'UNKNOWN'),detail:''}
      :{name:templateName,status:'MISSING',detail:'Template not found in Meta. Save the settings again to submit it.'};
  }catch(error){return {name:templateName,status:'UNKNOWN',detail:String(error?.message||'Template lookup failed.').slice(0,200)}}
}

app.get('/api/whatsapp/status',requireSuper,async(_req,res)=>{
  try{
    const env=await metaWhatsAppRuntimeEnv();
    res.json({...await metaWhatsAppStatus({env}),otpTemplate:await passwordResetTemplateStatus(env),settings:await publicWhatsAppSettings()});
  }
  catch(error){res.status(503).json({configured:true,connected:false,error:error instanceof Error?error.message:'Meta WhatsApp connection failed.'})}
});

app.get('/api/whatsapp/settings',requireSuper,requireWhatsAppAdministrator,async(_req,res,next)=>{
  try{res.json(await publicWhatsAppSettings())}
  catch(error){next(error)}
});

app.post('/api/whatsapp/register',requireSuper,requireWhatsAppAdministrator,async(req,res,next)=>{
  req.audit={eventType:'Integration',module:'WhatsApp Integration',action:'Register Meta WhatsApp number',targetType:'WhatsApp phone number',changedFields:[]};
  try{res.json(await registerMetaWhatsAppPhone({pin:req.body?.pin},{env:await metaWhatsAppRuntimeEnv()}))}
  catch(error){next(error)}
});

app.put('/api/whatsapp/settings',requireSuper,requireWhatsAppAdministrator,async(req,res,next)=>{
  try{
    const current=await storedWhatsAppSettings();
    const nextSettings={...current};
    if(Object.prototype.hasOwnProperty.call(req.body||{},'provider'))nextSettings.provider=String(req.body.provider||'meta').trim().toLowerCase()==='fast2sms'?'fast2sms':'meta';
    if(Object.prototype.hasOwnProperty.call(req.body||{},'providerApiKey'))nextSettings.providerApiKey=String(req.body.providerApiKey||'').trim();
    if(Object.prototype.hasOwnProperty.call(req.body||{},'phoneNumberId'))nextSettings.phoneNumberId=String(req.body.phoneNumberId||'').replace(/\D/g,'').trim();
    if(Object.prototype.hasOwnProperty.call(req.body||{},'accessToken'))nextSettings.accessToken=String(req.body.accessToken||'').trim();
    if(Object.prototype.hasOwnProperty.call(req.body||{},'businessAccountId'))nextSettings.businessAccountId=String(req.body.businessAccountId||'').replace(/\D/g,'').trim();
    if(Object.prototype.hasOwnProperty.call(req.body||{},'graphVersion'))nextSettings.graphVersion=String(req.body.graphVersion||'v25.0').trim()||'v25.0';
    if(!nextSettings.phoneNumberId)return res.status(400).json({error:'Meta WhatsApp phone number ID is required.'});
    if(nextSettings.provider==='fast2sms'&&!nextSettings.providerApiKey)return res.status(400).json({error:'Fast2SMS WhatsApp API key is required.'});
    if(nextSettings.provider!=='fast2sms'&&!nextSettings.accessToken)return res.status(400).json({error:'Meta WhatsApp access token is required.'});
    const candidateEnv={
      ...process.env,
      WHATSAPP_PROVIDER:nextSettings.provider||'meta',
      FAST2SMS_WHATSAPP_API_KEY:nextSettings.providerApiKey||'',
      META_WHATSAPP_PHONE_NUMBER_ID:nextSettings.phoneNumberId,
      META_WHATSAPP_ACCESS_TOKEN:nextSettings.accessToken,
      META_WHATSAPP_BUSINESS_ACCOUNT_ID:nextSettings.businessAccountId||'',
      META_GRAPH_VERSION:nextSettings.graphVersion,
    };
    await metaWhatsAppStatus({env:candidateEnv});
    await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[
      WHATSAPP_SETTING_KEY,JSON.stringify(nextSettings),
    ]);
    let templateSync;
    try{
      const templates=await submitMetaWhatsAppTemplates({env:candidateEnv});
      templateSync={ok:true,total:templates.length,approved:templates.filter((template)=>template.status==='APPROVED').length,pending:templates.filter((template)=>template.status!=='APPROVED').length};
    }catch(error){
      templateSync={ok:false,error:String(error?.message||'Meta template synchronization failed.').slice(0,300)};
    }
    res.json({...await publicWhatsAppSettings(),templateSync});
  }catch(error){next(error)}
});

app.post('/api/whatsapp/send',requireSuper,async(req,res,next)=>{
  const {reportType,targetName,reportLevel='',recipientName='',recipientPhone='',message=''}=req.body||{};
  if(!reportType||!targetName||!recipientPhone||!message)
    return res.status(400).json({error:'Report type, target, recipient phone, and message are required.'});
  // The same report also goes to the recipient's Telegram, found by their phone number.
  const telegramChat=await telegramChatForPhone(recipientPhone).catch(()=>'');
  const telegramSent=telegramChat?await sendReportToTelegram(telegramChat,`${reportType}\n${targetName}\n\n${message}`,'manualReports'):false;
  try{
    const result=await sendMetaWhatsAppTemplate({
      to:recipientPhone,
      templateKey:'consolidatedRequestReport',purpose:'manualReports',
      parameters:[message],context:{site:String(req.body.site||'').trim()||(/site/i.test(reportType)?targetName:'Multiple sites — see report scope'),report:{title:reportType,summary:message}},
    },{env:await metaWhatsAppRuntimeEnv()});
    const {rows}=await pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)
      RETURNING id,report_type AS "reportType",target_name AS "targetName",report_level AS "reportLevel",
        recipient_name AS "recipientName",recipient_phone AS "recipientPhone",status,created_at AS "createdAt"`,
      [reportType,targetName,reportLevel,recipientName,result.recipient,reportDeliveryStatus(true,telegramSent)]);
    res.status(201).json({...rows[0],messageId:result.messageId});
  }catch(error){
    if(telegramSent){
      const {rows}=await pool.query(`INSERT INTO whatsapp_alert_history
        (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)
        RETURNING id,report_type AS "reportType",target_name AS "targetName",report_level AS "reportLevel",
          recipient_name AS "recipientName",recipient_phone AS "recipientPhone",status,created_at AS "createdAt"`,
        [reportType,targetName,reportLevel,recipientName,recipientPhone,`Sent by Telegram. WhatsApp failed: ${String(error?.message||'').slice(0,120)}`]).catch(()=>({rows:[{}]}));
      return res.status(201).json(rows[0]);
    }
    try{await pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
      [reportType,targetName,reportLevel,recipientName,recipientPhone,'Failed'])}catch(historyError){console.error('Could not record failed WhatsApp delivery.',historyError)}
    const status=Number(error?.status)>=400&&Number(error?.status)<500?400:502;
    res.status(status).json({error:error instanceof Error?error.message:'WhatsApp delivery failed.'});
  }
});

app.get('/api/telegram/status',requireSuper,requireWhatsAppAdministrator,async(_req,res)=>{
  try{
    const group=await telegramGroupSettings();
    const status=await telegramStatus({env:{...process.env,TELEGRAM_DEFAULT_CHAT_ID:group.chatId}});
    const [webhook,{rows}]=await Promise.all([
      ensureTelegramWebhook(publicBaseUrl()).catch(error=>({registered:false,lastError:error.message})),
      pool.query('SELECT COUNT(*)::int AS count FROM telegram_user_links'),
    ]);
    res.json({...status,webhook,linkedUsers:rows[0].count});
  }
  catch(error){res.status(503).json({configured:true,connected:false,error:error instanceof Error?error.message:'Telegram connection failed.'})}
});

// Invites every connected Admin and Super Admin who is not yet in the admin group.
app.get('/api/telegram/site-groups',requireSuper,requireWhatsAppAdministrator,async(_req,res,next)=>{
  try{
    const [groups,users]=await Promise.all([telegramSiteGroups(),telegramLinkedSiteUsers()]);
    const invitations=await telegramInvitationRecords();
    res.set('Cache-Control','no-store');
    res.json({groups:TELEGRAM_SITES.map(site=>({...groups.find(group=>group.site===site),site,
      linkedUsers:users.filter(({user})=>telegramUserHasSite(user,site)).length,
      invitations:telegramInvitationSummary(users.filter(({user})=>telegramUserHasSite(user,site)).map(user=>user.chatId),
        invitations.get(groups.find(group=>group.site===site)?.chatId)||new Map())})),
      unassignedUsers:users.filter(({user})=>!TELEGRAM_SITES.some(site=>telegramUserHasSite(user,site))).length});
  }catch(error){next(error)}
});

app.post('/api/telegram/site-groups/invite',requireSuper,requireWhatsAppAdministrator,async(req,res,next)=>{
  try{
    const site=telegramSiteName(req.body?.site);
    const group=(await telegramSiteGroups()).find(value=>value.site===site);
    if(!group)return res.status(409).json({error:'Register this site group in Telegram first.'});
    await telegramSiteGroupDetails(group.chatId);
    const users=(await telegramLinkedSiteUsers()).filter(({user})=>telegramUserHasSite(user,site));
    const key=chatId=>`telegram_site_invite:${group.chatId}:${chatId}`;
    const results=await telegramInvitationBatch({chatIds:users.map(user=>user.chatId),
      read:async()=> (await telegramInvitationRecords()).get(group.chatId)||new Map(),
      claim:async chatId=> (await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at)
        VALUES ($1,'{"status":"Sending"}'::jsonb,NOW()) ON CONFLICT (setting_key) DO NOTHING RETURNING setting_key`,[key(chatId)])).rowCount===1,
      send:chatId=>inviteUserToTelegramSite(group,chatId),
      finish:async(chatId,status)=>{await pool.query(`UPDATE app_settings SET setting_value=$2::jsonb,updated_at=NOW() WHERE setting_key=$1`,
        [key(chatId),JSON.stringify({status})])},
    });
    req.audit={eventType:'Integration',module:'Telegram',action:'Invite assigned site users',targetReference:site,
      reason:`Invited ${results.invited}; already joined ${results.alreadyMember}; failed ${results.failed}`};
    res.json(results);
  }catch(error){next(error)}
});

app.post('/api/telegram/site-groups/test',requireSuper,requireWhatsAppAdministrator,async(req,res,next)=>{
  try{
    const group=(await telegramSiteGroups()).find(value=>value.site===telegramSiteName(req.body?.site));
    if(!group)return res.status(409).json({error:'Register this site group in Telegram first.'});
    await sendTelegramText({chatId:group.chatId,message:`Caliber Pulse • ${group.site}\nProduction, Maintenance, MIS and the site head can share updates and reply here.`});
    req.audit={eventType:'Integration',module:'Telegram',action:'Send site group test',targetReference:group.site};
    res.json({sent:true});
  }catch(error){next(error)}
});

app.get('/api/telegram/site-groups/export',requireSuper,requireWhatsAppAdministrator,async(_req,res,next)=>{
  try{
    const [users,groups]=await Promise.all([telegramLinkedSiteUsers(),telegramSiteGroups()]);
    res.set('Cache-Control','no-store');
    res.json({generatedAt:new Date().toISOString(),rows:telegramSiteExport(users,groups)});
  }catch(error){next(error)}
});

app.post('/api/telegram/site-groups/campaign',requireSuper,requireWhatsAppAdministrator,async(req,res,next)=>{
  try{
    const campaign=telegramSiteCampaignId(req.body?.campaign);
    if(!campaign)return res.status(400).json({error:'Select one of the configured one-time invitation campaigns.'});
    const [users,groups]=await Promise.all([telegramLinkedSiteUsers(),telegramSiteGroups()]);
    if(TELEGRAM_SITES.some(site=>!groups.find(group=>group.site===site)?.inviteLink))return res.status(409).json({error:'All eight site groups need their existing invitation links before sending.'});
    for(const group of groups)await telegramSiteGroupDetails(group.chatId);
    const recipients=telegramCampaignRecipients(users,groups);
    const prefix=`telegram_site_campaign:${campaign}:`;
    const result=await telegramCampaignBatch({campaign,recipients,
      read:async()=>{const {rows}=await pool.query('SELECT setting_key,setting_value FROM app_settings WHERE setting_key LIKE $1',[`${prefix}%`]);return new Map(rows.map(row=>[row.setting_key.slice(prefix.length),row.setting_value]))},
      claim:async recipient=>(await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW()) ON CONFLICT (setting_key) DO NOTHING RETURNING setting_key`,[`${prefix}${recipient.chatId}`,JSON.stringify({status:'Sending',reason:'Delivery attempt claimed; confirmation pending.'})])).rowCount===1,
      send:recipient=>sendTelegramText({chatId:recipient.chatId,message:telegramCampaignMessage(recipient)}),
      finish:async(recipient,value)=>{await pool.query('UPDATE app_settings SET setting_value=$2::jsonb,updated_at=NOW() WHERE setting_key=$1',[`${prefix}${recipient.chatId}`,JSON.stringify(value)])},
    });
    req.audit={eventType:'Integration',module:'Telegram',action:'Send one-time site joining campaign',targetReference:campaign,reason:`Sent ${result.sent}; failed ${result.failed}; uncertain ${result.uncertain}`};
    res.json(result);
  }catch(error){next(error)}
});

app.post('/api/telegram/admin-group/invite',requireSuper,requireWhatsAppAdministrator,async(req,res)=>{
  req.audit={eventType:'Integration',module:'Telegram',action:'Invite administrators to admin group',targetType:'Telegram group',changedFields:[]};
  if(!telegramConfiguration().configured)return res.status(400).json({error:'Telegram is not configured.'});
  try{
    await telegramAdminGroupInviteLink();
  }catch(error){
    return res.status(409).json({error:`The bot could not create the group invite. In Telegram, make CALIBER PULSE an admin of the group with "Invite users via link" allowed. (${error.message})`});
  }
  const {rows}=await pool.query('SELECT login,chat_id AS "chatId" FROM telegram_user_links');
  const results={invited:0,alreadyMember:0,notAdmin:0,failed:0};
  for(const {login,chatId} of rows){
    const user=await bdmsUserRecord(login);
    if(!user||!isBdmsAdministrator(user)){results.notAdmin++;continue}
    try{(await inviteAdministratorToTelegramGroup(login,chatId))==='Invited'?results.invited++:results.alreadyMember++}
    catch(error){results.failed++;console.error(`Telegram admin group invite failed for ${login}:`,error.message)}
  }
  req.audit.reason=`Invited ${results.invited}, already in group ${results.alreadyMember}, failed ${results.failed}`;
  res.json(results);
});

app.post('/api/telegram/test',requireSuper,requireWhatsAppAdministrator,async(req,res)=>{
  req.audit={eventType:'Integration',module:'WhatsApp Integration',action:'Send Telegram test message',targetType:'Telegram group',changedFields:[]};
  if(!telegramConfiguration().configured)return res.status(400).json({error:'Telegram is not configured. Add TELEGRAM_BOT_TOKEN and TELEGRAM_DEFAULT_CHAT_ID in Azure.'});
  try{
    const result=await sendTelegramText({chatId:(await telegramGroupSettings()).chatId,message:`Caliber Pulse test message\nTelegram alerts are connected.\nSent by ${req.session?.login||'administrator'} at ${reportDateTime(new Date())} IST`});
    res.status(201).json(result);
  }catch(error){res.status(502).json({error:error instanceof Error?error.message:'Telegram delivery failed.'})}
});

const sessionLogin=(req)=>String(req.session?.login||'').trim().toLowerCase();

const TELEGRAM_REQUIREMENT_SETTING_KEY='telegram_required';
async function storedTelegramRequirement(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[TELEGRAM_REQUIREMENT_SETTING_KEY]);
  return normalizeTelegramRequirement(rows[0]?.setting_value);
}

// Public, reusable entry point. Account linking remains authenticated and
// uses its existing one-time personal token; this link grants no data access.
app.get('/join/bdms',async(_req,res)=>{
  res.set('Cache-Control','no-store');
  try{
    if(!telegramConfiguration().botToken)return res.status(503).send('Telegram is unavailable. Please open pulse.cmll.in and contact your administrator.');
    res.redirect(302,telegramChatbotLink(await telegramBotUsername()));
  }catch{res.status(503).send('Telegram is temporarily unavailable. Please try again or open pulse.cmll.in.');}
});

app.get('/api/telegram/me',requireSession,async(req,res,next)=>{
  try{
    req.audit=false;
    const [{rows},requirement]=await Promise.all([
      pool.query(`SELECT telegram_username AS "username",linked_at AS "linkedAt" FROM telegram_user_links WHERE login=$1`,[sessionLogin(req)]),
      storedTelegramRequirement(),
    ]);
    const available=Boolean(telegramConfiguration().botToken);
    res.set('Cache-Control','no-store');
    res.json({available,linked:Boolean(rows[0]),required:telegramRequiredFor(requirement,sessionLogin(req),{botConfigured:available}),...(rows[0]||{})});
  }catch(error){next(error)}
});

// Every user with their Telegram status, for the requirement and exemption list.
app.get('/api/telegram/settings',requireSuper,requireWhatsAppAdministrator,async(_req,res,next)=>{
  try{
    const [requirement,{rows:users},{rows:links}]=await Promise.all([
      storedTelegramRequirement(),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees' ORDER BY created_at ASC`),
      pool.query(`SELECT login,telegram_username AS "username",linked_at AS "linkedAt" FROM telegram_user_links`),
    ]);
    const linked=new Map(links.map(link=>[link.login,link]));
    const seen=new Set();
    const list=users.map(({record_data})=>record_data||{}).map(user=>{
      const login=String(user.login||'').trim().toLowerCase();
      if(!login||seen.has(login))return null;
      seen.add(login);
      const profile=resolveMobileAccess({user});
      return {login,name:String(user.employee||user.login||''),site:String(user.site||user.location||''),
        role:profile.sessionRole==='super'?String(user.designation||profile.permissions?.adminLevel||'Administrator'):String(profile.assignedRole||user.userType||''),
        linked:linked.has(login),username:linked.get(login)?.username||'',linkedAt:linked.get(login)?.linkedAt||null,
        exempt:requirement.exemptLogins.includes(login)};
    }).filter(Boolean);
    res.set('Cache-Control','no-store');
    res.json({...requirement,users:list});
  }catch(error){next(error)}
});

app.put('/api/telegram/settings',requireSuper,requireWhatsAppAdministrator,async(req,res,next)=>{
  try{
    const before=await storedTelegramRequirement();
    const updated={...before,...normalizeTelegramRequirement({enabled:req.body?.enabled??before.enabled,exemptLogins:req.body?.exemptLogins??before.exemptLogins})};
    await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[TELEGRAM_REQUIREMENT_SETTING_KEY,JSON.stringify(updated)]);
    req.audit={eventType:'Integration',module:'Telegram',action:'Save Telegram login requirement',targetType:'Telegram requirement',targetReference:updated.enabled?'Required at login':'Optional',
      changedFields:[
        ...(before.enabled!==updated.enabled?[{field:'Require Telegram at login',before:before.enabled?'On':'Off',after:updated.enabled?'On':'Off'}]:[]),
        ...(before.exemptLogins.join(', ')!==updated.exemptLogins.join(', ')?[{field:'Exempt users',before:before.exemptLogins.join(', ')||'None',after:updated.exemptLogins.join(', ')||'None'}]:[]),
      ]};
    res.json(updated);
  }catch(error){next(error)}
});

app.post('/api/telegram/link',requireSession,async(req,res,next)=>{
  req.audit={eventType:'Integration',module:'Telegram',action:'Start Telegram connection',targetType:'User',targetReference:sessionLogin(req),changedFields:[]};
  if(!telegramConfiguration().botToken)return res.status(503).json({error:'Telegram is not set up yet. Please contact the administrator.'});
  try{
    const login=sessionLogin(req);
    if(!login)return res.status(400).json({error:'Your login name is missing.'});
    const token=newTelegramLinkToken();
    await pool.query(`DELETE FROM telegram_link_tokens WHERE login=$1 OR expires_at<NOW()`,[login]);
    await pool.query(`INSERT INTO telegram_link_tokens (token,login,expires_at) VALUES ($1,$2,NOW()+INTERVAL '15 minutes')`,[token,login]);
    res.json({url:`https://t.me/${await telegramBotUsername()}?start=${token}`});
  }catch(error){next(error)}
});

app.delete('/api/telegram/link',requireSession,async(req,res,next)=>{
  req.audit={eventType:'Integration',module:'Telegram',action:'Disconnect Telegram',targetType:'User',targetReference:sessionLogin(req),changedFields:[]};
  try{
    await pool.query('DELETE FROM telegram_user_links WHERE login=$1',[sessionLogin(req)]);
    await saveTelegramOnUserRecord(sessionLogin(req),null);
    res.json({linked:false});
  }catch(error){next(error)}
});

app.get('/api/telegram/links',requireSuper,requireWhatsAppAdministrator,async(_req,res,next)=>{
  try{
    const {rows}=await pool.query(`SELECT l.login,l.telegram_username AS "username",l.linked_at AS "linkedAt",
        COALESCE(NULLIF(m.record_data->>'employee',''),l.login) AS "name",COALESCE(m.record_data->>'site','') AS "site"
      FROM telegram_user_links l
      LEFT JOIN LATERAL (SELECT record_data FROM master_records WHERE master_name='Users & employees'
        AND lower(trim(record_data->>'login'))=l.login LIMIT 1) m ON TRUE
      ORDER BY l.linked_at DESC`);
    res.set('Cache-Control','no-store');
    res.json(rows);
  }catch(error){next(error)}
});

// Preview never sends a Telegram message.
app.post('/api/telegram/bdms-chatbot/preview',requireSession,async(req,res,next)=>{
  try{
    if(typeof req.body?.text!=='string'||req.body.text.length>300)return res.status(400).json({error:'Enter a question of up to 300 characters.'});
    res.set('Cache-Control','no-store');
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization||!bdmsChatCanRead(authorization.session))return res.status(403).json({error:'Your BDMS role does not permit breakdown queries.'});
    const flow=bdmsChatFlow(req.body.text,req.body.language,authorization.session);
    const result=flow.query?await telegramBdmsPilotAnswer(req.session,req.body.text,flow.language,req.body.context):{text:flow.text,keyboard:flow.keyboard,context:{}};
    res.json({...flow,...result,preview:true});
  }catch(error){next(error)}
});

// Telegram calls this for every message sent to the bot. It is public, so it is
// authenticated by the secret header Telegram echoes back from setWebhook.
app.post('/api/telegram/webhook',async(req,res)=>{
  req.audit=false;
  const secret=telegramWebhookSecret();
  if(!secret||req.get('x-telegram-bot-api-secret-token')!==secret)return res.sendStatus(401);
  res.sendStatus(200);
  const update=parseTelegramUpdate(req.body);
  const reply=(chatId,text)=>sendTelegramText({message:text,chatId}).catch(error=>console.error('Telegram reply failed.',error.message));
  try{
    if(update.kind==='blocked')await disconnectTelegramChat(update.chatId);
    else if(update.kind==='stop'){
      await disconnectTelegramChat(update.chatId);
      await reply(update.chatId,'Caliber Pulse alerts are turned off for this Telegram account. To turn them on again, open pulse.cmll.in, click your profile icon and choose Connect Telegram.');
    }else if(update.kind==='start'&&update.token){
      const {rows}=await pool.query(`DELETE FROM telegram_link_tokens WHERE token=$1 AND expires_at>NOW() RETURNING login`,[update.token]);
      if(!rows[0])return await reply(update.chatId,'This connection link has expired. Open pulse.cmll.in, click your profile icon and choose Connect Telegram again.');
      await pool.query(`INSERT INTO telegram_user_links (login,chat_id,telegram_username,linked_at) VALUES ($1,$2,$3,NOW())
        ON CONFLICT (login) DO UPDATE SET chat_id=EXCLUDED.chat_id,telegram_username=EXCLUDED.telegram_username,linked_at=NOW()`,[rows[0].login,update.chatId,update.username]);
      const user=await saveTelegramOnUserRecord(rows[0].login,{chatId:update.chatId,username:update.username})||{};
      await appendBackendProcessAudit({module:'Telegram',action:'Connect Telegram',targetReference:rows[0].login,reason:'User confirmed the connection in Telegram.'}).catch(()=>{});
      const profile=resolveMobileAccess({user});
      const role=profile.sessionRole==='super'?user.designation||profile.permissions?.adminLevel||'Administrator':profile.assignedRole||'User';
      const location=String(user.site||user.location||'').replace(/\s*\|\s*/g,', ')||'All locations';
      await reply(update.chatId,`Connected to Caliber Pulse.\nName: ${user.employee||rows[0].login}\nLogin: ${String(user.login||rows[0].login).toUpperCase()}\nRole: ${role}\nLocation: ${location}\n\nYou will now receive your Caliber Pulse alerts here, as on WhatsApp.\nSend /stop at any time to turn them off.`);
      if(isBdmsAdministrator(user))await inviteAdministratorToTelegramGroup(rows[0].login,update.chatId)
        .catch(error=>console.error('Telegram admin group invite failed.',error.message));
    }else if(update.kind==='registerSite'){
      const {rows}=await pool.query('SELECT login FROM telegram_user_links WHERE chat_id=$1',[update.userId]);
      const users=await Promise.all(rows.map(({login})=>bdmsUserRecord(login)));
      const member=await telegramChatMemberStatus(update.groupChatId,update.userId);
      if(!users.some(user=>user&&isBdmsAdministrator(user))||!['creator','administrator'].includes(member))
        return await reply(update.groupChatId,'A connected Caliber Pulse administrator who administers this Telegram group must register it.');
      const site=telegramSiteName(update.site);
      if(!site)return await reply(update.groupChatId,`Choose a Caliber Pulse site: ${TELEGRAM_SITES.join(', ')}.`);
      if(update.groupChatId===(await telegramGroupSettings()).chatId)return await reply(update.groupChatId,'Keep Caliber Pulse Admin Alert for management. Register a separate site group.');
      try{
        const details=await telegramSiteGroupDetails(update.groupChatId);
        const inviteLink=await createTelegramJoinRequestLink(update.groupChatId,{name:`Caliber Pulse ${site}`});
        await registerTelegramSiteGroup({site,chatId:update.groupChatId,title:details.title,inviteLink});
        await appendBackendProcessAudit({module:'Telegram',action:'Register site group',targetReference:site,reason:`Registered by ${rows.map(row=>row.login).join(', ')}`});
        await reply(update.groupChatId,`Linked to ${site}. In Caliber Pulse → Meta API setup → Site groups, choose Invite assigned users. Join requests are checked against current Caliber Pulse site assignments.`);
      }catch(error){await reply(update.groupChatId,error.message)}
    }else if(update.kind==='joinRequest'){
      const siteGroup=(await telegramSiteGroups()).find(group=>group.chatId===update.groupChatId);
      if(siteGroup){
        const {rows}=await pool.query('SELECT login FROM telegram_user_links WHERE chat_id=$1',[update.userId]);
        const users=await Promise.all(rows.map(({login})=>bdmsUserRecord(login)));
        const approved=users.some(user=>telegramUserHasSite(user,siteGroup.site));
        await answerTelegramJoinRequest(update.groupChatId,update.userId,approved);
        await appendBackendProcessAudit({module:'Telegram',action:approved?'Approve site group join request':'Decline site group join request',
          targetReference:siteGroup.site,reason:approved?'Connected user assigned to this site':'No connected account assigned to this site'}).catch(()=>{});
        if(!approved)await reply(update.userChatId,`You must connect Telegram from your Caliber Pulse profile and be assigned to ${siteGroup.site} to join this group.`);
        return;
      }
      // Only Caliber Pulse administrators who connected their Telegram may join the admin group.
      const group=await telegramGroupSettings();
      if(update.groupChatId!==group.chatId)return;
      const {rows}=await pool.query('SELECT login FROM telegram_user_links WHERE chat_id=$1',[update.userId]);
      const users=await Promise.all(rows.map(({login})=>bdmsUserRecord(login)));
      const approved=users.some(user=>user&&isBdmsAdministrator(user));
      await answerTelegramJoinRequest(update.groupChatId,update.userId,approved);
      await appendBackendProcessAudit({module:'Telegram',action:approved?'Approve admin group join request':'Decline admin group join request',
        targetReference:rows.map(({login})=>login).join(', ')||`Telegram user ${update.userId}`,reason:approved?'Caliber Pulse administrator':'Not a connected Caliber Pulse administrator'}).catch(()=>{});
      if(!approved)await reply(update.userChatId,'The Caliber Pulse ADMIN ALERT group is only for Caliber Pulse administrators. Your request was declined.');
    }else if(update.kind==='migrated'){
      await followTelegramGroupMigration(update.groupChatId,update.newChatId);
      await migrateTelegramSiteGroup(update.groupChatId,update.newChatId);
    }else if(update.kind==='start'||update.kind==='text'){
      if(process.env.TELEGRAM_BDMS_CHATBOT_ENABLED!=='false'){
        const {rows:linkedAccounts}=await pool.query('SELECT login FROM telegram_user_links WHERE chat_id=$1',[update.chatId]);
        const accountKey=`telegram_bdms_chat_account:${update.chatId}`;
        const {rows:accountSettings}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[accountKey]);
        const choice=telegramBdmsAccountChoice({links:linkedAccounts,text:req.body.message?.text,selectedLogin:accountSettings[0]?.setting_value?.login});
        if(choice.kind==='unlinked')return await reply(update.chatId,'This Telegram chat has no connected BDMS account. Open pulse.cmll.in, click your profile and choose Connect Telegram, then open the supplied bot link and tap Start.');
        if(choice.kind==='choose')return await sendTelegramText({chatId:update.chatId,message:'Select your linked BDMS account to use for chatbot queries. / चैटबॉट के लिए अपना BDMS खाता चुनें।',replyMarkup:{keyboard:choice.logins.map(login=>[`/account ${login}`]),resize_keyboard:true}});
        const links=[{login:choice.login}];
        await pool.query(`INSERT INTO app_settings (setting_key,setting_value) VALUES ($1,$2::jsonb) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value`,[accountKey,JSON.stringify({login:choice.login})]);
        const allowed=String(process.env.TELEGRAM_BDMS_CHATBOT_PILOT_LOGINS||'').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
        if(allowed.length&&!allowed.includes(String(links[0].login).toLowerCase()))return await reply(update.chatId,'The BDMS chatbot is not enabled for your login yet.');
        const user=await bdmsUserRecord(links[0].login);
        if(!user)return await reply(update.chatId,'Your BDMS account is no longer available.');
        const profile=resolveMobileAccess({user});
        const session={...dashboardSessionFromProfile(profile),login:links[0].login};
        const key=`telegram_bdms_chat_language:${links[0].login}`;
        const {rows:settings}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[key]);
        const authorization=await currentDashboardAuthorization(session);
        if(!authorization||!bdmsChatCanRead(authorization.session))return await reply(update.chatId,'Your current BDMS role does not permit breakdown queries.');
        const flow=bdmsChatFlow(choice.changed||/^\/account\s/i.test(req.body.message?.text||'')?'/start':req.body.message?.text||'/menu',settings[0]?.setting_value?.language,authorization.session);
        const result=flow.query?await telegramBdmsPilotAnswer(session,req.body.message?.text,flow.language,settings[0]?.setting_value?.context):{text:flow.text,keyboard:flow.keyboard,context:{}};
        await pool.query(`INSERT INTO app_settings (setting_key,setting_value) VALUES ($1,$2::jsonb) ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value`,[key,JSON.stringify({language:flow.language,context:result.context})]);
        await sendTelegramText({chatId:update.chatId,message:result.text,replyMarkup:result.keyboard});
        if(flow.welcome)await sendTelegramText({chatId:update.chatId,message:'Open BDMS Assistant for the interactive language menu and guided queries. Sign in with your BDMS account if asked.',replyMarkup:{inline_keyboard:[[{text:'Open BDMS Assistant',url:`${process.env.PUBLIC_APP_URL||'https://pulse.cmll.in'}/?bdmsAssistant=1`}]]}});
        if(flow.welcome)await sendTelegramWelcomeAudio({chatId:update.chatId,buffer:await fs.readFile(path.join(root,'public','caliber-pulse-welcome.mp3'))});
      }else await reply(update.chatId,'To receive Caliber Pulse alerts here, open pulse.cmll.in, click your profile icon and choose Connect Telegram.');
    }
  }catch(error){console.error('Telegram webhook update failed.',error.message)}
});

async function telegramBdmsPilotAnswer(session,text,language='en',context={}){
  const authorization=await currentDashboardAuthorization(session);
  if(!authorization||!bdmsChatCanRead(authorization.session))return {text:'Your current BDMS role does not permit breakdown queries.',keyboard:{remove_keyboard:true},context:{}};
  if(!bdmsChatQueryAllowed(text,authorization.session))return bdmsChatConversation({text,language,session:authorization.session});
  const scope=infoPulseRequestScope(authorization.session,authorization.user);
  const {rows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL ORDER BY created_at DESC`);
  let requests=requestsVisibleToSession(scopeInfoPulseRequests(rows,scope),authorization.session);
  if(authorization.session.assignedRole==='Production User')requests=requests.filter(r=>String(r.requesterLogin||'').toLowerCase()===String(session.login||'').toLowerCase());
  const currentSession={...authorization.session,login:session.login};
  const query=bdmsChatIntent(bdmsEffectiveReport(text,context));
  let transfers=[],tickets=[],fleetRecords=null;
  if(query.kind==='transfers'||/^Transfer /.test(text)){
    const access=await vehicleTransferAccessContext(currentSession);
    if(access.canView){
      const {rows:transferRows}=await pool.query("SELECT id,record_data FROM master_records WHERE master_name='Vehicle transfers' ORDER BY created_at DESC");
      transfers=transferRows.map(r=>({...r.record_data,id:r.id,status:vehicleTransferStatus(r.record_data)})).filter(r=>transferVisibleToContext(r,access));
    }
  }
  if(query.kind==='ticketClose'||/^Ticket /.test(text)){
    const {rows:ticketRows}=await pool.query(`SELECT ${ticketProjection()} FROM crm_tickets ORDER BY created_at DESC`);
    for(const ticket of ticketRows)if(await ticketVisibleToSession(ticket,currentSession))tickets.push(ticket);
  }
  if(query.kind==='fleet'&&canReadDashboardEquipment(authorization.session)){
    const fleetScope=dashboardEquipmentScope(authorization.session,authorization.user);
    if(dashboardEquipmentScopeIsUsable(fleetScope)){
      const {rows:equipmentRows}=await pool.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master'");
      const snapshot=dashboardFleetSnapshot(equipmentRows.map(r=>({...r.record_data,id:r.id})),rows);
      fleetRecords=scopeDashboardEquipmentRecords(snapshot,authorization.session,authorization.user,fleetScope);
    }
  }
  return bdmsChatConversation({text,language,context:context&&typeof context==='object'?context:{},session:currentSession,requests:await attachDailyRemarks(requests),transfers,tickets,fleetRecords,scopeLabel:scope.label,baseUrl:process.env.PUBLIC_APP_URL||'https://pulse.cmll.in'});
}

// ---------- C-Dir (Caliber Directory) masters ----------
// Only Admin and Super Admin may change them; Managers cannot even read them.
function cdirWriteError(req,master){
  if(!isCdirMaster(master))return '';
  if(['HR User','HR Manager'].includes(req.session?.assignedRole))return '';
  return req.session?.role==='super'&&normalizeAdminLevel(req.session?.permissions?.adminLevel)!=='Manager'
    ?'':'Only an Admin or Super Admin can change the C-Dir masters.';
}
const cdirCleanRecord=(master,record={})=>cdirNormalizeRecord(master,Object.fromEntries(Object.entries(record).filter(([key])=>key!=='id')
  .map(([key,value])=>[key,typeof value==='string'?value.trim():value])));
// One value per master, whatever its letters: "Store" and "STORE" cannot both exist.
async function cdirDuplicateError(master,records,excludeId=null){
  const key=CDIR_UNIQUE_KEYS[master];
  if(!key)return '';
  const {rows}=await pool.query('SELECT id,record_data FROM master_records WHERE master_name=$1',[master]);
  const seen=new Set(rows.filter(row=>Number(row.id)!==Number(excludeId)).map(row=>cdirCaps(row.record_data?.[key])));
  for(const record of records){
    const value=cdirCaps(record[key]);
    if(!value)continue;
    if(seen.has(value))return `"${record[key]}" already exists in the ${master}.`;
    seen.add(value);
  }
  return '';
}
async function cdirMasterRecords(names=CDIR_MASTER_NAMES,client=pool){
  const {rows}=await client.query('SELECT id,master_name,record_data FROM master_records WHERE master_name=ANY($1::text[]) ORDER BY created_at ASC,id ASC',[names]);
  const grouped=Object.fromEntries(names.map(name=>[name,[]]));
  for(const row of rows)grouped[row.master_name].push({...row.record_data,id:row.id});
  return grouped;
}
async function cdirEmployeeValidationError(records){
  const masters=await cdirMasterRecords([CDIR_MASTERS.site,CDIR_MASTERS.category]);
  for(const [index,record] of records.entries()){
    const error=cdirEmployeeError(record,masters);
    if(error)return records.length>1?`Row ${index+2}: ${error}`:error;
  }
  return '';
}

// The first start copies the generated directory file into the masters, once.
// Afterwards the masters are the only source, even if an administrator empties one.
const CDIR_SEEDED_SETTING_KEY='cdir_masters_seeded';
async function seedCdirMasters(){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('cdir-masters-seed'))");
    const seeded=await client.query('SELECT 1 FROM app_settings WHERE setting_key=$1',[CDIR_SEEDED_SETTING_KEY]);
    if(seeded.rowCount){await client.query('ROLLBACK');return {seeded:false}}
    const existing=await client.query('SELECT COUNT(*)::int AS count FROM master_records WHERE master_name=ANY($1::text[])',[CDIR_MASTER_NAMES]);
    let inserted=0;
    if(!existing.rows[0].count){
      const data=JSON.parse(await fs.readFile(path.join(root,'public','cd','directory-data.json'),'utf8'));
      for(const [master,records] of Object.entries(cdirMastersFromDirectory(data))){
        if(!records.length)continue;
        const result=await client.query(`INSERT INTO master_records (master_name,record_data)
          SELECT $1,value FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS item(value,position) ORDER BY position`,[master,JSON.stringify(records)]);
        inserted+=result.rowCount;
      }
    }
    await client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO NOTHING`,[CDIR_SEEDED_SETTING_KEY,JSON.stringify({at:new Date().toISOString(),records:inserted})]);
    await client.query('COMMIT');
    return {seeded:true,records:inserted};
  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  }finally{client.release()}
}

// Builds the C-Dir page data from the masters; before the first import it falls back to the file.
async function cdirDirectory(){
  const masters=await cdirMasterRecords();
  if(!masters[CDIR_MASTERS.site].length&&!masters[CDIR_MASTERS.employee].length)
    return JSON.parse(await fs.readFile(path.join(root,'public','cd','directory-data.json'),'utf8'));
  return cdirDirectoryFromMasters(masters,{generated:`${formatDisplayDateTime(new Date())} (live from Masters)`});
}

registerCdirEmployeeEdit(app,{pool,requireSession,loadMasters:cdirMasterRecords,auditChangedFields,loadViewer:currentUserRecord});
async function cdirApproverLogins(client,site){const {rows}=await client.query("SELECT record_data FROM master_records WHERE master_name='Users & employees'");return cdirApprovalRecipients(rows.map(row=>row.record_data),site,resolveMobileAccess);}
const cdirNotify=(client,recipients,reference,message)=>addTicketNotifications(client,recipients,reference,message,null,{whatsapp:false});
registerEmployeeTransfers(app,{pool,requireSession,loadViewer:currentUserRecord,loadMasters:cdirMasterRecords,pmLogins:cdirApproverLogins,notify:cdirNotify});
const requestCdirDeletion=registerCdirDeletions(app,{pool,requireSession,loadViewer:currentUserRecord,approverLogins:cdirApproverLogins,notify:cdirNotify});
app.get('/api/cdir/directory',requireSession,async(req,res,next)=>{
  try{
    req.audit=false;
    res.set('Cache-Control','no-store');
    const [directory,user,{rows:userRows}]=await Promise.all([
      cdirDirectory(),currentUserRecord(req.session),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees' ORDER BY created_at ASC`),
    ]);
    const directoryWithSuperiors=mergeCdirReportingSuperiors(directory,userRows.map((row)=>row.record_data||{}));
    const viewer=cdirViewerContext({session:req.session,user,sites:directoryWithSuperiors.sites});
    res.json({...cdirDirectoryForViewer(directoryWithSuperiors,viewer),viewer:{...viewer,canEditEmployees:canEditCdirEmployee(req.session,user)}});
  }catch(error){next(error)}
});

// Renaming a site, category, designation, department or region updates the records using it.
async function cascadeCdirRename(master,previousRecord,storedRecord){
  const rule=CDIR_CASCADES[master];
  if(!rule)return 0;
  const before=String(previousRecord?.[rule.key]??'').trim(),after=String(storedRecord?.[rule.key]??'').trim();
  if(!before||!after||before===after)return 0;
  let updated=0;
  for(const [dependent,field] of rule.dependents){
    const result=await pool.query(`UPDATE master_records SET record_data=jsonb_set(record_data,ARRAY[$3::text],to_jsonb($4::text))
      WHERE master_name=$1 AND lower(trim(record_data->>$3))=lower($2)`,[dependent,before,field,after]);
    updated+=result.rowCount;
  }
  return updated;
}

async function cdirReferenceCount(master,record){
  const rule=CDIR_CASCADES[master];
  const value=String(record?.[rule?.key]??'').trim();
  if(!rule||!value)return 0;
  let count=0;
  for(const [dependent,field] of rule.dependents){
    const {rows}=await pool.query(`SELECT COUNT(*)::int AS count FROM master_records WHERE master_name=$1 AND lower(trim(record_data->>$2))=lower($3)`,[dependent,field,value]);
    count+=rows[0].count;
  }
  return count;
}

// ---------- Diagnostics: one health check of everything Caliber Pulse depends on ----------
async function messageDeliveryCounts(channel){
  const telegram=channel==='Telegram';
  const {rows}=await pool.query(`SELECT
      COUNT(*) FILTER (WHERE status LIKE 'Sent%')::int AS sent,
      COUNT(*) FILTER (WHERE status LIKE 'Failed%')::int AS failed,
      (ARRAY_AGG(status ORDER BY created_at DESC) FILTER (WHERE status LIKE 'Failed%'))[1] AS "lastError"
    FROM whatsapp_alert_history
    WHERE created_at>NOW()-INTERVAL '24 hours'
      AND ((recipient_phone='Telegram' OR recipient_name='Telegram group' OR status LIKE 'Sent by Telegram%')=$1)`,[telegram]);
  return rows[0]||{};
}

const plural=(count,word)=>`${count} ${word}${count===1?'':'s'}`;
function diagnosticChecks(){
  return [
    {key:'app',label:'App server',run:async()=>{
      const memory=process.memoryUsage().rss;
      const hours=process.uptime()/3600;
      return {detail:`Running version ${deploymentSha?deploymentSha.slice(0,8):'(local build)'} for ${hours<1?plural(Math.max(1,Math.round(hours*60)),'minute'):plural(Math.round(hours),'hour')}.`,
        facts:[['Node.js',process.version],['Memory in use',formatBytes(memory)],['Scheduled jobs',scheduledJobsEnabled?'Running':'Switched off on this server']]};
    }},
    {key:'database',label:'Caliber Pulse database',run:async()=>{
      if(!databaseReady)diagnosticState('fail',databaseError||'The database is not ready.');
      const started=Date.now();
      const {rows}=await pool.query('SELECT pg_database_size(current_database())::bigint AS size');
      const ms=Date.now()-started;
      const facts=[['Response time',`${ms} ms`],['Database size',formatBytes(rows[0].size)],['Connections',`${pool.totalCount} open, ${pool.idleCount} idle, ${pool.waitingCount} waiting`]];
      return ms>1500?{status:'warn',detail:`The database answered slowly (${ms} ms).`,facts}:{detail:`The database answered in ${ms} ms.`,facts};
    }},
    {key:'backups',label:'Backups',run:async()=>{
      const {rows}=await pool.query(`SELECT status,completed_at AS "completedAt",started_at AS "startedAt",error_message AS "errorMessage",size_bytes AS size
        FROM backup_runs ORDER BY started_at DESC LIMIT 1`);
      return {...backupDiagnostic(rows[0]),facts:[['Automatic backups',scheduledBackupsEnabled?'Scheduler enabled':'Scheduler off'],...(rows[0]?[['Last backup size',formatBytes(rows[0].size)]]:[])]};
    }},
    {key:'oracle',label:'Oracle ERP',run:async()=>{
      if(!oracleConfigured)diagnosticState('off','Oracle settings are not configured on this server.');
      const health=await oracleHealth();
      return {detail:'Connected (read-only).',facts:[['Database',health.databaseName||'—'],['User',health.sessionUser||'—']]};
    }},
    {key:'telegram',label:'Telegram',run:async()=>{
      const config=telegramConfiguration();
      if(!config.botToken)diagnosticState('off','Telegram is not set up (no bot token).');
      const group=await telegramGroupSettings();
      const status=await telegramStatus({env:{...process.env,TELEGRAM_DEFAULT_CHAT_ID:group.chatId}});
      const [webhook,deliveries,{rows}]=await Promise.all([
        ensureTelegramWebhook(publicBaseUrl()).catch(error=>({lastError:error.message})),
        messageDeliveryCounts('Telegram'),
        pool.query('SELECT COUNT(*)::int AS count FROM telegram_user_links'),
      ]);
      const facts=[['Bot',status.botUsername?`@${status.botUsername}`:'—'],['Admin group',status.chatTitle||'—'],['Connected users',String(rows[0].count)],['Sent in 24 h',String(deliveries.sent||0)]];
      if(webhook.lastError)return {status:'warn',detail:`Telegram cannot reach the app: ${webhook.lastError}`,facts};
      return {...deliveryDiagnostic(deliveries,'Telegram'),facts};
    }},
    {key:'whatsapp',label:'WhatsApp',run:async()=>{
      const env=await metaWhatsAppRuntimeEnv();
      if(env.META_WHATSAPP_DELIVERY_PAUSED==='true')diagnosticState('off','WhatsApp delivery is switched off in Report settings.');
      const config=metaWhatsAppConfiguration(env);
      if(!config.configured)diagnosticState('off','WhatsApp is not configured.');
      const deliveries=await messageDeliveryCounts('WhatsApp');
      return {...deliveryDiagnostic(deliveries,'WhatsApp'),facts:[['Provider',config.provider==='fast2sms'?'Fast2SMS':'Meta Cloud API'],['Sent in 24 h',String(deliveries.sent||0)],['Failed in 24 h',String(deliveries.failed||0)]]};
    }},
    {key:'performance',label:'Speed and freezes',run:async()=>performanceDiagnostic(performanceMonitor.snapshot())},
    {key:'email',label:'Email',run:async()=>{
      const {config,transporter}=createTicketMailer();
      if(!transporter)diagnosticState('off','Email (SMTP) is not configured.');
      await transporter.verify();
      transporter.close?.();
      return {detail:`Signed in to ${config.host} as ${config.user}.`,facts:[['Server',`${config.host}:${config.port}`]]};
    }},
  ];
}

app.get('/api/diagnostics',requireSuper,requireAdministrator,async(req,res,next)=>{
  try{
    req.audit=false;
    res.set('Cache-Control','no-store');
    res.json(await runDiagnostics(diagnosticChecks()));
  }catch(error){next(error)}
});

app.get('/api/diagnostics/performance',requireSuper,requireAdministrator,(req,res)=>{
  req.audit=false;
  res.set('Cache-Control','no-store');
  res.json(performanceMonitor.snapshot());
});

app.get('/api/reports/iboss-accounts/:view/count',requireSession,async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
 try{companyCode(req.query.company??'');accountPageQuery(req.params.view,req.query.from,req.query.to,0,req.query.search??'');}catch(error){return res.status(400).json({error:error.message});}
 if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
 try{res.json(await oracleAccountsCount(req.params.view,req.query.from,req.query.to,req.query.search??'',req.query.company??''));}
 catch(error){console.error('Accounts count failed:',error.code||'Oracle error');res.status(502).json({error:'Total count is unavailable. Refresh to retry.'});}
});
app.get('/api/reports/iboss-accounts-dashboard/:metric/count',requireSession,async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
 const input={from:req.query.from,to:req.query.to,company:req.query.company??'',bank:req.query.bank??'',status:req.query.status??'unreconciled',search:req.query.search??'',ageing:req.query.ageing??'ledger'};
 try{dashboardMetric(req.params.metric,input);}catch(error){return res.status(400).json({error:error.message});}
 if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
 try{res.json(await oracleDashboardCount(req.params.metric,input));}
 catch(error){console.error('Dashboard count failed:',error.code||'Oracle error');res.status(502).json({error:'Total count is unavailable. Refresh to retry.'});}
});

app.get('/api/reports/iboss-accounts/:view',requireSession,async(req,res)=>{
  if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
  try {companyCode(req.query.company??'');accountPageNumber(req.query.page??0);if(req.query.search!==undefined&&(typeof req.query.search!=='string'||req.query.search.length>120))throw new Error('Invalid search text.');const definition=accountView(req.params.view);if(definition.dated)purchaseOrderRange(req.query.from,req.query.to);if(definition.asOf)purchaseOrderRange(req.query.to,req.query.to);}
  catch(error){return res.status(400).json({error:error.message});}
  res.set('Cache-Control','no-store');
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  try {res.json(await oracleAccounts(req.params.view,req.query.from,req.query.to,req.query.page??0,req.query.search??'',req.query.company??''));}
  catch(error){
    if(error.code==='REPORT_TOO_LARGE')return res.status(400).json({error:error.message});
    console.error('IBOSS Accounts failed:',error.code || 'Oracle error');
    res.status(502).json({error:'Could not load Accounts data from Oracle. Please retry.'});
  }
});

const accountsMergeAllowed=async req=>{
  const user=await currentUserRecord(req.session);
  const profile=resolveMobileAccess({user,portal:req.session.userType==='Account User'?'accounts':undefined});
  const section=req.params.view?(ACCOUNT_SECTIONS.masters.includes(req.params.view)?'Masters':'Transactions'):req.params.chain?'Report Merge':'Dashboard';
  return accountSectionAllowed({role:profile.sessionRole,userType:profile.userType,assignedRole:profile.assignedRole,permissions:profile.permissions},section);
};
const accountsMergeFailed=(res,error)=>{
  if(error.code==='REPORT_TOO_LARGE')return res.status(400).json({error:error.message});
  console.error('IBOSS Report Merge failed:',error.code || 'Oracle error');
  res.status(502).json({error:'Could not load Report Merge data from Oracle. Please retry.'});
};

app.get('/api/reports/iboss-account-ledger',requireSession,async(req,res)=>{
 res.set('Cache-Control','no-store');
 if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
 const input={account:req.query.account,company:req.query.company??'',from:req.query.from,to:req.query.to,page:Number(req.query.page||0)};
 try{accountLedgerQueries(input);}catch(error){return res.status(400).json({error:error.message});}
 if(!oracleConfigured)return res.status(503).json({error:'Oracle database is not configured.'});
 try{res.json(await oracleAccountLedger(input));}catch(error){console.error('Account ledger failed:',error.code||'Oracle error');res.status(502).json({error:'Could not load the Oracle ledger. Please retry.'});}
});
app.get('/api/reports/iboss-accounts-dashboard',requireSession,async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
  try{purchaseOrderRange(req.query.from,req.query.to);companyCode(req.query.company??'');}catch(error){return res.status(400).json({error:error.message});}
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  const section=req.query.section||'all';
  if(!['all','core','receivable','tax'].includes(section))return res.status(400).json({error:'Invalid dashboard section.'});
  try{res.json(await oracleAccountsDashboard(req.query.from,req.query.to,section,req.query.company??''));}
  catch(error){console.error('IBOSS dashboard failed:',error.code||'Oracle error');res.status(502).json({error:'Could not load the dashboard from Oracle. Please retry.'});}
});
app.get('/api/reports/iboss-accounts-dashboard/:metric',requireSession,async(req,res)=>{
  res.set('Cache-Control','no-store');
  if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
  const input={from:req.query.from,to:req.query.to,company:req.query.company??'',bank:req.query.bank??'',status:req.query.status??'unreconciled',search:req.query.search??'',ageing:req.query.ageing??'ledger',page:Number(req.query.page||0)};
  try{dashboardMetric(req.params.metric,input);}catch(error){return res.status(400).json({error:error.message});}
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  try{res.json(await oracleAccountsDashboardMetric(req.params.metric,input));}
  catch(error){console.error('IBOSS dashboard details failed:',error.code||'Oracle error');res.status(502).json({error:'Could not load dashboard details from Oracle. Please retry.'});}
});

app.get('/api/reports/iboss-accounts-merge/:chain',requireSession,async(req,res)=>{
  if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
  let selection;
  try {
    purchaseOrderRange(req.query.from,req.query.to);
    const requested=String(req.query.steps||'').split(',').map(step=>step.trim()).filter(Boolean);
    selection=resolveSelection(req.params.chain,requested);
  } catch(error){return res.status(400).json({error:error.message});}
  res.set('Cache-Control','no-store');
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  try {res.json({...await oracleReportMerge(req.params.chain,selection.steps,req.query.from,req.query.to,req.query.company??''),...selection});}
  catch(error){accountsMergeFailed(res,error);}
});

app.get('/api/reports/iboss-accounts-merge/:chain/trail',requireSession,async(req,res)=>{
  if(!await accountsMergeAllowed(req))return res.status(403).json({error:'You do not have access to Accounts.'});
  const key=String(req.query.key||'');
  try {
    mergeChain(req.params.chain);purchaseOrderRange(req.query.from,req.query.to);companyCode(req.query.company??'');
    if(!key||key.length>100)throw new Error('Choose a document to trace.');
  } catch(error){return res.status(400).json({error:error.message});}
  res.set('Cache-Control','no-store');
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  try {res.json(await oracleReportMergeTrail(req.params.chain,key,req.query.from,req.query.to,req.query.company??''));}
  catch(error){accountsMergeFailed(res,error);}
});

app.get('/api/reports/po-grn-reconciliation',requireSession,async(req,res)=>{
  const permissions=req.session.permissions || {};
  if(req.session.role!=='super'||!accessAllows(permissions.tabAccess,'Reports')||
    !(accessAllows(permissions.reportAccess,'Reports')||accessAllows(permissions.reportAccess,'PO-GRN Reconciliation')))
    return res.status(403).json({error:'You do not have access to PO-GRN Reconciliation.'});
  try {purchaseOrderRange(req.query.from,req.query.to);}
  catch(error){return res.status(400).json({error:error.message});}
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  res.set('Cache-Control','no-store');
  try {res.json(await oraclePoGrnReconciliation(req.query.from,req.query.to));}
  catch(error){
    if(error.code==='REPORT_TOO_LARGE')return res.status(400).json({error:error.message});
    console.error('PO-GRN reconciliation failed:',error.code || 'Oracle error');
    res.status(502).json({error:'Could not merge purchase orders and goods receipt notes. Please retry.'});
  }
});

app.get('/api/reports/grn-register',requireSession,async(req,res)=>{
  const permissions=req.session.permissions || {};
  if(req.session.role!=='super'||!accessAllows(permissions.tabAccess,'Reports')||
    !(accessAllows(permissions.reportAccess,'Reports')||accessAllows(permissions.reportAccess,'GRN Register')))
    return res.status(403).json({error:'You do not have access to GRN Register.'});
  try {purchaseOrderRange(req.query.from,req.query.to);}
  catch(error){return res.status(400).json({error:error.message});}
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  res.set('Cache-Control','no-store');
  try {res.json(await oracleGrnRegister(req.query.from,req.query.to));}
  catch(error){
    if(error.code==='REPORT_TOO_LARGE')return res.status(400).json({error:error.message});
    console.error('GRN register query failed:',error.code || 'Oracle error');
    res.status(502).json({error:'Could not load goods receipt notes from Oracle. Please retry.'});
  }
});

app.get('/api/reports/purchase-order',requireSession,async(req,res)=>{
  const permissions=req.session.permissions || {};
  if(req.session.role!=='super'||!accessAllows(permissions.tabAccess,'Reports')||
    !(accessAllows(permissions.reportAccess,'Reports')||accessAllows(permissions.reportAccess,'Purchase Order')))
    return res.status(403).json({error:'You do not have access to Purchase Order.'});
  try {purchaseOrderRange(req.query.from,req.query.to);}
  catch(error){return res.status(400).json({error:error.message});}
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  res.set('Cache-Control','no-store');
  try {res.json(await oraclePurchaseOrderReport(req.query.from,req.query.to));}
  catch(error){
    if(error.code==='REPORT_TOO_LARGE')return res.status(400).json({error:error.message});
    console.error('Purchase order query failed:',error.code || 'Oracle error');
    res.status(502).json({error:'Could not load purchase orders from Oracle. Please retry.'});
  }
});

app.get('/api/reports/stock-statement',requireSession,async(req,res,next)=>{
  const permissions=req.session.permissions || {};
  if(req.session.role!=='super'||!accessAllows(permissions.tabAccess,'Reports')||
    !(accessAllows(permissions.reportAccess,'Reports')||accessAllows(permissions.reportAccess,'Stock Statement')))
    return res.status(403).json({error:'You do not have access to Stock Statement.'});
  if(!oracleConfigured)return res.status(503).json({error:'Oracle database settings are not configured.'});
  res.set('Cache-Control','no-store');
  try { res.json(await oracleStockStatement()); }
  catch(error){console.error('Stock statement query failed:',error.code || 'Oracle error');res.status(502).json({error:'Could not load current stock from Oracle. Please retry.'});}
});

app.get('/api/oracle/health',requireSuper,async(_req,res)=>{
  if(!oracleConfigured)return res.status(503).json({configured:false,connected:false,error:'Oracle database settings are not configured.'});
  try{
    res.json(await oracleHealth());
  }catch(error){
    res.status(503).json({configured:true,connected:false,error:error instanceof Error?error.message:'Oracle connection failed.'});
  }
});

app.get('/api/oracle/driver',requireSession,async(req,res)=>{
  const date=String(req.query.date||'').trim();
  const time=String(req.query.time||'').trim();
  const location=String(req.query.location||'').trim();
  const equipmentNo=String(req.query.equipmentNo||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time)||!location||!equipmentNo)
    return res.status(400).json({error:'Date, time, location and equipment number are required.'});
  if(location.length>150||equipmentNo.length>200)return res.status(400).json({error:'Oracle lookup values are too long.'});
  if(!oracleConfigured)return res.status(503).json({error:'Oracle driver lookup is not configured.'});
  try{
    res.json(await oracleDriverLookup({date,time,location,equipmentNo}));
  }catch(error){
    console.error('Oracle driver lookup failed.',error);
    res.status(503).json({error:'Driver/operator lookup is temporarily unavailable.'});
  }
});

let equipmentTransferSyncPromise;
let equipmentMasterSyncPromise;
async function syncOracleEquipmentMaster(){
  if(equipmentMasterSyncPromise)return equipmentMasterSyncPromise;
  equipmentMasterSyncPromise=(async()=>{
    const oracleSourceRecords=await oracleEquipmentMasterRecords();
    const oracleRecords=oracleSourceRecords.filter(isAllowedOracleEquipment);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('oracle-equipment-master-sync'))");
      const existingResult=await client.query(`SELECT id,record_data FROM master_records
        WHERE master_name='Equipment master' FOR UPDATE`);
      const byKey=new Map();
      for(const row of existingResult.rows){
        for(const key of equipmentMatchKeys(row.record_data))if(!byKey.has(key))byKey.set(key,row);
      }
      const updates=[],inserts=[],retainedIds=[];
      for(const equipment of oracleRecords){
        const match=equipmentMatchKeys(equipment).map(key=>byKey.get(key)).find(Boolean);
        const record=oracleEquipmentMasterRecord(equipment,match?.record_data||{});
        if(match){
          updates.push({id:match.id,...record});
          retainedIds.push(match.id);
          for(const key of equipmentMatchKeys(record))byKey.set(key,{id:match.id,record_data:record});
        }else{
          inserts.push(record);
        }
      }
      await client.query(`DELETE FROM master_records
        WHERE master_name='Equipment master'
          AND record_data->>'oracleSource'='EQUIPMENT'
          AND NOT (id=ANY($1::bigint[]))`,[retainedIds]);
      if(updates.length){
        await client.query(`UPDATE master_records AS target
          SET record_data=incoming.value-'id'
          FROM jsonb_array_elements($1::jsonb) AS incoming(value)
          WHERE target.id=(incoming.value->>'id')::bigint
            AND target.master_name='Equipment master'`,[JSON.stringify(updates)]);
      }
      if(inserts.length){
        await client.query(`INSERT INTO master_records (master_name,record_data)
          SELECT 'Equipment master',value FROM jsonb_array_elements($1::jsonb) AS value`,[JSON.stringify(inserts)]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('oracle_equipment_master_sync',$1,NOW())
        ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,[
        JSON.stringify({sourceRecords:oracleSourceRecords.length,oracleRecords:oracleRecords.length,updated:updates.length,inserted:inserts.length})
      ]);
      await client.query('COMMIT');
      return {equipmentImported:oracleRecords.length,equipmentUpdated:updates.length,equipmentInserted:inserts.length};
    }catch(error){
      await client.query('ROLLBACK');
      throw error;
    }finally{client.release()}
  })().finally(()=>{equipmentMasterSyncPromise=undefined});
  return equipmentMasterSyncPromise;
}

app.post('/api/oracle/fleet-details/sync',requireSuper,async(req,res,next)=>{
  if(!oracleConfigured)return res.status(503).json({error:'Oracle ERP sync is not configured.'});
  let client;
  try{
    const [equipment,drivers]=await Promise.all([oracleEquipmentMasterRecords(),oracleLatestFleetDrivers({refresh:true})]);
    client=await pool.connect();
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('oracle-equipment-master-sync'))");
    const {rows}=await client.query("SELECT id,record_data FROM master_records WHERE master_name='Equipment master' FOR UPDATE");
    const {updates,summary}=fleetErpUpdates(rows,equipment,drivers);
    if(updates.length)await client.query(`UPDATE master_records AS target SET record_data=incoming.value->'record'
      FROM jsonb_array_elements($1::jsonb) AS incoming(value)
      WHERE target.id=(incoming.value->>'id')::bigint AND target.master_name='Equipment master'`,[JSON.stringify(updates)]);
    await client.query('COMMIT');
    req.audit={eventType:'Update',module:'Oracle synchronization',action:'Sync ERP fleet drivers and models',targetType:'Equipment master',reason:JSON.stringify(summary)};
    res.json(summary);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client?.release()}
});

app.post('/api/oracle/equipment/sync',requireSuper,async(_req,res)=>{
  if(!oracleConfigured)return res.status(503).json({error:'Oracle equipment sync is not configured.'});
  try{
    const equipment=await syncOracleEquipmentMaster();
    const transfers=await syncOracleEquipmentTransfers();
    res.json({...equipment,...transfers});
  }catch(error){
    console.error('Oracle equipment sync failed.',error);
    res.status(503).json({error:'Equipment Master could not be synchronized from Oracle.'});
  }
});

async function syncOracleEquipmentTransfers(fromDate=null){
  if(equipmentTransferSyncPromise)throw Object.assign(new Error('A transfer sync is already running. Please retry after it finishes.'),{status:409});
  equipmentTransferSyncPromise=(async()=>{
    const transfers=await oracleEquipmentTransfers(fromDate);
    const transferRecords=transfers.map(transferMasterRecord);
    const latest=latestTransferByEquipment(transfers);
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('oracle-equipment-transfer-sync'))");
      await client.query(`DELETE FROM master_records
        WHERE master_name='Vehicle transfers' AND record_data->>'oracleSource'='EQUIPMENTTRANSFER'
          AND ($1::text IS NULL OR record_data->>'transferDate'>=$1)`,[fromDate]);
      if(transferRecords.length){
        await client.query(`INSERT INTO master_records (master_name,record_data)
          SELECT 'Vehicle transfers',value FROM jsonb_array_elements($1::jsonb) AS value`,[JSON.stringify(transferRecords)]);
      }
      // While vehicle transfers go to Pulse, Pulse decides every vehicle's site: Oracle transfers
      // are kept as history only and no longer move a vehicle here (it would move back within the hour).
      const sitesFromPulse=await pulseMasterWriter.transferMode()!=='off';
      const equipmentRows=sitesFromPulse?{rows:[]}:await client.query(`SELECT id,record_data FROM master_records
        WHERE master_name='Equipment master' FOR UPDATE`);
      const changed=[];
      for(const row of equipmentRows.rows){
        const updated=applyLatestTransfer(row.record_data,latest);
        if(updated!==row.record_data&&JSON.stringify(updated)!==JSON.stringify(row.record_data))changed.push({id:row.id,...updated});
      }
      if(changed.length){
        await client.query(`UPDATE master_records AS target
          SET record_data=incoming.value-'id'
          FROM jsonb_array_elements($1::jsonb) AS incoming(value)
          WHERE target.id=(incoming.value->>'id')::bigint
            AND target.master_name='Equipment master'`,[JSON.stringify(changed)]);
      }
      await client.query(`INSERT INTO app_metadata (key,value,updated_at)
        VALUES ('oracle_equipment_transfer_sync',$1,NOW())
        ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW()`,[JSON.stringify({transfers:transferRecords.length,equipmentUpdated:changed.length})]);
      await client.query('COMMIT');
      return {transfersImported:transferRecords.length,equipmentUpdated:changed.length,fromDate,...(sitesFromPulse?{sitesFromPulse:true,note:'Vehicle sites are taken from Pulse while vehicle transfers go to Pulse; Oracle transfers were kept as history only.'}:{})};
    }catch(error){
      await client.query('ROLLBACK');
      throw error;
    }finally{client.release()}
  })().finally(()=>{equipmentTransferSyncPromise=undefined});
  return equipmentTransferSyncPromise;
}

app.post('/api/oracle/equipment-transfers/sync',requireSuper,async(req,res)=>{
  let fromDate;
  try{fromDate=transferSyncDate(req.body?.fromDate)}catch(error){return res.status(400).json({error:error.message})}
  if(!oracleConfigured)return res.status(503).json({error:'Oracle equipment-transfer sync is not configured.'});
  try{
    res.json(await syncOracleEquipmentTransfers(fromDate));
  }catch(error){
    console.error('Oracle equipment-transfer sync failed.',error);
    res.status(error.status===409?409:503).json({error:error.status===409?error.message:'Equipment transfers could not be synchronized from Oracle.'});
  }
});

// Return the signed-in employee's current master location without exposing
// the Users & employees master to mobile users. This is intentionally read
// live so a location update in the master is reflected on the next form open
// (or page refresh) without putting sensitive account data in the session.
app.get('/api/me/profile',requireSession,async(req,res,next)=>{
  try{
    const login=String(req.session.login||'').trim().toLowerCase();
    const name=String(req.session.name||'').trim().toLowerCase();
    const {rows}=await pool.query(`SELECT record_data
      FROM master_records
      WHERE master_name='Users & employees'
        AND (
          ($1 <> '' AND lower(trim(record_data->>'login'))=$1)
          OR ($2 <> '' AND lower(trim(record_data->>'employee'))=$2)
        )
      ORDER BY CASE WHEN lower(trim(record_data->>'login'))=$1 THEN 0 ELSE 1 END, created_at DESC
      LIMIT 1`,[login,name]);
    const record=rows[0]?.record_data||{};
    const location=assignedUserSiteName(record);
    const designation=flowDesignationForUser(record,resolveMobileAccess({user:record}));
    res.json({ibossAccounts:ibossAccountsEligible(record),accountAccess:accountPrivileges(record),location,managerRegion:record.managerRegion||record.region||'',managerSites:record.managerSites||'',designationKey:designation?.key||''});
  }catch(error){next(error)}
});

async function currentUserRecord(session,client=pool){
  const login=String(session?.login||'').trim().toLowerCase();
  const name=String(session?.name||'').trim().toLowerCase();
  const {rows}=await client.query(`SELECT record_data FROM master_records
    WHERE master_name='Users & employees' AND (
      ($1 <> '' AND lower(trim(record_data->>'login'))=$1) OR
      ($2 <> '' AND lower(trim(record_data->>'employee'))=$2)
    ) ORDER BY CASE WHEN lower(trim(record_data->>'login'))=$1 THEN 0 ELSE 1 END,created_at DESC LIMIT 1`,[login,name]);
  return rows[0]?.record_data||{};
}

async function currentDashboardAuthorization(session,client=pool){
  const [{rows:userRows},{rows:privilegeRows}]=await Promise.all([
    client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`),
    client.query(`SELECT record_data FROM master_records WHERE master_name='Privilege'`),
  ]);
  const user=currentDashboardUserCandidate(userRows,session);
  const sharedIdentity=sharedMisDashboardIdentity(session,user);
  if(sharedIdentity)return sharedIdentity;
  if(!user)return null;
  const identifiers=new Set([
    ...userLoginCandidates(user),
    String(session?.login||'').trim().toLowerCase(),
  ].filter(Boolean));
  const profile=resolveMobileAccess({user,privilege:privilegeForUser(privilegeRows,identifiers),portal:session.userType==='Account User'?'accounts':undefined,selectedRole:session.role==='normal'&&session.assignedRole!=='Account User'?session.assignedRole:undefined});
  return {user,session:dashboardSessionFromProfile(profile)};
}

function ticketProjection(){
  return `reference,creator_login AS "creatorLogin",creator_name AS "creatorName",creator_role AS "creatorRole",site,category,priority,
    message,(message_audio <> '') AS "messageAudioAvailable",(attachment_data <> '') AS "attachmentAvailable",attachment_name AS "attachmentName",
    attachment_type AS "attachmentType",status,resolution_message AS "resolutionMessage",(resolution_audio <> '') AS "resolutionAudioAvailable",
    (resolution_attachment_data <> '') AS "resolutionAttachmentAvailable",resolution_attachment_name AS "resolutionAttachmentName",
    resolution_attachment_type AS "resolutionAttachmentType",resolved_by AS "resolvedBy",
    to_char(resolved_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS "resolvedAt",
    to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS "createdAt"`;
}

function isTicketAdmin(session){return session?.permissions?.separateMisCredentials?isMisAdministrator(session):session?.role==='super'&&session?.permissions?.adminLevel!=='Manager'}
const userManagesSite=(user,site)=>reportScopeIncludesSite(managerReportScope(user),site);

async function ticketVisibleToSession(ticket,session){
  if(session?.permissions?.separateMisCredentials)return isMisAdministrator(session)||Boolean(String(session.login||'').trim()&&String(ticket?.creatorLogin||'').trim().toLowerCase()===String(session.login).trim().toLowerCase());
  if(session?.role==='super'&&session?.permissions?.adminLevel!=='Manager')return true;
  if(session?.role!=='super')return String(ticket?.creatorLogin||'').trim().toLowerCase()===String(session?.login||'').trim().toLowerCase();
  // Managers always see the tickets they raised themselves, as in the ticket list.
  const viewerLogin=String(session?.login||'').trim().toLowerCase();
  if(viewerLogin&&String(ticket?.creatorLogin||'').trim().toLowerCase()===viewerLogin)return true;
  const manager=await currentUserRecord(session);
  const creatorRoles=managerRoleSelection(session?.permissions?.managerRoles?.length
    ?session.permissions.managerRoles:session?.permissions?.managerRole).map(managerUserRole);
  return creatorRoles.includes(ticket?.creatorRole)&&userManagesSite(manager,ticket?.site);
}

// One copy of eligible non-request alerts goes to the Telegram group, separate from the
// per-recipient WhatsApp fan-out, so it never delays or fails WhatsApp delivery.
// The admin group's id starts as TELEGRAM_DEFAULT_CHAT_ID. If Telegram upgrades
// the group to a supergroup its id changes, and the new id is stored here.
const TELEGRAM_GROUP_SETTING_KEY='telegram_admin_group';
const TELEGRAM_SITE_GROUPS_KEY='telegram_site_groups';
async function telegramInvitationRecords(){
  const {rows}=await pool.query("SELECT setting_key,setting_value FROM app_settings WHERE setting_key LIKE 'telegram_site_invite:%'");
  const groups=new Map();
  for(const row of rows){
    const [,chatId,userId]=row.setting_key.split(':');
    if(!groups.has(chatId))groups.set(chatId,new Map());
    groups.get(chatId).set(userId,row.setting_value?.status||'Sending');
  }
  return groups;
}
async function telegramSiteGroups(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[TELEGRAM_SITE_GROUPS_KEY]);
  return normalizeTelegramSiteGroups(rows[0]?.setting_value);
}
async function updateTelegramSiteGroups(change){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('telegram-site-groups'))");
    const {rows}=await client.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[TELEGRAM_SITE_GROUPS_KEY]);
    const groups=change(normalizeTelegramSiteGroups(rows[0]?.setting_value));
    await client.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
      ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[TELEGRAM_SITE_GROUPS_KEY,JSON.stringify(groups)]);
    await client.query('COMMIT');
  }catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release()}
}
async function registerTelegramSiteGroup(group){
  await updateTelegramSiteGroups(groups=>{
    if(groups.some(value=>(value.site===group.site&&value.chatId!==group.chatId)||(value.chatId===group.chatId&&value.site!==group.site)))
      throw new Error('This site or group is already linked. Ask the Caliber Pulse administrator to review its existing mapping.');
    return [...groups.filter(value=>value.site!==group.site),group];
  });
}
async function migrateTelegramSiteGroup(oldChatId,newChatId){
  if(!(await telegramSiteGroups()).some(group=>group.chatId===String(oldChatId)))return;
  await updateTelegramSiteGroups(groups=>groups.map(group=>group.chatId===String(oldChatId)?{...group,chatId:String(newChatId),inviteLink:''}:group));
}
async function telegramLinkedSiteUsers(){
  const {rows}=await pool.query(`SELECT l.login,l.chat_id AS "chatId",m.record_data AS "user"
    FROM telegram_user_links l JOIN LATERAL (SELECT record_data FROM master_records
      WHERE master_name='Users & employees' AND lower(trim(record_data->>'login'))=l.login LIMIT 1) m ON TRUE`);
  return rows;
}
async function inviteUserToTelegramSite(group,chatId){
  const status=await telegramChatMemberStatus(group.chatId,chatId).catch(()=>'');
  if(['creator','administrator','member','restricted'].includes(status))return 'Already in the group';
  if(!group.inviteLink){
    group.inviteLink=await createTelegramJoinRequestLink(group.chatId,{name:`Caliber Pulse ${group.site}`});
    await registerTelegramSiteGroup(group);
  }
  await sendTelegramText({chatId,message:`Your Caliber Pulse site is ${group.site}. Join its group to receive site updates and reply with your Production, Maintenance, MIS and site head colleagues.\nTap to request membership: ${group.inviteLink}\nYour current Caliber Pulse site assignment is checked before approval.`});
  return 'Invited';
}
async function deliverToTelegramSite({site,message,purpose}){
  const group=(await telegramSiteGroups()).find(value=>value.site===telegramSiteName(site));
  if(!group||purpose==='passwordResetOtp')return;
  try{await sendTelegramText({chatId:group.chatId,message,purpose})}
  catch(error){
    if(!error.migrateToChatId)throw error;
    await migrateTelegramSiteGroup(group.chatId,error.migrateToChatId);
    await sendTelegramText({chatId:String(error.migrateToChatId),message,purpose});
  }
}
async function telegramGroupSettings(){
  const {rows}=await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',[TELEGRAM_GROUP_SETTING_KEY]).catch(()=>({rows:[]}));
  const stored=rows[0]?.setting_value||{};
  const fallback=telegramConfiguration().chatId;
  const chatId=String(stored.chatId||fallback||'');
  return {chatId,inviteLink:stored.chatId===chatId&&stored.inviteLink?String(stored.inviteLink):''};
}
async function saveTelegramGroupSettings(value){
  await pool.query(`INSERT INTO app_settings (setting_key,setting_value,updated_at) VALUES ($1,$2::jsonb,NOW())
    ON CONFLICT (setting_key) DO UPDATE SET setting_value=EXCLUDED.setting_value,updated_at=NOW()`,[TELEGRAM_GROUP_SETTING_KEY,JSON.stringify(value)]);
}
async function followTelegramGroupMigration(oldChatId,newChatId){
  const current=await telegramGroupSettings();
  if(!newChatId||current.chatId!==String(oldChatId))return;
  await saveTelegramGroupSettings({chatId:String(newChatId),inviteLink:''});
  console.log(`Telegram admin group moved from ${oldChatId} to ${newChatId}.`);
}

async function deliverToTelegramGroup({reportType,target,level='',message,purpose,document=null}){
  // This is the administrators' shared group, so request traffic must never bypass role exclusions here.
  if(isRequestLifecycleAlert({reportType,target,purpose}))return 'Skipped - admin request alerts disabled';
  const config=telegramConfiguration();
  if(!config.configured)return 'Skipped - not configured';
  let {chatId}=await telegramGroupSettings();
  let status='Sent';
  const send=()=>document?sendTelegramDocument({...document,caption:message,purpose,chatId}):sendTelegramText({message,purpose,chatId});
  try{
    try{await send()}
    catch(error){
      if(!error.migrateToChatId)throw error;
      await followTelegramGroupMigration(chatId,error.migrateToChatId);
      chatId=String(error.migrateToChatId);
      await send();
    }
  }catch(error){
    if(error.code==='TELEGRAM_POLICY_PAUSED')return 'Skipped - paused';
    status=`Failed - ${String(error?.message||'Telegram delivery error').slice(0,160)}`;
    console.error(`Telegram delivery failed for ${target}:`,error.message);
  }
  try{await pool.query(`INSERT INTO whatsapp_alert_history
    (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
    [reportType,String(target||''),level,'Telegram group',chatId,status])}
  catch(historyError){console.error('Could not record Telegram delivery.',historyError.message)}
  return status;
}

// Admin and Super Admin users belong in the admin group; Managers do not.
function isBdmsAdministrator(user={}){
  const profile=resolveMobileAccess({user});
  return profile.sessionRole==='super'&&['admin','super admin'].includes(String(profile.permissions?.adminLevel||'').trim().toLowerCase());
}

async function bdmsUserRecord(login){
  const {rows}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'
    AND lower(trim(record_data->>'login'))=$1 LIMIT 1`,[String(login||'').trim().toLowerCase()]);
  return rows[0]?.record_data||null;
}

async function telegramAdminGroupInviteLink(){
  const group=await telegramGroupSettings();
  if(group.inviteLink)return group.inviteLink;
  const inviteLink=await createTelegramJoinRequestLink(group.chatId);
  await saveTelegramGroupSettings({chatId:group.chatId,inviteLink});
  return inviteLink;
}

// Sends one administrator a private invite to the admin group, unless they are already in it.
async function inviteAdministratorToTelegramGroup(login,chatId){
  const group=await telegramGroupSettings();
  const status=await telegramChatMemberStatus(group.chatId,chatId).catch(()=>'');
  if(['creator','administrator','member','restricted'].includes(status))return 'Already in the group';
  const inviteLink=await telegramAdminGroupInviteLink();
  await sendTelegramText({chatId,message:`You are a Caliber Pulse administrator, so you are invited to the Caliber Pulse ADMIN ALERT group. Request lifecycle alerts and reminders are disabled for administrators.\nTap to join: ${inviteLink}\nThe bot approves your request automatically.`});
  return 'Invited';
}

function mirrorToTelegramGroup(options){
  setImmediate(()=>{deliverToTelegramGroup(options).catch((error)=>console.error('Telegram follow-up failed.',error?.message||error))});
}

async function linkedTelegramChat(login){
  const key=String(login||'').trim().toLowerCase();
  if(!key||!telegramConfiguration().botToken)return '';
  const {rows}=await pool.query('SELECT chat_id FROM telegram_user_links WHERE login=$1',[key]);
  return rows[0]?.chat_id||'';
}

// Mirrors the Telegram connection onto the user's own Users & employees record,
// so it shows with their profile and survives backups. Delivery reads the
// telegram_user_links table; these fields are for administrators to see.
async function saveTelegramOnUserRecord(login,link){
  const {rows}=await pool.query(`UPDATE master_records SET record_data=
      CASE WHEN $2::jsonb IS NULL THEN record_data-'telegramChatId'-'telegramUsername'-'telegramLinkedAt' ELSE record_data||$2::jsonb END
    WHERE master_name='Users & employees' AND lower(trim(record_data->>'login'))=$1
    RETURNING record_data`,[login,link?JSON.stringify({telegramChatId:link.chatId,telegramUsername:link.username||'',telegramLinkedAt:new Date().toISOString()}):null]);
  return rows[0]?.record_data||null;
}

async function disconnectTelegramChat(chatId){
  const {rows}=await pool.query('DELETE FROM telegram_user_links WHERE chat_id=$1 RETURNING login',[String(chatId)]);
  for(const {login} of rows)await saveTelegramOnUserRecord(login,null);
}

// Personal Telegram copies go to the same logins WhatsApp selected, for users
// who connected Telegram from their profile. Phone numbers are not needed.
// Telegram is free, so it keeps full messaging: Report-settings pauses and
// quiet hours that reduce WhatsApp do not apply here.
async function deliverToTelegramUsers({logins,message,purpose,reportType='System notification',target=''}){
  const config=telegramConfiguration();
  const wanted=[...new Set((logins||[]).map(value=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  if(!config.botToken||!wanted.length)return [];
  // The history shows the employee name, as the WhatsApp rows do.
  const {rows}=await pool.query(`SELECT l.login,l.chat_id AS "chatId",
      COALESCE(NULLIF(trim(m.record_data->>'employee'),''),NULLIF(trim(m.record_data->>'name'),''),l.login) AS "name"
    FROM telegram_user_links l
    LEFT JOIN LATERAL (SELECT record_data FROM master_records WHERE master_name='Users & employees'
      AND lower(trim(record_data->>'login'))=l.login LIMIT 1) m ON TRUE
    WHERE l.login=ANY($1::text[])`,[wanted]);
  return Promise.all(rows.map(async({login,chatId,name})=>{
    let status='Sent';
    try{await sendTelegramText({message,purpose,chatId})}
    catch(error){
      if(error.code==='TELEGRAM_POLICY_PAUSED')return {login,status:'Skipped - paused'};
      status=`Failed - ${String(error?.message||'Telegram delivery error').slice(0,160)}`;
      // The user blocked the bot or deleted the chat: stop trying until they reconnect.
      if(Number(error.status)===403)await disconnectTelegramChat(chatId).catch(()=>{});
    }
    await pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
      [reportType,String(target||''),'Telegram',String(name||login),'Telegram',status]).catch(error=>console.error('Could not record Telegram delivery.',error.message));
    return {login,status};
  }));
}

function mirrorToTelegramUsers(options){
  setImmediate(()=>{deliverToTelegramUsers(options).catch((error)=>console.error('Telegram personal follow-up failed.',error?.message||error))});
}

async function sendWhatsAppNotifications(client,recipients,reference,message,workflowTemplate,{workflowType='',site='',purpose='',telegramGroup=true,telegramMessage=''}={}){
  const logins=[...new Set(recipients.map((value)=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  const reportSettings=await storedWhatsAppReportSettings();
  const messagePurpose=purpose||workflowTemplate?.templateKey||'';
  const telegramText=telegramMessage||`SITE: ${String(site||'Not recorded').replace(/[\r\n]/g,' ')}\nCaliber Pulse notification\n${message}`;
  if(telegramGroup)mirrorToTelegramGroup({reportType:'System notification',target:reference,purpose:messagePurpose,reportSettings,message:telegramText});
  if(telegramGroup&&telegramSiteName(site))setImmediate(()=>{
    deliverToTelegramSite({site,message:telegramText,purpose:messagePurpose}).catch(error=>console.error('Telegram site delivery failed.',error.message));
  });
  if(!logins.length)return [];
  const whatsappActive=whatsappPurposeEnabled(reportSettings,messagePurpose);
  const {rows}=await client.query(`SELECT record_data FROM master_records
    WHERE master_name='Users & employees' AND lower(trim(record_data->>'login'))=ANY($1::text[])`,[logins]);
  const contacts=new Map();
  const usersByLogin=new Map();
  // Who receives an alert follows the saved site and role rules; the on/off
  // switches only decide whether WhatsApp sends, so they are ignored here.
  const routingSettings=routingReportSettings(reportSettings);
  const workflowExcludedLogins=new Set(workflowType?rows.map(({record_data})=>record_data||{}).filter((user)=>isExcludedWorkflowWhatsAppRecipient(user,resolveMobileAccess({user}),routingSettings,workflowType)).map((user)=>String(user.login||'').trim().toLowerCase()).filter(Boolean):[]);
  const reportsOnlyLogins=new Set(rows.map(({record_data})=>record_data||{}).filter(user=>isWhatsAppReportsOnlyRecipient(user)).map(user=>String(user.login||'').trim().toLowerCase()));
  for(const row of rows){
    const user=row.record_data||{};
    const login=String(user.login||'').trim().toLowerCase();
    if(workflowExcludedLogins.has(login)||reportsOnlyLogins.has(login))continue;
    if(workflowType&&!isWorkflowWhatsAppRecipient(user,workflowType,site,routingSettings))continue;
    const phone=String(user.phone||user.phoneNo||user.phoneNumber||'').trim();
    if(login&&!usersByLogin.has(login))usersByLogin.set(login,user);
    if(login&&phone&&!contacts.has(login))contacts.set(login,{name:String(user.employee||user.name||user.login||login),phone});
  }
  const eligibleLogins=[...usersByLogin.keys()];
  // Telegram goes to exactly the users WhatsApp would select (same site, role and
  // leadership rules). A WhatsApp pause or quiet hours only stop paid WhatsApp.
  mirrorToTelegramUsers({logins:eligibleLogins,message:telegramText,purpose:messagePurpose,target:reference});
  if(!whatsappActive)return logins.map(login=>({login,status:'Skipped - paused by Report settings'}));
  const missingPhone=eligibleLogins.filter((login)=>!contacts.has(login));
  const missingResults=await Promise.all(missingPhone.map(async(login)=>{const user=usersByLogin.get(login)||{};const status='Skipped - phone number missing';await pool.query(`INSERT INTO whatsapp_alert_history
    (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
    ['System notification',String(reference||''),'',String(user.employee||user.name||user.login||login),'',status]);return {login,status};}));
  const deliveryResults=await Promise.all([...contacts.entries()].map(async([login,contact])=>{
    let status='Sent';
    try{
      const whatsappEnv=await metaWhatsAppRuntimeEnv();
      const context={...workflowTemplate?.context,site,recipient:usersByLogin.get(login)};
      if(workflowTemplate)try{await sendMetaWhatsAppTemplate({to:contact.phone,...workflowTemplate,purpose:messagePurpose,context},{env:whatsappEnv})}
      catch(templateError){
        if(templateError.code==='WHATSAPP_POLICY_PAUSED')throw templateError;
        const fallback=reportTemplateFallback(messagePurpose,workflowTemplate.parameters,whatsappEnv.WHATSAPP_REPORT_SETTINGS,whatsappEnv.WHATSAPP_TEMPLATE_APPROVALS,`*SITE: ${site||'Not recorded'}*\n*Caliber Pulse notification*\n${message}`,context);
        await sendMetaWhatsAppText({to:contact.phone,message:fallback,purpose:messagePurpose},{env:whatsappEnv});
      }
      else await sendMetaWhatsAppText({to:contact.phone,message:`*SITE: ${String(site||'Not recorded').replace(/[*\r\n]/g,' ')}*\n*Caliber Pulse notification*\n${message}`,purpose:messagePurpose},{env:whatsappEnv});
    }
    catch(error){status=`${error.code==='WHATSAPP_POLICY_PAUSED'?'Skipped':'Failed'} - ${String(error?.message||'Meta delivery error').slice(0,160)}`;console.error(`WhatsApp notification failed for ${login}:`,error.message)}
    await pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
      ['System notification',String(reference||''),'',contact.name,contact.phone,status]);
    return {login,status};
  }));
  return [...missingResults,...deliveryResults];
}

async function genericWhatsAppAlertLogins(client,recipients,{purpose,site}){
  const selected=new Set(recipients.map(value=>String(value||'').trim().toLowerCase()).filter(Boolean));
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const excluded=new Set(rows.map(({record_data})=>record_data||{}).filter(user=>isWhatsAppReportsOnlyRecipient(user)).map(user=>String(user.login||'').trim().toLowerCase()));
  return [...new Set(rows.map(({record_data})=>record_data||{}).filter(user=>{
    const login=String(user.login||'').trim().toLowerCase(),profile=resolveMobileAccess({user});
    if(!login||excluded.has(login))return false;
    if(isWhatsAppAllAlertRecipient(user,profile))return true;
    if(profile.sessionRole!=='normal')return false;
    const sameSite=reportScopeIncludesSite(userSiteScope(user),site);
    // CRM users may read their own tickets only. Request updates can go to
    // every operational user at the site, as requested by the delivery policy.
    return purpose==='dailyUpdate'?sameSite&&['Production User','Maintenance User','MIS User'].includes(profile.assignedRole):selected.has(login);
  }).map(user=>String(user.login||'').trim().toLowerCase()))];
}

// WhatsApp delivery is one network call to Meta per recipient. Holding the HTTP
// reply until Meta answers made every create, close, verify and daily update
// feel slow, so the fan-out is handed to the event loop once the caller's own
// work is done. Delivery, retries and whatsapp_alert_history are unchanged; a
// failure is logged instead of surfacing on a click that already succeeded.
const whatsappDeliveries=new Set();
function deferWhatsAppNotifications(logins,reference,message,workflowTemplate,{workflowType='',site='',whatsappRecipients=null}={}){
  if(!logins.length&&!whatsappRecipients?.length)return null;
  const delivery=new Promise((resolve)=>{
    setImmediate(()=>{
      (async()=>{
        const audience=workflowType?whatsappRecipients??logins:await genericWhatsAppAlertLogins(pool,whatsappRecipients??logins,{purpose:workflowTemplate?.templateKey,site});
        await sendWhatsAppNotifications(pool,audience,reference,message,workflowTemplate,{workflowType,site,purpose:workflowTemplate?.templateKey||(workflowType==='closed'?'requestClosed':'')});
      })()
        .catch((error)=>console.error(`Notification for ${reference} was saved, but its WhatsApp follow-up failed.`,error?.message||error))
        .finally(()=>{whatsappDeliveries.delete(delivery);resolve();});
    });
  });
  whatsappDeliveries.add(delivery);
  return delivery;
}

async function addTicketNotifications(client,recipients,reference,message,workflowTemplate,{whatsapp=true,whatsappRecipients=null,workflowType='',site=''}={}){
  const logins=[...new Set(recipients.map((value)=>String(value||'').trim().toLowerCase()).filter(Boolean))];
  for(const login of logins){
    await client.query(`INSERT INTO crm_notifications (recipient_login,ticket_reference,message) VALUES ($1,$2,$3)`,[login,reference,message]);
  }
  if(whatsapp)deferWhatsAppNotifications(logins,reference,message,workflowTemplate,{workflowType,site,whatsappRecipients});
}

async function addTicketNotificationsBestEffort(client,recipients,reference,message,workflowTemplate,options){
  try{
    await addTicketNotifications(client,recipients,reference,message,workflowTemplate,options);
  }catch(error){
    console.error(`Request ${reference} was updated, but its follow-up notifications could not be saved.`,error);
  }
}

async function sendGenericWhatsAppAlertBestEffort(recipients,reference,message,template,site){
  try{
    const audience=await genericWhatsAppAlertLogins(pool,recipients,{purpose:template.templateKey,site});
    return await sendWhatsAppNotifications(pool,audience,reference,message,template,{site});
  }catch(error){console.error(`Saved ${reference}, but WhatsApp follow-up failed.`,error.message);return []}
}

let consolidatedReportRunning=false;

function vehicleTransferManagerRoles(session={}){
  return managerRoleSelection(session.permissions?.managerRoles?.length
    ?session.permissions.managerRoles:session.permissions?.managerRole);
}

const VEHICLE_TRANSFER_PM_ROLES=['Project Manager','Production Manager'];

function hasVehicleTransferPmRole(managerRoles=[]){
  return VEHICLE_TRANSFER_PM_ROLES.some((role)=>managerRoles.includes(role));
}

async function vehicleTransferAccessContext(session,client=pool){
  const user=await currentUserRecord(session,client);
  const managerRoles=vehicleTransferManagerRoles(session);
  const adminLevel=String(session?.permissions?.adminLevel||'').trim().toLowerCase();
  const administrator=session?.role==='super'&&['admin','super admin'].includes(adminLevel);
  const manager=session?.role==='super'&&adminLevel==='manager';
  const misUser=session?.role==='normal'&&session.assignedRole==='MIS User';
  const misManager=manager&&managerRoles.includes('MIS Manager');
  const pmManager=manager&&hasVehicleTransferPmRole(managerRoles);
  const scope=manager?managerReportScope(user):userSiteScope(user);
  return {user,administrator,manager,misUser,misManager,pmManager,scope,
    canView:administrator||misUser||misManager||pmManager,
    canSubmit:misUser||misManager};
}

function transferVisibleToContext(record,context){
  if(context.administrator)return true;
  if(context.misUser)return [record.source,record.destination].some((site)=>reportScopeIncludesSite(context.scope,site));
  if(context.manager)return [record.source,record.destination].some((site)=>reportScopeIncludesSite(context.scope,site));
  return false;
}

function transferSiteActionAllowed(context,site){
  return context.pmManager&&reportScopeIncludesSite(context.scope,site);
}

function transferMisVerificationAllowed(context,site){
  if(context.misUser)return reportScopeIncludesSite(context.scope,site);
  return context.misManager&&reportScopeIncludesSite(context.scope,site);
}

async function vehicleTransferPmLogins(client,site){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const logins=[];
  for(const row of rows){
    const user=row.record_data||{};
    const login=String(user.login||'').trim().toLowerCase();
    if(!login)continue;
    const profile=resolveMobileAccess({user});
    if(profile.sessionRole==='super'&&profile.permissions.adminLevel==='Manager'
      &&hasVehicleTransferPmRole(profile.permissions.managerRoles)
      &&userManagesSite(user,site))logins.push(login);
  }
  return [...new Set(logins)];
}

// The MIS head's logins, for the one-date OTP at a card (owner, 9 Dec 2026; shared/hr-deputations.mjs ONE_DAY_OTP_HEAD).
async function oneDayOtpHeadLogins(client){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  return [...new Set(rows.map(row=>row.record_data||{}).filter(isOneDayOtpHead).map(user=>String(user.login).trim().toLowerCase()))];
}

async function vehicleTransferMisLogins(client,site){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const logins=[];
  for(const row of rows){
    const user=row.record_data||{};
    const login=String(user.login||'').trim().toLowerCase();
    if(!login)continue;
    const profile=resolveMobileAccess({user});
    const siteMatches=reportScopeIncludesSite(userSiteScope(user),site);
    const isSiteMisUser=profile.sessionRole==='normal'&&profile.assignedRole==='MIS User'&&siteMatches;
    const isSiteMisManager=profile.sessionRole==='super'&&profile.permissions.adminLevel==='Manager'
      &&profile.permissions.managerRoles.includes('MIS Manager')&&userManagesSite(user,site);
    if(isSiteMisUser||isSiteMisManager)logins.push(login);
  }
  return [...new Set(logins)];
}

async function vehicleTransferSiteOptions(client=pool){
  const {rows}=await client.query(`SELECT master_name,record_data FROM master_records
    WHERE master_name IN ('Region master','Equipment master') ORDER BY created_at ASC`);
  const configured=REGION_DATA.flatMap((region)=>region.sites);
  for(const row of rows){
    if(row.master_name==='Region master')configured.push(...String(row.record_data?.sites||'').split(/\s*\|\s*/));
    else configured.push(row.record_data?.currentLocation||row.record_data?.location||row.record_data?.site||'');
  }
  return [...new Map(configured.map(displaySiteName).filter(Boolean).map((site)=>[canonicalSiteName(site),site])).values()];
}

app.get('/api/vehicle-transfers',requireSession,async(req,res,next)=>{
  try{
    const context=await vehicleTransferAccessContext(req.session);
    if(!context.canView)return res.status(403).json({error:'Only MIS users, MIS managers, assigned Project or Production Managers, and administrators can view vehicle transfers.'});
    const [{rows:transferRows},{rows:equipmentRows},sites]=await Promise.all([
      pool.query(`SELECT id,record_data,created_at FROM master_records WHERE master_name='Vehicle transfers' ORDER BY created_at DESC,id DESC`),
      pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Equipment master' ORDER BY created_at ASC`),
      vehicleTransferSiteOptions(),
    ]);
    const records=transferRows.map((row)=>({id:row.id,...row.record_data,
      submittedAt:row.record_data.submittedAt||row.created_at,
      status:vehicleTransferStatus(row.record_data)}))
      .filter((record)=>transferVisibleToContext(record,context))
      .map((record)=>({...record,
        canApproveSource:vehicleTransferStatus(record)===VEHICLE_TRANSFER_STATUS.SOURCE_APPROVAL&&transferSiteActionAllowed(context,record.source),
        canVerifyDestination:vehicleTransferStatus(record)===VEHICLE_TRANSFER_STATUS.MIS_VERIFICATION&&transferMisVerificationAllowed(context,record.destination),
        canAcceptDestination:vehicleTransferStatus(record)===VEHICLE_TRANSFER_STATUS.DESTINATION_ACCEPTANCE&&!record.pulseQueue&&transferSiteActionAllowed(context,record.destination),
        pulseWaiting:Boolean(record.pulseQueue),
      }));
    const equipment=equipmentRows.map((row)=>({id:row.id,...row.record_data})).filter((record)=>{
      if(!context.canSubmit)return false;
      const site=record.currentLocation||record.location||record.site;
      return reportScopeIncludesSite(context.scope,site);
    });
    res.set('Cache-Control','private, no-store');
    res.json({records,equipment,sites,capabilities:{canSubmit:context.canSubmit,canApproveSource:context.pmManager,
      canVerifyDestination:context.misUser||context.misManager,canAcceptDestination:context.pmManager}});
  }catch(error){next(error)}
});

app.post('/api/vehicle-transfers',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const context=await vehicleTransferAccessContext(req.session,client);
    if(!context.canSubmit)return res.status(403).json({error:'Only an MIS User or MIS Manager can submit a vehicle transfer.'});
    const equipmentId=Number(req.body?.equipmentMasterId);
    await client.query('BEGIN');
    const {rows:equipmentRows}=await client.query(`SELECT id,record_data FROM master_records
      WHERE master_name='Equipment master' AND id=$1 FOR UPDATE`,[equipmentId]);
    const equipmentRow=equipmentRows[0];
    if(!equipmentRow){await client.query('ROLLBACK');return res.status(404).json({error:'The selected vehicle is no longer available in Vehicle Master.'})}
    const equipment={id:equipmentRow.id,...equipmentRow.record_data};
    const source=displaySiteName(equipment.currentLocation||equipment.location||equipment.site||'');
    const permittedSource=reportScopeIncludesSite(context.scope,source);
    if(!permittedSource){await client.query('ROLLBACK');return res.status(403).json({error:'You can submit transfers only for vehicles at your assigned locations.'})}
    const transferNo=String(req.body?.transferNo||'').trim().slice(0,80)||`VT-${Date.now()}-${randomUUID().slice(0,4).toUpperCase()}`;
    const record=normalizeOperationalSiteFields({
      transferNo,transferDate:String(req.body?.transferDate||'').trim(),transferTime:String(req.body?.transferTime||'').trim(),source,
      destination:String(req.body?.destination||'').trim(),equipmentMasterId:equipmentRow.id,
      equipment:equipment.door||equipment.reg||equipment.equipmentName||equipment.itemName||'',door:equipment.door||'',reg:equipment.reg||'',
      modelNo:equipment.modelNo||equipment.model||'',manufacturerSerialNo:equipment.manufacturerSerialNo||'',lastMaintenanceDate:equipment.lastMaintenanceDate||'',
      chassisNo:equipment.chassisNo||'',driver:String(req.body?.driver||'').trim().slice(0,160),
      dieselQty:String(req.body?.dieselQty||'').trim().slice(0,80),kmr:String(req.body?.kmr||'').trim().slice(0,80),hmr:String(req.body?.hmr||'').trim().slice(0,80),
      remarks:String(req.body?.remarks||'').trim().slice(0,1000),status:VEHICLE_TRANSFER_STATUS.SOURCE_APPROVAL,
      submittedBy:req.session.name||req.session.login||'MIS',submittedLogin:String(req.session.login||'').trim().toLowerCase(),submittedAt:new Date().toISOString(),
    });
    const validationError=/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(record.transferTime)?vehicleTransferValidationError(record):'Enter the actual transfer time in IST.';
    if(validationError){await client.query('ROLLBACK');return res.status(400).json({error:validationError})}
    const duplicate=await client.query(`SELECT id,record_data FROM master_records WHERE master_name='Vehicle transfers'
      AND lower(record_data->>'transferNo')=lower($1) LIMIT 1`,[transferNo]);
    if(duplicate.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'This transfer number already exists.'})}
    const pending=await client.query(`SELECT id FROM master_records WHERE master_name='Vehicle transfers'
      AND record_data->>'equipmentMasterId'=$1 AND record_data->>'status'=ANY($2::text[]) LIMIT 1`,[
        String(equipmentRow.id),[VEHICLE_TRANSFER_STATUS.SOURCE_APPROVAL,VEHICLE_TRANSFER_STATUS.MIS_VERIFICATION,VEHICLE_TRANSFER_STATUS.DESTINATION_ACCEPTANCE]
      ]);
    if(pending.rowCount){await client.query('ROLLBACK');return res.status(409).json({error:'This vehicle already has a transfer awaiting approval or acceptance.'})}
    const {rows}=await client.query(`INSERT INTO master_records (master_name,record_data) VALUES ('Vehicle transfers',$1::jsonb)
      RETURNING id,record_data,created_at`,[JSON.stringify(record)]);
    await client.query('COMMIT');
    const saved={id:rows[0].id,...rows[0].record_data,submittedAt:rows[0].record_data.submittedAt||rows[0].created_at,status:VEHICLE_TRANSFER_STATUS.SOURCE_APPROVAL};
    const recipients=await vehicleTransferPmLogins(pool,saved.source);
    await addTicketNotificationsBestEffort(pool,recipients,saved.transferNo,`Vehicle transfer ${saved.transferNo} for ${saved.equipment} is awaiting source-site PM dispatch approval from ${saved.source} to ${saved.destination}.`,null,{whatsapp:false});
    req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action:'Submit vehicle transfer',targetType:'Vehicle transfer',targetReference:saved.transferNo,
      ...vehicleTransferAuditDetails(saved,{previousStatus:'Draft'})};
    res.status(201).json(saved);
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

app.patch('/api/vehicle-transfers/:id/source-approval',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const context=await vehicleTransferAccessContext(req.session,client);
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid vehicle transfer is required.'});
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT record_data FROM master_records WHERE id=$1 AND master_name='Vehicle transfers' FOR UPDATE`,[id]);
    const before=rows[0]?.record_data;
    if(!before){await client.query('ROLLBACK');return res.status(404).json({error:'Vehicle transfer not found.'})}
    if(!transferSiteActionAllowed(context,before.source)){await client.query('ROLLBACK');return res.status(403).json({error:'Only the assigned source-site Project Manager can approve dispatch.'})}
    if(vehicleTransferStatus(before)!==VEHICLE_TRANSFER_STATUS.SOURCE_APPROVAL){await client.query('ROLLBACK');return res.status(409).json({error:'This transfer is no longer awaiting source approval.'})}
    const updated={...before,status:VEHICLE_TRANSFER_STATUS.MIS_VERIFICATION,sourceApprovedBy:req.session.name||req.session.login||'PM',sourceApprovedLogin:String(req.session.login||'').trim().toLowerCase(),sourceApprovedAt:new Date().toISOString()};
    await client.query(`UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND master_name='Vehicle transfers'`,[JSON.stringify(updated),id]);
    await client.query('COMMIT');
    const recipients=await vehicleTransferMisLogins(pool,updated.destination);
    await addTicketNotificationsBestEffort(pool,recipients,updated.transferNo,`Vehicle transfer ${updated.transferNo} for ${updated.equipment} was dispatched from ${updated.source}. Destination-site MIS verification is required at ${updated.destination}.`,null,{whatsapp:false});
    req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action:'Release vehicle from source',targetType:'Vehicle transfer',targetReference:updated.transferNo,
      ...vehicleTransferAuditDetails(updated,{previousStatus:before.status||VEHICLE_TRANSFER_STATUS.SOURCE_APPROVAL})};
    res.json({id,...updated});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

app.patch('/api/vehicle-transfers/:id/destination-verification',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const context=await vehicleTransferAccessContext(req.session,client);
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid vehicle transfer is required.'});
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT record_data FROM master_records WHERE id=$1 AND master_name='Vehicle transfers' FOR UPDATE`,[id]);
    const before=rows[0]?.record_data;
    if(!before){await client.query('ROLLBACK');return res.status(404).json({error:'Vehicle transfer not found.'})}
    if(!transferMisVerificationAllowed(context,before.destination)){await client.query('ROLLBACK');return res.status(403).json({error:'Only an assigned destination-site MIS User or MIS Manager can verify this vehicle.'})}
    if(vehicleTransferStatus(before)!==VEHICLE_TRANSFER_STATUS.MIS_VERIFICATION){await client.query('ROLLBACK');return res.status(409).json({error:'This transfer is not awaiting destination MIS verification.'})}
    const updated={...before,status:VEHICLE_TRANSFER_STATUS.DESTINATION_ACCEPTANCE,
      destinationMisVerifiedBy:req.session.name||req.session.login||'MIS',destinationMisVerifiedLogin:String(req.session.login||'').trim().toLowerCase(),destinationMisVerifiedAt:new Date().toISOString()};
    await client.query(`UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND master_name='Vehicle transfers'`,[JSON.stringify(updated),id]);
    await client.query('COMMIT');
    const recipients=await vehicleTransferPmLogins(pool,updated.destination);
    await addTicketNotificationsBestEffort(pool,recipients,updated.transferNo,`Destination MIS verified vehicle transfer ${updated.transferNo} for ${updated.equipment} at ${updated.destination}. Destination Project Manager acceptance is now required.`,null,{whatsapp:false});
    req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action:'Verify vehicle at destination',targetType:'Vehicle transfer',targetReference:updated.transferNo,
      ...vehicleTransferAuditDetails(updated,{previousStatus:before.status})};
    res.json({id,...updated});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

// Destination PM acceptance. Pulse keeps the Equipment master, so the transfer is completed in
// Pulse first (vehicle-transfer-acceptance.mjs) and the vehicle moves here only after Pulse answers;
// before 16 Nov 2026 it moved here only and the hourly copy from Pulse moved it back.
async function notifyAcceptedVehicleTransfer(updated){
  const [sourceRecipients,destinationMisRecipients]=await Promise.all([
    vehicleTransferPmLogins(pool,updated.source),vehicleTransferMisLogins(pool,updated.destination),
  ]);
  const recipients=[updated.submittedLogin,...sourceRecipients,...destinationMisRecipients].filter(Boolean);
  const where=updated.pulseWrite?.mode==='pulse'?'Pulse and Pulse-II now show':'Vehicle Master now shows';
  await addTicketNotificationsBestEffort(pool,recipients,updated.transferNo,`Vehicle transfer ${updated.transferNo} was accepted at ${updated.destination}. ${where} ${updated.equipment} at ${updated.destination}.`,null,{whatsapp:false});
}
function acceptedTransferAudit(before,updated,action='Accept vehicle at destination'){
  const transferAudit=vehicleTransferAuditDetails(updated,{previousStatus:before.status});
  transferAudit.changedFields.push({field:'Vehicle Master location',before:before.source,after:before.destination});
  const pulse=updated.pulseWrite||{};
  transferAudit.changedFields.push({field:'Pulse',before:'',after:pulse.mode==='pulse'?`Completed in Pulse (Pulse transfer ${pulse.pulseTransferId||''}${pulse.replay?', repeated':''}${pulse.alreadyAtDestination?', vehicle was already there in Pulse':''})`:`Not sent to Pulse: ${pulse.note||'switched off'}`});
  return {eventType:'Vehicle transfer',module:'Vehicle transfers',action,targetType:'Vehicle transfer',targetReference:updated.transferNo,...transferAudit};
}

app.patch('/api/vehicle-transfers/:id/destination-acceptance',requireSession,async(req,res,next)=>{
  try{
    const context=await vehicleTransferAccessContext(req.session);
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid vehicle transfer is required.'});
    // Checks first, without a lock: Pulse is asked before any Pulse-II row is locked.
    const before=(await pool.query(`SELECT record_data FROM master_records WHERE id=$1 AND master_name='Vehicle transfers'`,[id])).rows[0]?.record_data;
    if(!before)return res.status(404).json({error:'Vehicle transfer not found.'});
    if(!transferSiteActionAllowed(context,before.destination))return res.status(403).json({error:'Only the assigned destination-site Project Manager can accept this vehicle.'});
    if(vehicleTransferStatus(before)!==VEHICLE_TRANSFER_STATUS.DESTINATION_ACCEPTANCE)return res.status(409).json({error:'This transfer is not awaiting destination PM acceptance.'});
    if(!before.destinationMisVerifiedAt)return res.status(409).json({error:'Destination MIS verification must be completed before PM acceptance.'});
    if(before.pulseQueue)return res.status(409).json({error:`${before.pulseQueue.acceptedBy||'The destination PM'} already accepted this vehicle. It moves as soon as Pulse confirms; Pulse-II keeps trying by itself.`});
    const vehicle=await findTransferEquipment(pool,before);
    if(!vehicle)return res.status(409).json({error:'The matching vehicle was not found in Vehicle Master. Update the master identity before accepting.'});
    const acceptance={acceptedAt:new Date().toISOString(),acceptedBy:req.session.name||req.session.login||'PM',acceptedLogin:String(req.session.login||'').trim().toLowerCase()};
    let pulse={mode:'local-only',note:'Sending vehicle transfers to Pulse is switched off on the Pulse Master Sync page.'};
    if(await pulseMasterWriter.transferMode()!=='off'){
      try{
        pulse=await pulseMasterWriter.completeTransfer({transfer:before,equipment:{id:vehicle.id,...vehicle.record_data},people:acceptancePeople(acceptance),route:'workflow'});
      }catch(error){
        if(error.retryable===false||error.extra?.code==='pulse_refused'){
          req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action:'Accept vehicle at destination (refused by Pulse)',targetType:'Vehicle transfer',targetReference:before.transferNo,reason:error.message};
          return res.status(409).json({error:error.message,code:'pulse_refused'});
        }
        if(!error.retryable)throw error;
        const client=await pool.connect();let queued;
        try{await client.query('BEGIN');queued=await queueAcceptance(client,{id,acceptance,error});await client.query('COMMIT');}
        catch(queueError){await client.query('ROLLBACK').catch(()=>{});throw queueError;}finally{client.release();}
        req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action:'Accept vehicle at destination (waiting for Pulse)',targetType:'Vehicle transfer',targetReference:before.transferNo,reason:error.message};
        return res.status(202).json({id,...queued,queued:true,
          message:`Accepted. Pulse could not take the transfer just now (${error.message}). The vehicle moves in Pulse and Pulse-II as soon as Pulse confirms; Pulse-II tries again every few minutes by itself.`});
      }
    }
    const client=await pool.connect();let result;
    try{await client.query('BEGIN');result=await completeAcceptance(client,{id,acceptance,pulse});await client.query('COMMIT');}
    catch(error){await client.query('ROLLBACK').catch(()=>{});throw error;}finally{client.release();}
    await notifyAcceptedVehicleTransfer(result.updated);
    req.audit=acceptedTransferAudit(result.before,result.updated);
    res.json({id,...result.updated});
  }catch(error){if(error.status&&error.status<500)return res.status(error.status).json({error:error.message});next(error)}
});

async function sendScheduledConsolidatedWhatsAppReports(now=new Date()){
  if(!databaseReady||consolidatedReportRunning)return {skipped:true};
  return {skipped:true,reason:'Fleet consolidated schedule is handled by the hierarchy report flow'};
  if(!consolidatedReportDue(now))return {skipped:true,reason:'outside scheduled report window'};
  consolidatedReportRunning=true;
  try{
    const window=consolidatedReportWindow(now);
    const [{rows:requestRows},{rows:equipmentRows},{rows:userRows}]=await Promise.all([
      pool.query(`SELECT reference,equipment_name AS equipment,door_number AS door,chassis_number AS chassis,site,status,idle_reason AS "idleReason",
        owner_name AS "user",closed_by AS "closedBy",started_at AS "startedAt",closed_at AS "closedAt",
        accepted_at AS "acceptedAt",in_progress_at AS "inProgressAt",verified_at AS "verifiedAt"
        FROM maintenance_requests
        WHERE archived_at IS NULL AND ((started_at >= $1 AND started_at < $2 AND status <> 'Closed')
           OR (closed_at >= $1 AND closed_at < $2))`,[window.start,window.end]),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Equipment master'`),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`),
    ]);
    const enriched=prepareConsolidatedRows(attachRequestOems(requestRows,equipmentRows.map(({record_data})=>record_data||{})),window.end);
    const openRequests=enriched.filter((request)=>request.status!=='Closed'&&!request.closedAt);
    const closedRequests=enriched.filter((request)=>Boolean(request.closedAt));
    let sent=0,failed=0,skipped=0;
    for(const row of userRows){
      const user=row.record_data||{};
      const profile=resolveMobileAccess({user});
      if(profile.sessionRole!=='super')continue;
      const isAdmin=profile.permissions.adminLevel==='Admin';
      const isManager=profile.permissions.adminLevel==='Manager';
      if(!isAdmin&&!isManager)continue;
      const login=String(user.login||'').trim().toLowerCase();
      const phone=String(user.phone||user.phoneNo||user.phoneNumber||'').trim();
      if(!login)continue;
      let scope=managerReportScope(user);
      if(isAdmin&&scope.sites!==null&&!scope.sites.length)scope={key:'ALL',label:'All regions',sites:null};
      if(scope.sites!==null&&!scope.sites.length){skipped++;continue}
      const scopedOpen=openRequests.filter((request)=>reportScopeIncludesSite(scope,request.site));
      const scopedClosed=closedRequests.filter((request)=>reportScopeIncludesSite(scope,request.site));
      const claim=await pool.query(`INSERT INTO whatsapp_consolidated_report_runs
        (slot_key,recipient_login,scope_key,status,attempts,updated_at) VALUES ($1,$2,$3,'Sending',1,NOW())
        ON CONFLICT (slot_key,recipient_login,scope_key) DO UPDATE
          SET status='Sending',attempts=whatsapp_consolidated_report_runs.attempts+1,updated_at=NOW()
          WHERE whatsapp_consolidated_report_runs.status LIKE 'Failed%' AND whatsapp_consolidated_report_runs.attempts<3
        RETURNING id`,[window.slotKey,login,scope.key]);
      if(!claim.rowCount){skipped++;continue}
      const recipientName=String(user.employee||user.name||user.login||login);
      let status='Sent';
      try{
        if(!phone)throw new Error('Phone number missing');
        const summary=`SCOPE: ${scope.label}\nWINDOW: ${reportDateTime(window.start)} - ${reportDateTime(window.end)}\nOFF ROAD / OPEN: ${scopedOpen.length}\nON ROAD / CLOSED: ${scopedClosed.length}\nThe complete report is attached as a PDF.`;
        const whatsappEnv=await metaWhatsAppRuntimeEnv();
        try{await sendMetaWhatsAppTemplate({to:phone,templateKey:'consolidatedRequestReport',parameters:[summary],context:{report:{site:scope.label,title:'Fleet consolidated report',period:`${reportDateTime(window.start)} to ${reportDateTime(window.end)}`,summary}}},{env:whatsappEnv})}
        catch(templateError){console.warn('Consolidated WhatsApp notification template unavailable; attempting PDF delivery:',templateError.message)}
        const pdf=await buildFleetConsolidatedReportPdf({scopeLabel:scope.label,start:window.start,end:window.end,openRequests:scopedOpen,closedRequests:scopedClosed});
        await sendMetaWhatsAppDocument({to:phone,buffer:pdf,filename:reportFilename('Fleet',scope.key,window.slotKey),caption:`*SITE: ${scope.label}*\n*Caliber Pulse | Fleet consolidated report*\n*Period:* ${reportDateTime(window.start)} to ${reportDateTime(window.end)} IST\nOpen the attached PDF for complete details.`},{env:whatsappEnv});
        sent++;
      }catch(error){
        status=`Failed - ${String(error?.message||'Meta delivery error').slice(0,160)}`;
        failed++;
        console.error(`Consolidated WhatsApp report failed for ${login}:`,error.message);
      }
      await Promise.all([
        pool.query(`UPDATE whatsapp_consolidated_report_runs SET status=$1,updated_at=NOW() WHERE id=$2`,[status,claim.rows[0].id]),
        pool.query(`INSERT INTO whatsapp_alert_history
          (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
          ['Consolidated request report',scope.label,window.slotKey,recipientName,phone,status]),
      ]);
    }
    return {slotKey:window.slotKey,sent,failed,skipped,open:openRequests.length,closed:closedRequests.length};
  }finally{consolidatedReportRunning=false}
}

async function publishCrmReportFiles({scopeLabel,start,end,openTickets=[],closedTickets=[],slotKey,scopeKey,baseUrl=publicBaseUrl()}){
  const data={scopeLabel,start,end,openTickets,closedTickets};
  const pdf=await buildTicketConsolidatedReportPdf(data);
  const table=buildTicketReportTable(data);
  const xlsx=buildXlsxWorkbookBuffer(table.title,table.columns,table.rows);
  const pdfFilename=siteReportFilename('CRM',scopeLabel,slotKey,'pdf');
  const xlsxFilename=pdfFilename.replace(/\.pdf$/i,'.xlsx');
  const pdfCode=randomUUID().replace(/-/g,'').slice(0,10),xlsxCode=randomUUID().replace(/-/g,'').slice(0,10);
  // Expired report contents are retained; access expiry does not authorize deletion.
  await pool.query(`INSERT INTO published_reports (id,short_code,filename,content_type,file_data,expires_at) VALUES
    ($1,$2,$3,'application/pdf',$4,NOW()+INTERVAL '14 days'),
    ($5,$6,$7,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',$8,NOW()+INTERVAL '14 days')`,
    [randomUUID(),pdfCode,pdfFilename,pdf,randomUUID(),xlsxCode,xlsxFilename,xlsx]);
  const pdfUrl=`${baseUrl}/r/${pdfCode}`,xlsxUrl=`${baseUrl}/r/${xlsxCode}`;
  return {pdf,pdfFilename,pdfUrl,xlsxUrl,message:buildTicketWhatsAppReport({...data,pdfUrl,xlsxUrl})};
}

function crmReportGroups({user,profile,reportSettings,scheduleSettings,userSchedule,hierarchyRule,now}){
  const designation=flowDesignationForUser(user,profile);
  if(designation&&userSchedule&&(!userSchedule.designationKey||userSchedule.designationKey===designation.key)){
    const roleSettings=hierarchyRule?applyHierarchyDeliveryRule(scheduleSettings,designation.key,hierarchyRule):scheduleSettings;
    const effective=applyUserReportScheduleOverride(roleSettings,designation.key,userSchedule);
    const allowed=effective.designations[designation.key];
    const login=reportRecipientLogin(user);
    if(!allowed?.allRecipients&&!allowed?.recipientLogins?.includes(login))return [];
    return combineReportWindowGroups(reportsDueForDesignation(designation.key,now,20,effective)).map(group=>({...group,slotKey:`CRM-${group.slotKey}`}));
  }
  // A delayed poll can cover multiple nearby slots. Keep each existing CRM
  // claim key so retries and already-sent reports remain independently tracked.
  const windows=scheduledReportWindowsDue(reportSettings.crm,now,20)
    .map(window=>({...window,slotKey:ticketReportWindow(window.end,reportSettings.crm).slotKey}));
  return windows.map(window=>({window,slotKey:window.slotKey,scheduleKey:'crm-default'}));
}

let consolidatedTicketReportRunning=false;
// Scheduled reports reach connected users on Telegram even when WhatsApp is
// switched off or they have no phone number. Who gets which report, when and
// for which sites still comes from Report settings and the hierarchy.
async function telegramChatsByLogin(){
  if(!telegramConfiguration().botToken)return new Map();
  const {rows}=await pool.query('SELECT login,chat_id AS "chatId" FROM telegram_user_links');
  return new Map(rows.map(({login,chatId})=>[login,chatId]));
}
async function sendReportToTelegram(chatId,message,purpose){
  try{await sendTelegramText({chatId,message,purpose});return true}
  catch(error){
    console.error('Telegram report delivery failed:',error.message);
    if(Number(error.status)===403)await disconnectTelegramChat(chatId).catch(()=>{});
    return false;
  }
}
// Matches on the last 10 digits, so +91 and spacing differences do not matter.
async function telegramChatForPhone(phone){
  const digits=String(phone||'').replace(/\D/g,'').slice(-10);
  if(digits.length<10||!telegramConfiguration().botToken)return '';
  const {rows}=await pool.query(`SELECT l.chat_id FROM telegram_user_links l
    JOIN master_records m ON m.master_name='Users & employees' AND lower(trim(m.record_data->>'login'))=l.login
    WHERE right(regexp_replace(COALESCE(NULLIF(m.record_data->>'phone',''),NULLIF(m.record_data->>'phoneNo',''),m.record_data->>'phoneNumber',''),'\\D','','g'),10)=$1
    LIMIT 1`,[digits]);
  return rows[0]?.chat_id||'';
}
const reportDeliveryStatus=(whatsappSent,telegramSent)=>whatsappSent&&telegramSent?'Sent by WhatsApp and Telegram':telegramSent?'Sent by Telegram':'Sent';

async function sendScheduledConsolidatedTicketReports(now=new Date()){
  if(!databaseReady||consolidatedTicketReportRunning)return {skipped:true};
  const storedSettings=await storedWhatsAppReportSettings();
  const whatsappOn=whatsappPurposeEnabled(storedSettings,'consolidatedTicketReport',now);
  const telegramChats=await telegramChatsByLogin();
  if(!whatsappOn&&!telegramChats.size)return {skipped:true,reason:'paused by Report settings'};
  // The CRM switch pauses WhatsApp only; its days, times and roles still apply to Telegram.
  const reportSettings={...storedSettings,crm:{...storedSettings.crm,enabled:true}};
  consolidatedTicketReportRunning=true;
  try{
    const [{rows:userRows},{rows:hierarchyRows},{rows:equipmentRows},scheduleSettings,userScheduleOverrides]=await Promise.all([
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Hierarchy master' ORDER BY created_at ASC`),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Equipment master'`),
      storedHierarchyReportScheduleSettings(),storedUserReportScheduleOverrides(),
    ]);
    const windows=new Map(),bundles=new Map();
    let sent=0,failed=0,skipped=0;
    for(const row of userRows){
      const user=row.record_data||{},profile=resolveMobileAccess({user});
      if(profile.sessionRole!=='super')continue;
      // Legacy manager accounts may normalize to Admin permissions. Directors
      // retain their existing account category for the CRM report switches.
      const crmRole={admin:'Admin',manager:'Manager',superAdmin:'Super Admin'}[whatsAppRecipientRole(user,profile)]||profile.permissions.adminLevel;
      if(!reportSettings.crm.recipientRoles.includes(crmRole))continue;
      const login=reportRecipientLogin(user),phone=String(user.phone||user.phoneNo||user.phoneNumber||'').trim();
      if(!login)continue;
      const telegramChat=telegramChats.get(login)||'';
      if(!whatsappOn&&!telegramChat)continue;
      const designation=flowDesignationForUser(user,profile);
      const hierarchyRule=designation?hierarchyRuleForDesignation(hierarchyRows,designation):null;
      const scope=hierarchyRecipientReportScope(user,profile,hierarchyRule?.siteAccess);
      if(Array.isArray(scope.sites)&&!scope.sites.length){skipped++;continue}
      const groups=crmReportGroups({user,profile,reportSettings,scheduleSettings,userSchedule:userScheduleOverrides.get(login),hierarchyRule,now});
      for(const group of groups){
        const {window,slotKey}=group,key=`${window.start.toISOString()}/${window.end.toISOString()}`;
        if(!windows.has(key)){
          const {rows}=await pool.query(`SELECT reference,site,creator_name AS "user",message AS remarks,status,
            created_at AS "openedAt",resolved_at AS "resolvedAt" FROM crm_tickets
            WHERE (created_at >= $1 AND created_at < $2) OR (resolved_at >= $1 AND resolved_at < $2)`,[window.start,window.end]);
          const tickets=rows.filter(ticket=>timestampInReportWindow(ticket.openedAt,window)||timestampInReportWindow(ticket.resolvedAt,window))
            .map(ticket=>ticket.resolvedAt&&new Date(ticket.resolvedAt)>=window.end?{...ticket,resolvedAt:null,status:'Open'}:ticket);
          windows.set(key,prepareTicketReportRows(tickets,window.end));
        }
        const tickets=windows.get(key).filter(ticket=>reportScopeIncludesSite(scope,ticket.site));
        const sites=reportSites({requests:tickets,equipmentRecords:equipmentRows.map(row=>row.record_data||{})},scope);
        const selectedSites=sites.filter(site=>reportSettings.crm.sendEmpty||tickets.some(ticket=>canonicalSiteName(ticket.site)===site));
        if(!selectedSites.length){skipped++;continue}
        const claim=await pool.query(`INSERT INTO whatsapp_consolidated_report_runs
            (slot_key,recipient_login,scope_key,status,attempts,updated_at) VALUES ($1,$2,$3,'Sending',1,NOW())
            ON CONFLICT (slot_key,recipient_login,scope_key) DO UPDATE
              SET status='Sending',attempts=whatsapp_consolidated_report_runs.attempts+1,updated_at=NOW()
              WHERE whatsapp_consolidated_report_runs.status LIKE 'Failed%' AND whatsapp_consolidated_report_runs.attempts<3
            RETURNING id`,[slotKey,login,'CRM-SELECTED-LOCATIONS']);
        if(!claim.rowCount){skipped++;continue}
        const recipientName=String(user.employee||user.name||user.login||login);
        let status='Sent';
        try{
          if(!phone&&!telegramChat)throw new Error('Phone number missing');
          const siteReports=[],siteBundles=[];
          for(const site of selectedSites){
            const selected=tickets.filter(ticket=>canonicalSiteName(ticket.site)===site);
            const scopedOpen=selected.filter(ticket=>!ticket.resolvedAt),scopedClosed=selected.filter(ticket=>Boolean(ticket.resolvedAt));
            const bundleKey=`${key}/${site}`;
            if(!bundles.has(bundleKey))bundles.set(bundleKey,publishCrmReportFiles({scopeLabel:displaySiteName(site),start:window.start,end:window.end,openTickets:scopedOpen,closedTickets:scopedClosed,slotKey,scopeKey:site}));
            const bundle=await bundles.get(bundleKey);
            siteBundles.push(bundle);
            siteReports.push(siteReportMessageContext({kind:'CRM',site,window,count:selected.length,pdfUrl:bundle.pdfUrl,xlsxUrl:bundle.xlsxUrl,summary:`${selected.length} tickets with activity | ${scopedOpen.length} open | ${scopedClosed.length} resolved`}));
          }
          const delivery=recipientReportMessage({kind:'CRM',window,reports:siteReports});
          const telegramSent=telegramChat?await sendReportToTelegram(telegramChat,delivery.message,'consolidatedTicketReport'):false;
          if(!whatsappOn||!phone){
            if(!telegramSent)throw new Error(phone?'WhatsApp paused and Telegram delivery failed':'Phone number missing');
            status=reportDeliveryStatus(false,true);
          }else{
          if(telegramSent)status=reportDeliveryStatus(true,true);
          try{
          const env=await metaWhatsAppRuntimeEnv();
          try{await sendMetaWhatsAppTemplate({to:phone,templateKey:'consolidatedTicketReport',parameters:[delivery.message],context:{report:delivery.reportContext}},{env})}
          catch(templateError){
            // An uncertain response may already have delivered the message.
            // Fall back only after a definite unavailable-template rejection.
            if(templateError.code==='WHATSAPP_POLICY_PAUSED'||Number(templateError.metaCode)!==132001)throw templateError;
            if(siteBundles.length===1){
              const bundle=siteBundles[0];
              await sendMetaWhatsAppDocument({to:phone,buffer:bundle.pdf,purpose:'consolidatedTicketReport',filename:bundle.pdfFilename,caption:delivery.message},{env});
            }else{
              await sendMetaWhatsAppText({to:phone,message:delivery.message,purpose:'consolidatedTicketReport'},{env});
            }
          }
          }catch(whatsappError){
            // Telegram already delivered this slot; a retry would duplicate it there.
            if(!telegramSent)throw whatsappError;
            status=`Sent by Telegram. WhatsApp failed: ${String(whatsappError?.message||'').slice(0,120)}`;
          }
          }
          sent++;
        }catch(error){status=`Failed - ${String(error?.message||'CRM delivery error').slice(0,160)}`;failed++;console.error(`CRM report failed for ${login}:`,error.message)}
        await Promise.all([
          pool.query(`UPDATE whatsapp_consolidated_report_runs SET status=$1,updated_at=NOW() WHERE id=$2`,[status,claim.rows[0].id]),
          pool.query(`INSERT INTO whatsapp_alert_history
              (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,['Consolidated CRM report',selectedSites.map(displaySiteName).join(' | '),slotKey,recipientName,phone,status]),
        ]);
      }
    }
    return {sent,failed,skipped};
  }finally{consolidatedTicketReportRunning=false}
}

async function directorReportSourceData(){
  const [{rows:requestRows},{rows:equipmentRows},{rows:transferRows},{rows:shiftRows}]=await Promise.all([
    pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL ORDER BY created_at DESC`),
    pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Equipment master' ORDER BY created_at ASC`),
    pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Vehicle transfers' ORDER BY created_at ASC`),
    pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Shift Master' ORDER BY created_at ASC`),
  ]);
  return {
    requests:await attachDailyRemarks(requestsVisibleGlobally(requestRows)),
    equipmentRecords:equipmentRows.map(({id,record_data})=>({id,...record_data})),
    transferRecords:transferRows.map(({id,record_data})=>({id,...record_data})),
    shiftRecords:shiftRows.map(({id,record_data})=>({id,...record_data})),
  };
}

function splitHierarchyValues(value){
  return String(value||'').split(/\s*\|\s*/).map((item)=>item.trim()).filter(Boolean);
}

function sourceDataForSites(sourceData,siteAccess=''){
  const sites=splitHierarchyValues(siteAccess).map(canonicalSiteName).filter(Boolean);
  if(!sites.length)return sourceData;
  const includesSite=(value)=>sites.includes(canonicalSiteName(value));
  return {
    requests:sourceData.requests.filter((request)=>includesSite(request.site||request.reportSite)),
    equipmentRecords:sourceData.equipmentRecords.filter((record)=>includesSite(record.currentLocation||record.location||record.site)),
    transferRecords:sourceData.transferRecords.filter((record)=>includesSite(record.destination||record.currentLocation||record.location||record.source)),
    shiftRecords:(sourceData.shiftRecords||[]).filter((record)=>includesSite(record.site)),
  };
}

function hierarchyRuleForDesignation(records=[],designation={}){
  const wanted=String(designation.label||'').trim().toLowerCase();
  return records.map((row)=>row.record_data||row)
    .find((record)=>String(record.designation||'').trim().toLowerCase()===wanted);
}

async function publishDirectorReportFiles({baseUrl,slotKey,now=new Date(),reportTitles=null,heading="Director's Daily Report",scheduleLabel='Daily 07:00:00 PM IST',siteAccess='',eventRequest=null,window=null,sourceData:providedSource=null}){
  if(window){
    const sourceData=providedSource||await directorReportSourceData();
    const tables=buildSiteFleetReportTables({source:sourceData,site:siteAccess,window,reportTitles:reportTitles||[]});
    const site=displaySiteName(siteAccess);
    const title=`${site} - Consolidated fleet report`;
    const subtitle=`${formatDisplayDateTime(window.start)} to ${formatDisplayDateTime(window.end)} IST`;
    const pdf=await buildTableBundlePdf({title,subtitle,tables,generatedAt:now});
    const xlsx=buildXlsxReportBundleBuffer({title:`${title} | ${subtitle}`,tables});
    const pdfFilename=siteReportFilename('Fleet',site,slotKey,'pdf'),xlsxFilename=siteReportFilename('Fleet',site,slotKey,'xlsx');
    const pdfCode=randomUUID().replace(/-/g,'').slice(0,16),xlsxCode=randomUUID().replace(/-/g,'').slice(0,16);
    // Expired report contents are retained; access expiry does not authorize deletion.
    await pool.query(`INSERT INTO published_reports (id,short_code,filename,content_type,file_data,expires_at) VALUES
      ($1,$2,$3,'application/pdf',$4,NOW()+INTERVAL '14 days'),
      ($5,$6,$7,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',$8,NOW()+INTERVAL '14 days')`,
      [randomUUID(),pdfCode,pdfFilename,pdf,randomUUID(),xlsxCode,xlsxFilename,xlsx]);
    const pdfUrl=`${baseUrl}/r/${pdfCode}`,xlsxUrl=`${baseUrl}/r/${xlsxCode}`;
    return {slotKey,generatedAt:now,links:[{title,site,pdfUrl,xlsxUrl,rowCount:tables[0].rows.length}],
      files:[{filename:pdfFilename,contentType:'application/pdf',content:pdf},{filename:xlsxFilename,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',content:xlsx}],
      reportContext:siteReportMessageContext({site,window,count:tables[0].rows.length,pdfUrl,xlsxUrl}),
      message:buildSiteReportMessage({site,window,count:tables[0].rows.length,pdfUrl,xlsxUrl})};
  }
  const selectedTitles=reportTitles?new Set(reportTitles):null;
  const sourceData=sourceDataForSites(await directorReportSourceData(),siteAccess);
  if(eventRequest)sourceData.requests=sourceDataForSites({requests:[eventRequest],equipmentRecords:[],transferRecords:[],shiftRecords:sourceData.shiftRecords||[]},siteAccess).requests;
  const tables=buildDirectorReportTables(sourceData).filter((table)=>!selectedTitles||selectedTitles.has(table.title));
  // Expired report contents are retained; access expiry does not authorize deletion.
  const links=[];
  const files=[];
  const shortReportCode=()=>randomUUID().replace(/-/g,'').slice(0,10);
  for(const table of tables){
    const pdf=await buildTableExportPdf({title:table.pdfTitle||table.title,columns:table.columns.map((column)=>({label:column.label})),rows:table.rows});
    const xlsx=buildXlsxWorkbookBuffer(table.title,table.columns,table.rows);
    const pdfId=randomUUID(),xlsxId=randomUUID();
    const pdfCode=shortReportCode(),xlsxCode=shortReportCode();
    const pdfFilename=directorReportFilename(table.title,'pdf',slotKey);
    const xlsxFilename=directorReportFilename(table.title,'xlsx',slotKey);
    await pool.query(`INSERT INTO published_reports (id,short_code,filename,content_type,file_data,expires_at) VALUES
      ($1,$2,$3,'application/pdf',$4,NOW()+INTERVAL '14 days'),
      ($5,$6,$7,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',$8,NOW()+INTERVAL '14 days')`,
      [pdfId,pdfCode,pdfFilename,pdf,xlsxId,xlsxCode,xlsxFilename,xlsx]);
    links.push({
      title:table.title,department:table.department,rowCount:table.rows.length,
      pdfUrl:`${baseUrl}/r/${pdfCode}`,
      xlsxUrl:`${baseUrl}/r/${xlsxCode}`,
    });
    files.push(
      {filename:pdfFilename,contentType:'application/pdf',content:pdf},
      {filename:xlsxFilename,contentType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',content:xlsx},
    );
  }
  const message=buildDirectorWhatsAppMessage({generatedAt:now,links,heading,scheduleLabel,siteScope:siteAccess||'All permitted sites'});
  return {slotKey,generatedAt:now,links,files,message,reportContext:{site:siteAccess||'All permitted sites',title:heading,period:formatDisplayDateTime(now),summary:message}};
}

async function publishDirectorReportArchive({baseUrl,slotKey,files=[]}){
  if(!files.length)return null;
  const archive=buildDirectorReportArchiveBuffer(files);
  const archiveId=randomUUID(),archiveCode=randomUUID().replace(/-/g,'').slice(0,10);
  const filename=`caliber-pulse-director-reports-${slotKey}.zip`;
  await pool.query(`INSERT INTO published_reports (id,short_code,filename,content_type,file_data,expires_at)
    VALUES ($1,$2,$3,'application/zip',$4,NOW()+INTERVAL '14 days')`,
    [archiveId,archiveCode,filename,archive]);
  return {filename,url:`${baseUrl}/r/${archiveCode}`,size:archive.length};
}

async function sendDirectorReportBundle({recipientPhone,recipientName='Director',baseUrl=publicBaseUrl(),now=new Date(),manual=false}={}){
  if(!databaseReady)return {skipped:true,reason:'database is not ready'};
  const window=directorReportWindow(now);
  const phone=String(recipientPhone||'').trim();
  if(!phone)return {skipped:true,reason:'phone number missing'};
  const recipientKey=manual?`manual:${phone}`:`director:${phone}`;
  const claim=await pool.query(`INSERT INTO whatsapp_consolidated_report_runs
    (slot_key,recipient_login,scope_key,status,attempts,updated_at) VALUES ($1,$2,'DIRECTOR','Sending',1,NOW())
    ON CONFLICT (slot_key,recipient_login,scope_key) DO UPDATE
      SET status='Sending',attempts=whatsapp_consolidated_report_runs.attempts+1,updated_at=NOW()
      WHERE $3::boolean OR (whatsapp_consolidated_report_runs.status LIKE 'Failed%' AND whatsapp_consolidated_report_runs.attempts<3)
    RETURNING id`,[window.slotKey,recipientKey,manual]);
  if(!claim.rowCount)return {skipped:true,reason:'already sent for this Director slot',slotKey:window.slotKey};
  let status='Sent',bundle=null;
  try{
    bundle=await publishDirectorReportFiles({baseUrl,slotKey:window.slotKey,now});
    await sendMetaWhatsAppTemplate({
      to:phone,
      templateKey:'consolidatedRequestReport',purpose:manual?'manualReports':'consolidatedRequestReport',
      parameters:[bundle.message],context:{report:bundle.reportContext||{site:'All permitted sites',title:'Fleet report bundle',period:formatDisplayDateTime(bundle.generatedAt),summary:bundle.message}},
    },{env:await metaWhatsAppRuntimeEnv()});
  }catch(error){
    status=`Failed - ${String(error?.message||'Director WhatsApp delivery error').slice(0,160)}`;
    console.error(`Director WhatsApp report failed for ${phone}:`,error.message);
  }
  await Promise.all([
    pool.query(`UPDATE whatsapp_consolidated_report_runs SET status=$1,updated_at=NOW() WHERE id=$2`,[status,claim.rows[0].id]),
    pool.query(`INSERT INTO whatsapp_alert_history
      (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
      ['Director linked report bundle','All departments',window.slotKey,recipientName,phone,status]),
  ]);
  return {slotKey:window.slotKey,status,reportCount:bundle?.links?.length||0,links:bundle?.links||[],message:bundle?.message||''};
}

async function sendScheduledDirectorReportBundles(now=new Date()){
  return {skipped:true,reason:'Director schedule is handled by the hierarchy report flow'};
}

function combineReportWindowGroups(groups=[]){
  const combined=new Map();
  for(const group of groups){
    if(!group.window)continue;
    const key=`${group.window.start.toISOString()}/${group.window.end.toISOString()}`;
    const current=combined.get(key)||{window:group.window,reports:[],slotKeys:[],scheduleKeys:[],labels:[]};
    current.reports.push(...group.reports);current.slotKeys.push(group.slotKey);current.scheduleKeys.push(group.scheduleKey);current.labels.push(group.scheduleLabel);combined.set(key,current);
  }
  return [...combined.values()].map(group=>({...group,reports:[...new Set(group.reports)],slotKey:group.slotKeys.sort().join('+'),scheduleKey:group.scheduleKeys.sort().join('+'),scheduleLabel:[...new Set(group.labels)].join(' + ')}));
}

let hierarchyReportRunning=false;
async function sendScheduledHierarchyReportBundles(now=new Date(),event=null){
  if(event)return {skipped:true,reason:'Individual events use alerts; reports are consolidated at scheduled times.'};
  if(!databaseReady||hierarchyReportRunning)return {skipped:true};
  const whatsappOn=whatsappPurposeEnabled(await storedWhatsAppReportSettings(),'consolidatedRequestReport',now);
  const telegramChats=await telegramChatsByLogin();
  if(!whatsappOn&&!telegramChats.size)return {skipped:true,reason:'paused by Report settings'};
  hierarchyReportRunning=true;
  try{
    const [{rows:userRows},{rows:hierarchyRows},scheduleSettings,userScheduleOverrides]=await Promise.all([
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees' ORDER BY created_at ASC`),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Hierarchy master' ORDER BY created_at ASC`),
      storedHierarchyReportScheduleSettings(),storedUserReportScheduleOverrides(),
    ]);
    let sourceData=null;
    const bundles=new Map();
    let sent=0,failed=0,skipped=0;
    for(const row of userRows){
      const user=row.record_data||{},profile=resolveMobileAccess({user});
      const designation=flowDesignationForUser(user,profile);
      if(!designation)continue;
      const designationSettings=scheduleSettings.designations[designation.key];
      const login=reportRecipientLogin(user);
      if(!designationSettings?.allRecipients&&!designationSettings?.recipientLogins?.includes(login)){skipped++;continue}
      const hierarchyRule=hierarchyRuleForDesignation(hierarchyRows,designation);
      const roleScheduleSettings=hierarchyRule?applyHierarchyDeliveryRule(scheduleSettings,designation.key,hierarchyRule):scheduleSettings;
      const effectiveScheduleSettings=applyUserReportScheduleOverride(roleScheduleSettings,designation.key,userScheduleOverrides.get(login)||null);
      if(hierarchyRule){
        // Only report rows this recipient may receive can advance the window.
        // The effective settings are a fresh per-recipient copy.
        const effectiveDesignation=effectiveScheduleSettings.designations[designation.key];
        effectiveDesignation.schedules=effectiveDesignation.schedules.map(schedule=>({...schedule,
          reports:schedule.reports.filter(title=>hierarchyAccessAllowsReport(hierarchyRule.reportAccess,title)),
        }));
      }
      const dueGroups=combineReportWindowGroups(reportsDueForDesignation(designation.key,now,20,effectiveScheduleSettings));
      if(!dueGroups.length)continue;
      const recipientScope=hierarchyRecipientReportScope(user,profile,hierarchyRule?.siteAccess);
      if(Array.isArray(recipientScope.sites)&&!recipientScope.sites.length){skipped++;continue}
      const phone=String(user.phone||user.phoneNo||user.phoneNumber||'').trim();
      const recipientName=String(user.employee||user.name||user.login||designation.label);
      const telegramChat=telegramChats.get(login)||'';
      if(!telegramChat&&(!phone||!whatsappOn)){skipped++;continue}
      sourceData??=await directorReportSourceData();
      const sites=reportSites(sourceData,recipientScope);
      for(const group of dueGroups){
        const reportTitles=group.reports.filter(title=>!hierarchyRule||hierarchyAccessAllowsReport(hierarchyRule.reportAccess,title));
        if(!reportTitles.length){skipped++;continue}
        if(!sites.length){skipped++;continue}
        const {slotKey,scheduleKey,window,scheduleLabel}=group;
        const claim=await pool.query(`INSERT INTO whatsapp_consolidated_report_runs
            (slot_key,recipient_login,scope_key,status,attempts,updated_at) VALUES ($1,$2,$3,'Sending',1,NOW())
            ON CONFLICT (slot_key,recipient_login,scope_key) DO UPDATE
              SET status='Sending',attempts=whatsapp_consolidated_report_runs.attempts+1,updated_at=NOW()
              WHERE whatsapp_consolidated_report_runs.status LIKE 'Failed%' AND whatsapp_consolidated_report_runs.attempts<3
            RETURNING id`,[slotKey,login,`HIERARCHY-${designation.key}-${scheduleKey}-SELECTED-LOCATIONS`]);
        if(!claim.rowCount){skipped++;continue}
        let status='Sent';
        try{
          const siteReports=[];
          for(const site of sites){
            const bundleKey=JSON.stringify([site,window.start,window.end,[...reportTitles].sort()]);
            if(!bundles.has(bundleKey))bundles.set(bundleKey,publishDirectorReportFiles({baseUrl:publicBaseUrl(),slotKey,now,reportTitles,siteAccess:site,heading:`${designation.label} Consolidated Report`,scheduleLabel,window,sourceData}));
            const bundle=await bundles.get(bundleKey);
            siteReports.push(bundle.reportContext);
          }
          const delivery=recipientReportMessage({window,reports:siteReports});
          const telegramSent=telegramChat?await sendReportToTelegram(telegramChat,delivery.message,'consolidatedRequestReport'):false;
          if(whatsappOn&&phone){
            try{
              const env=await metaWhatsAppRuntimeEnv();
              await sendMetaWhatsAppTemplate({to:phone,templateKey:'consolidatedRequestReport',purpose:'consolidatedRequestReport',parameters:[delivery.message],context:{report:delivery.reportContext}},{env});
              status=reportDeliveryStatus(true,telegramSent);
            }catch(whatsappError){
              // Telegram already delivered this slot; a retry would duplicate it there.
              if(!telegramSent)throw whatsappError;
              status=`Sent by Telegram. WhatsApp failed: ${String(whatsappError?.message||'').slice(0,120)}`;
            }
          }else if(telegramSent)status=reportDeliveryStatus(false,true);
          else throw new Error('Telegram delivery failed');
          sent++;
        }catch(error){
          status=`Failed - ${String(error?.message||'Hierarchy WhatsApp delivery error').slice(0,160)}`;failed++;
          console.error(`Hierarchy WhatsApp report failed for ${recipientName}:`,error.message);
        }
        await Promise.all([
            pool.query(`UPDATE whatsapp_consolidated_report_runs SET status=$1,updated_at=NOW() WHERE id=$2`,[status,claim.rows[0].id]),
            pool.query(`INSERT INTO whatsapp_alert_history
              (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,['Consolidated fleet report',sites.map(displaySiteName).join(' | '),slotKey,recipientName,phone,status]),
        ]);
      }
    }
    return {sent,failed,skipped};
  }finally{hierarchyReportRunning=false}
}

async function sendRequestEventReports(){
  return {skipped:true,reason:'Individual events use alerts; reports are consolidated at scheduled times.'};
}

// The Director report bundle stores report files of every site and answers with their links, so only an MIS administrator
// starts it (owner, 7 Dec 2026, with "SIGN-IN"). Until that day any login with the Reports menu could, by a hand-made request.
app.post('/api/reports/director/send-test',requireSuper,requireMisAdministrator,async(req,res,next)=>{
  try{
    const recipientPhone=String(req.body?.recipientPhone||'').trim();
    const recipientName=String(req.body?.recipientName||'Director test recipient').trim()||'Director test recipient';
    const now=req.body?.now?new Date(req.body.now):new Date();
    const result=await sendDirectorReportBundle({recipientPhone,recipientName,baseUrl:publicBaseUrl(req),now,manual:true});
    const status=String(result.status||'');
    if(status.startsWith('Failed'))return res.status(502).json(result);
    res.json(result);
  }catch(error){next(error)}
});

app.post('/api/reports/director/send-email-test',requireSuper,requireMisAdministrator,async(req,res,next)=>{
  try{
    const recipientEmail=String(req.body?.recipientEmail||'').trim();
    const now=req.body?.now?new Date(req.body.now):new Date();
    const window=directorReportWindow(now);
    const bundle=await publishDirectorReportFiles({baseUrl:publicBaseUrl(req),slotKey:window.slotKey,now});
    const archive=await publishDirectorReportArchive({baseUrl:publicBaseUrl(req),slotKey:window.slotKey,files:bundle.files});
    const result=await sendDirectorReportEmail({to:recipientEmail,bundle:{...bundle,archiveUrl:archive?.url},attachZip:req.body?.attachZip===true});
    if(!result.sent)return res.status(502).json({slotKey:window.slotKey,status:'Failed',reason:result.reason});
    res.json({slotKey:window.slotKey,status:'Sent',reportCount:bundle.links.length,accepted:result.accepted,attachmentCount:result.attachmentCount,archiveUrl:archive?.url,archiveSize:archive?.size});
  }catch(error){next(error)}
});

async function misTicketRecipients(client){
 const {rows}=await client.query("SELECT DISTINCT login_name,permissions FROM auth_sessions WHERE permissions->>'separateMisCredentials'='true'");
 return {adminLogins:rows.filter(row=>isMisAdministrator({role:'super',permissions:row.permissions})).map(row=>row.login_name),managerLogins:[]};
}
async function ticketSuperRecipients(client,{creatorRole,site}){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const adminLogins=[];
  const managerLogins=[];
  for(const row of rows){
    const user=row.record_data||{};
    const login=String(user.login||'').trim().toLowerCase();
    if(!login)continue;
    const profile=resolveMobileAccess({user});
    if(profile.sessionRole!=='super')continue;
    if(profile.permissions.adminLevel==='Admin')adminLogins.push(login);
    else if(profile.permissions.managerRoles.some((role)=>managerUserRole(role)===creatorRole)){
      if(userManagesSite(user,site))managerLogins.push(login);
    }
  }
  return {adminLogins,managerLogins};
}

function requestNotificationTime(value){
  return formatDisplayDateTime(value);
}

async function requestStakeholderLogins(client,{site,requesterLogin}){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const excluded=new Set(rows.map(({record_data})=>record_data||{}).filter(user=>isRequestAlertSuppressedUser(user)).map(user=>String(user.login||'').trim().toLowerCase()));
  const recipients=[String(requesterLogin||'').trim().toLowerCase()];
  const requestSite=canonicalSiteName(site);
  for(const row of rows){
    const user=row.record_data||{};
    const login=String(user.login||'').trim().toLowerCase();
    if(!login)continue;
    const profile=resolveMobileAccess({user});
    const siteMatches=reportScopeIncludesSite(userSiteScope(user),requestSite);
    if(profile.sessionRole==='super'&&profile.permissions.adminLevel==='Manager'&&userManagesSite(user,site))recipients.push(login);
    if(profile.sessionRole==='normal'&&siteMatches&&['Production User','Maintenance User','MIS User'].includes(profile.assignedRole))recipients.push(login);
  }
  return [...new Set(recipients.filter(login=>login&&!excluded.has(login)))];
}

async function productionFirstTripNotificationLogins(client,{site}){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const excluded=new Set(rows.map(({record_data})=>record_data||{}).filter(user=>isRequestAlertSuppressedUser(user)).map(user=>String(user.login||'').trim().toLowerCase()));
  const requestSite=canonicalSiteName(site);
  const recipients=[];
  for(const row of rows){
    const user=row.record_data||{};
    const login=String(user.login||'').trim().toLowerCase();
    if(!login)continue;
    const profile=resolveMobileAccess({user});
    const siteMatches=reportScopeIncludesSite(userSiteScope(user),requestSite);
    const managerRoles=managerRoleSelection(profile.permissions?.managerRoles?.length?profile.permissions.managerRoles:profile.permissions?.managerRole);
    if(profile.sessionRole==='normal'&&profile.assignedRole==='Production User'&&siteMatches)recipients.push(login);
    if(profile.sessionRole==='super'&&profile.permissions?.adminLevel==='Manager'&&managerRoles.includes('Production Manager')&&userManagesSite(user,site))recipients.push(login);
  }
  return [...new Set(recipients.filter(login=>!excluded.has(login)))];
}

async function notifyProductionFirstTripPending(request,closedAt,closedBy){
  try{
    const recipients=await productionFirstTripNotificationLogins(pool,{site:request.site});
    if(!recipients.length)return;
    const equipmentDetails=requestEquipmentNotificationDetails(request);
    const closedAtLabel=requestNotificationTime(closedAt);
    const message=`First trip entry pending for ${request.ref}. ${equipmentDetails} at ${request.site} was made On Road by ${closedBy} at ${closedAtLabel}. Production team must record the first trip/work start entry.`;
    await addTicketNotificationsBestEffort(pool,recipients,request.ref,message,null,{whatsapp:false,site:request.site});
    setImmediate(()=>{
      sendWhatsAppNotifications(pool,recipients,request.ref,message,null,{site:request.site,purpose:'requestClosed'})
        .catch((error)=>console.error(`First trip notification for ${request.ref} was saved, but its WhatsApp follow-up failed.`,error?.message||error));
    });
  }catch(error){
    console.error(`Request ${request?.ref||''} was made On Road, but production first-trip notification failed.`,error);
  }
}

app.get('/api/tickets',requireSession,async(req,res,next)=>{
  try{
    const category=TICKET_CATEGORIES.includes(String(req.query.category||''))?String(req.query.category):'';
    const values=[];
    const conditions=[];
    let managerScope=null,managerLogin='';
    if(req.session.role!=='super'||req.session.permissions?.separateMisCredentials&&!isMisAdministrator(req.session)){
      values.push(String(req.session.login||'').trim().toLowerCase());
      conditions.push(`lower(creator_login)=$${values.length}`);
      managerScope=req.session.permissions?.separateMisCredentials?null:userSiteScope(await currentUserRecord(req.session));
    }else if(req.session.permissions?.adminLevel==='Manager'){
      const user=await currentUserRecord(req.session);
      values.push(managerRoleSelection(req.session.permissions?.managerRoles?.length?req.session.permissions.managerRoles:req.session.permissions?.managerRole).map(managerUserRole));
      // A manager's own tickets always list, including ones filed under "Not assigned" because their record has no site of its own.
      managerLogin=String(req.session.login||'').trim().toLowerCase();
      values.push(managerLogin);
      conditions.push(`(creator_role=ANY($${values.length-1}::text[]) OR ($${values.length} <> '' AND lower(creator_login)=$${values.length}))`);
      managerScope=managerReportScope(user);
    }
    if(category){values.push(category);conditions.push(`category=$${values.length}`)}
    const where=conditions.length?`WHERE ${conditions.join(' AND ')}`:'';
    const {rows}=await pool.query(`SELECT ${ticketProjection()} FROM crm_tickets ${where} ORDER BY created_at DESC`,values);
    const ownTicket=(ticket)=>Boolean(managerLogin)&&String(ticket.creatorLogin||'').trim().toLowerCase()===managerLogin;
    const visibleRows=managerScope?rows.filter((ticket)=>ownTicket(ticket)||reportScopeIncludesSite(managerScope,ticket.site)):rows;
    const payload=visibleRows.map(normalizeOperationalSiteFields);
    if(typeof sendPrivateJson==='function')return sendPrivateJson(req,res,'tickets',payload);
    return res.json(payload);
  }catch(error){next(error)}
});

const ticketMediaFields={
  'message-audio':{column:'message_audio',nameColumn:null,fallbackName:'ticket-message.webm'},
  attachment:{column:'attachment_data',nameColumn:'attachment_name',fallbackName:'ticket-attachment'},
  'resolution-audio':{column:'resolution_audio',nameColumn:null,fallbackName:'ticket-resolution.webm'},
  'resolution-attachment':{column:'resolution_attachment_data',nameColumn:'resolution_attachment_name',fallbackName:'resolution-attachment'},
};

// Ticket references contain "/" (TIC/SITE/DDMMYY/NNNNNN). Azure's front end decodes the %2F the browser sends,
// so the reference can arrive as several path segments; the wildcard accepts it in either form.
app.get('/api/tickets/*reference/media/:kind',requireSession,async(req,res,next)=>{
  try{
    const media=ticketMediaFields[String(req.params.kind||'')];
    if(!media)return res.status(404).json({error:'Ticket media is not available.'});
    const nameSelection=media.nameColumn?`,${media.nameColumn} AS name`:`,'' AS name`;
    const {rows}=await pool.query(`SELECT creator_login AS "creatorLogin",creator_role AS "creatorRole",site,
      ${media.column} AS data${nameSelection} FROM crm_tickets WHERE reference=$1`,[[].concat(req.params.reference??[]).join('/').trim()]);
    const ticket=rows[0];
    if(!ticket||!await ticketVisibleToSession(ticket,req.session))return res.status(404).json({error:'Ticket media is not available.'});
    return sendDataUrlMedia(res,ticket.data,{name:ticket.name||media.fallbackName});
  }catch(error){next(error)}
});

app.post('/api/tickets',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const managerRoles=managerRoleSelection(req.session.permissions?.managerRoles?.length?req.session.permissions.managerRoles:req.session.permissions?.managerRole);
    const creatorRole=req.session.permissions?.separateMisCredentials?'MIS User':req.session.role==='super'
      ? req.session.permissions?.adminLevel==='Manager'&&managerRoles.length
        ? managerUserRole(managerRoles[0])
        : 'Admin'
      : String(req.session.assignedRole||'User');
    const roleCategory=String(creatorRole).replace(/ User$/,'');
    const category=TICKET_CATEGORIES.includes(roleCategory)?roleCategory:'General';
    const priority=['Low','Medium','High'].includes(String(req.body?.priority||''))?String(req.body.priority):'';
    const message=String(req.body?.message||'').trim();
    const messageAudio=String(req.body?.messageAudio||'');
    const attachmentData=String(req.body?.attachmentData||'');
    const attachmentName=String(req.body?.attachmentName||'').slice(0,255);
    const attachmentType=String(req.body?.attachmentType||'').slice(0,100);
    if(!priority)return res.status(400).json({error:'Select a ticket priority.'});
    if(!message&&!messageAudio)return res.status(400).json({error:'Write a message or record an audio message.'});
    if(!validTicketMediaDataUrl(messageAudio,{kind:'audio'}))return res.status(400).json({error:'Ticket audio must be a supported recording up to 3 MB.'});
    if(!validTicketMediaDataUrl(attachmentData))return res.status(400).json({error:'Upload a supported image or video up to 10 MB.'});
    const user=await currentUserRecord(req.session,client);
    const assignedSites=userSiteSelection(user);
    const site=req.session.role==='super'&&!req.session.permissions?.separateMisCredentials
      ? displaySiteName(user.site||user.location||user.currentLocation)||'Not assigned'
      : displaySiteName(req.body?.site||(assignedSites.length===1?assignedSites[0]:''));
    const ticketScope=req.session.permissions?.separateMisCredentials?logBookSiteScope(req.session,user):null;
    if(ticketScope?!site||!(siteAllowed(ticketScope,site)||ticketScope.sites?.length===0&&site==='Not assigned'):req.session.role!=='super'&&!reportScopeIncludesSite(userSiteScope(user),site))
      return res.status(403).json({error:'Select one of your assigned sites for this ticket.'});

    await client.query('BEGIN');
    const inserted=await client.query(`INSERT INTO crm_tickets
      (creator_login,creator_name,creator_role,site,category,priority,message,message_audio,attachment_data,attachment_name,attachment_type)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,created_at`,[
      String(req.session.login||'').trim().toLowerCase(),String(req.session.name||'User'),creatorRole,site,category,priority,message,messageAudio,attachmentData,attachmentName,attachmentType
    ]);
    const reference=ticketReference({site,date:new Date(inserted.rows[0].created_at),number:inserted.rows[0].id});
    const {rows}=await client.query(`UPDATE crm_tickets SET reference=$1 WHERE id=$2 RETURNING ${ticketProjection()}`,[reference,inserted.rows[0].id]);
    const recipients=req.session.permissions?.separateMisCredentials?await misTicketRecipients(client):await ticketSuperRecipients(client,{creatorRole,site});
    const creatorLogin=String(req.session.login||'').trim().toLowerCase();
    await addTicketNotifications(client,[...recipients.adminLogins,...recipients.managerLogins],reference,`${req.session.name||'A user'} (@${creatorLogin}) created ticket ${reference}.`,
      {templateKey:'ticketCreated',parameters:[reference,req.session.name||creatorLogin,site],context:{ticket:rows[0],url:publicBaseUrl()}},{whatsapp:false});
    await client.query('COMMIT');
    res.status(201).json(normalizeOperationalSiteFields(rows[0]));
    if(req.session.permissions?.separateMisCredentials)void misTelegram.notify('created',rows[0]).catch(()=>{});
    else void sendGenericWhatsAppAlertBestEffort([creatorLogin,...recipients.adminLogins],reference,`Ticket ${reference} was created.`,
      {templateKey:'ticketCreated',parameters:[reference,req.session.name||creatorLogin,site],context:{ticket:rows[0],url:publicBaseUrl()}},site);
    if(!req.session.permissions?.separateMisCredentials)sendTicketRaisedEmail(rows[0]).catch((error)=>console.error(`Ticket email failed for ${reference}:`,error.message));
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

app.get('/api/tickets/resolution-notices',requireSession,async(req,res,next)=>{
  try{
    const login=String(req.session.login||'').trim().toLowerCase();
    const {rows}=await pool.query(`SELECT ${ticketProjection()} FROM crm_tickets
      WHERE lower(trim(creator_login))=$1 AND status='Resolved' AND resolution_acknowledged_at IS NULL
      ORDER BY resolved_at DESC,id DESC`,[login]);
    res.set('Cache-Control','private, no-store');
    res.json(rows);
  }catch(error){next(error)}
});

app.patch('/api/tickets/acknowledge-resolution',requireSession,async(req,res,next)=>{
  try{
    const reference=String(req.body?.reference||'').trim();
    const login=String(req.session.login||'').trim().toLowerCase();
    if(!reference)return res.status(400).json({error:'Ticket reference is required.'});
    const {rows}=await pool.query(`UPDATE crm_tickets SET resolution_acknowledged_at=COALESCE(resolution_acknowledged_at,NOW())
      WHERE reference=$1 AND lower(trim(creator_login))=$2 AND status='Resolved' RETURNING reference`,[reference,login]);
    if(!rows.length)return res.status(404).json({error:'Your resolved ticket was not found.'});
    req.audit={eventType:'Update',module:'Tickets',action:'Acknowledge ticket resolution',targetType:'CRM ticket',targetReference:reference};
    res.json({reference,acknowledged:true});
  }catch(error){next(error)}
});

app.patch('/api/tickets/resolve',requireSession,async(req,res,next)=>{
  if(!isTicketAdmin(req.session))return res.status(403).json({error:'Only an Admin can resolve tickets.'});
  const client=await pool.connect();
  try{
    const resolution=String(req.body?.resolutionMessage||'').trim();
    const resolutionAudio=String(req.body?.resolutionAudio||'');
    const resolutionAttachmentData=String(req.body?.resolutionAttachmentData||'');
    const resolutionAttachmentName=String(req.body?.resolutionAttachmentName||'').slice(0,255);
    const resolutionAttachmentType=String(req.body?.resolutionAttachmentType||'').slice(0,100);
    const reference=String(req.body?.reference||'').trim();
    if(!reference)return res.status(400).json({error:'Ticket reference is required.'});
    if(!resolution&&!resolutionAudio)return res.status(400).json({error:'Write a resolution message or record resolution audio.'});
    if(!validTicketMediaDataUrl(resolutionAudio,{kind:'audio'}))return res.status(400).json({error:'Resolution audio must be a supported recording up to 3 MB.'});
    if(!validTicketMediaDataUrl(resolutionAttachmentData))return res.status(400).json({error:'Upload a supported resolution image or video up to 10 MB.'});
    await client.query('BEGIN');
    const result=await client.query(`UPDATE crm_tickets SET status='Resolved',resolution_message=$1,resolution_audio=$2,
      resolution_attachment_data=$3,resolution_attachment_name=$4,resolution_attachment_type=$5,resolved_by=$6,resolved_at=NOW(),resolution_acknowledged_at=NULL
      WHERE reference=$7 AND status<>'Resolved' RETURNING ${ticketProjection()}`,[resolution,resolutionAudio,resolutionAttachmentData,
      resolutionAttachmentName,resolutionAttachmentType,String(req.session.name||'Admin'),reference]);
    if(!result.rows.length){await client.query('ROLLBACK');return res.status(404).json({error:'Open ticket not found.'})}
    const ticket=result.rows[0];
    const recipients=req.session.permissions?.separateMisCredentials?await misTicketRecipients(client):await ticketSuperRecipients(client,{creatorRole:ticket.creatorRole,site:ticket.site});
    await addTicketNotifications(client,[ticket.creatorLogin,...recipients.managerLogins],ticket.reference,`Ticket ${ticket.reference} was resolved by ${req.session.name||'Admin'}.`,
      {templateKey:'ticketResolved',parameters:[ticket.reference,req.session.name||'Admin'],context:{ticket,url:publicBaseUrl()}},{whatsapp:false});
    await client.query('COMMIT');
    res.json(ticket);
    if(req.session.permissions?.separateMisCredentials)void misTelegram.notify('resolved',ticket).catch(()=>{});
    else void sendGenericWhatsAppAlertBestEffort([ticket.creatorLogin,...recipients.adminLogins],ticket.reference,`Ticket ${ticket.reference} was resolved.`,
      {templateKey:'ticketResolved',parameters:[ticket.reference,req.session.name||'Admin'],context:{ticket,url:publicBaseUrl()}},ticket.site);
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

async function createMaintenanceReminderNotifications(){
  const clock=await pool.query(`SELECT to_char(NOW() AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day,
    EXTRACT(HOUR FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int AS hour`);
  const {day,hour}=clock.rows[0];
  const slot=hour>=18?'18':hour>=9?'09':'';
  if(!slot)return;
  const {rows:requests}=await pool.query(`SELECT reference,site FROM maintenance_requests WHERE archived_at IS NULL AND status<>'Closed' AND started_at<=NOW()-INTERVAL '1 day'`);
  if(!requests.length)return;
  const {rows:users}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const people=users.map((row)=>row.record_data||{}).map((user)=>({user,login:String(user.login||'').trim().toLowerCase()}))
    .filter(({login})=>login).map((person)=>({...person,profile:resolveMobileAccess({user:person.user}),scope:userSiteScope(person.user)}));
  const logins=[],references=[],messages=[],keys=[];
  for(const request of requests){
    const recipients=new Set();
    for(const {user,login,profile,scope} of people){
      if(isRequestAlertSuppressedUser(user,profile))continue;
      if(profile.assignedRole==='Maintenance User'&&reportScopeIncludesSite(scope,request.site))recipients.add(login);
      if(profile.sessionRole==='super'&&profile.permissions.adminLevel==='Manager'&&profile.permissions.managerRoles.includes('Maintenance Manager')&&userManagesSite(user,request.site))recipients.add(login);
    }
    const message=`${slot}:00 reminder: add today’s maintenance update and delay reason for ${request.reference}.`;
    for(const login of recipients){
      logins.push(login);references.push(request.reference);messages.push(message);
      keys.push(`maintenance-reminder:${day}:${slot}:${request.reference}:${login}`);
    }
  }
  if(!keys.length)return;
  // One statement instead of one round trip per reminder. Maintenance reminders
  // remain in-app; WhatsApp request traffic goes only through the scheduled report.
  await pool.query(`INSERT INTO crm_notifications (recipient_login,ticket_reference,message,notification_key)
    SELECT * FROM unnest($1::text[],$2::text[],$3::text[],$4::text[])
    ON CONFLICT (notification_key) WHERE notification_key IS NOT NULL DO NOTHING`,[logins,references,messages,keys]);
}

// Reminder keys are per day and slot, and every insert wakes waiting clients
// through pg_notify, so notification polls need not rebuild them each time.
const MAINTENANCE_REMINDER_INTERVAL_MS=60_000;
let maintenanceReminderRun=null,maintenanceReminderStartedAt=0;
function scheduleMaintenanceReminderNotifications(now=Date.now()){
  if(maintenanceReminderRun||now-maintenanceReminderStartedAt<MAINTENANCE_REMINDER_INTERVAL_MS)return;
  maintenanceReminderStartedAt=now;
  maintenanceReminderRun=createMaintenanceReminderNotifications().catch((error)=>{
    console.error('Maintenance reminder notification generation failed.',error);
  }).finally(()=>{maintenanceReminderRun=null});
}

// The notification listener keeps one connection for as long as the server runs,
// so it opens its own instead of holding one of the request pool's connections.
const listenerConnect=async()=>{const client=new pg.Client({connectionString:connectionString||undefined,ssl:databaseSsl});await client.connect();client.release=()=>{client.end().catch(()=>{});};return client;};
const waitForNotification=createNotificationFeed(pool,{connect:listenerConnect});
app.get('/api/notifications',requireSession,async(req,res,next)=>{
  let subscription;
  res.set('Cache-Control','private, no-store');
  res.vary('Authorization');
  try{
    scheduleMaintenanceReminderNotifications();
    const login=String(req.session.login||'').trim().toLowerCase();
    // Subscribe before reading: an insert between the read and wait cannot be lost.
    if(req.query.wait==='1')subscription=await waitForNotification(login,res);
    const read=async()=>{
      const {rows}=await retryDatabaseRead(()=>pool.query(`SELECT n.id,n.ticket_reference AS "ticketReference",n.message,n.is_read AS "isRead",
        COALESCE(NULLIF(r.site,''),t.site,transfer.record_data->>'destination',employee_transfer.record_data->>'destination',deletion_request.record_data->>'site','') AS site,
        COALESCE(r.door_number,transfer.record_data->>'door',transfer.record_data->>'equipment','') AS door,
        COALESCE(r.requester_role,'') AS "requesterRole",
        COALESCE(t.category,CASE WHEN transfer.id IS NOT NULL THEN 'Vehicle transfer' WHEN employee_transfer.id IS NOT NULL THEN 'Employee transfer' WHEN deletion_request.id IS NOT NULL THEN 'C-Directory deletion' END,'') AS "ticketCategory",
        to_char(n.created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "createdAt"
        FROM (SELECT * FROM crm_notifications WHERE recipient_login=$1 ORDER BY created_at DESC,id DESC LIMIT 50) n
        LEFT JOIN maintenance_requests r ON r.reference=n.ticket_reference
        LEFT JOIN crm_tickets t ON t.reference=n.ticket_reference
        LEFT JOIN master_records transfer ON transfer.master_name='Vehicle transfers'
          AND transfer.record_data->>'transferNo'=n.ticket_reference
        LEFT JOIN employee_transfers employee_transfer ON employee_transfer.record_data->>'transferNo'=n.ticket_reference
        LEFT JOIN cdir_deletion_requests deletion_request ON deletion_request.record_data->>'requestNo'=n.ticket_reference
        WHERE n.recipient_login=$1 ORDER BY n.created_at DESC,n.id DESC LIMIT 50`,[login]));
      return rows;
    };
    let rows=await read();
    if(subscription&&rows.map((row)=>String(row.id)).join(',')===String(req.query.known||'')){
      await subscription.promise;
      if(res.destroyed)return;
      rows=await read();
    }
    if(!res.destroyed)res.json(rows);
  }catch(error){if(!res.destroyed)next(error)}
  finally{subscription?.close()}
});

app.get('/api/notifications/:id/target',requireSession,async(req,res,next)=>{
  res.set('Cache-Control','private, no-store, no-cache, must-revalidate');
  res.vary('Authorization');
  const unavailable=()=>res.status(404).json({error:'Notification target is not available.'});
  try{
    const rawId=String(req.params.id||'').trim();
    if(!/^[1-9]\d*$/.test(rawId))return unavailable();
    let notificationId;
    try{notificationId=BigInt(rawId)}catch{return unavailable()}
    if(notificationId>9223372036854775807n)return unavailable();

    const login=String(req.session.login||'').trim().toLowerCase();
    const {rows:notifications}=await pool.query(`SELECT ticket_reference AS reference
      FROM crm_notifications WHERE id=$1 AND recipient_login=$2 LIMIT 1`,[notificationId.toString(),login]);
    const reference=String(notifications[0]?.reference||'').trim();
    if(!reference)return unavailable();

    if(reference.startsWith('CD-DEL-')){
      const {rows}=await pool.query("SELECT id,record_data FROM cdir_deletion_requests WHERE record_data->>'requestNo'=$1",[reference]);if(rows.length!==1)return unavailable();
      const record={id:rows[0].id,...rows[0].record_data},context=employeeTransferAccess(req.session,await currentUserRecord(req.session));
      if(!context.canSubmit||!(context.privileged||employeeTransferSiteAllowed(context,record.site)))return unavailable();
      return res.json({kind:'cdir-deletion',reference,record});
    }
    if(reference.startsWith('ET-')){
      const {rows}=await pool.query("SELECT id,record_data FROM employee_transfers WHERE record_data->>'transferNo'=$1",[reference]);
      if(rows.length!==1)return unavailable();
      const record={id:rows[0].id,...rows[0].record_data};
      const context=employeeTransferAccess(req.session,await currentUserRecord(req.session));
      if(!context.canSubmit||!employeeTransferVisible(record,context))return unavailable();
      return res.json({kind:'employee-transfer',reference,record});
    }

    const [ticketResult,requestResult,transferResult]=await Promise.all([
      pool.query(`SELECT ${ticketProjection()} FROM crm_tickets WHERE reference=$1`,[reference]),
      pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]),
      pool.query(`SELECT id,record_data FROM master_records WHERE master_name='Vehicle transfers' AND record_data->>'transferNo'=$1 ORDER BY created_at DESC LIMIT 1`,[reference]),
    ]);
    if([ticketResult,requestResult,transferResult].filter((result)=>result.rows.length).length>1)return unavailable();

    if(ticketResult.rows.length){
      const ticket=ticketResult.rows[0];
      if(!await ticketVisibleToSession(ticket,req.session))return unavailable();
      return res.json({kind:'ticket',reference,record:ticket});
    }

    if(requestResult.rows.length){
      const authorization=await currentDashboardAuthorization(req.session);
      if(!authorization)return unavailable();
      const operationalRole=authorization.session.role==='normal'
        &&['Production User','Maintenance User','MIS User'].includes(authorization.session.assignedRole);
      if(authorization.session.role!=='super'&&!operationalRole&&authorization.session.permissions?.readRequests!==true)
        return unavailable();
      const scope=infoPulseRequestScope(authorization.session,authorization.user);
      const ownsProductionRequest=authorization.session.role==='normal'
        &&authorization.session.assignedRole==='Production User'
        &&String(requestResult.rows[0]?.requesterLogin||'').trim().toLowerCase()===login;
      const visibleRows=ownsProductionRequest?requestResult.rows:scopeInfoPulseRequests(requestResult.rows,scope);
      if(visibleRows.length!==1)return unavailable();
      const [record]=await attachDailyRemarks(visibleRows);
      if(!record)return unavailable();
      return res.json({kind:'request',reference,record});
    }

    if(transferResult.rows.length){
      const transfer={id:transferResult.rows[0].id,...transferResult.rows[0].record_data};
      const context=await vehicleTransferAccessContext(req.session);
      if(!context.canView||!transferVisibleToContext(transfer,context))return unavailable();
      return res.json({kind:'transfer',reference,record:{...transfer,status:vehicleTransferStatus(transfer)}});
    }

    return unavailable();
  }catch(error){next(error)}
});

app.patch('/api/notifications/read',requireSession,async(req,res,next)=>{
  try{
    const login=String(req.session.login||'').trim().toLowerCase();
    await pool.query('UPDATE crm_notifications SET is_read=TRUE WHERE recipient_login=$1',[login]);
    res.json({ok:true});
  }catch(error){next(error)}
});

const requestProjection=`archived_at AS "archivedAt", linked_request_references AS "linkedRequestReferences", issues, to_char(running_bd_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "runningBdAt", reference AS ref, request_shift AS "requestShift", equipment_name AS equipment, equipment_group AS "equipmentGroup", door_number AS door,
  to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "createdAt",
  to_char(in_progress_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "inProgressAt", in_progress_by AS "inProgressBy",
  registration_number AS reg, chassis_number AS chassis, driver_name AS "driverName", driver_name_source AS "driverNameSource", superior_name AS superior, site, category, sub_category AS "subCategory", complaint, (complaint_audio <> '') AS "complaintAudioAvailable", complaint_language AS "complaintLanguage", maintenance_work_language AS "maintenanceWorkLanguage",
  (complaint_media <> '[]'::jsonb) AS "complaintMediaAvailable",
  vehicle_idle AS "vehicleIdle",to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS start,
  to_char(accepted_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "acceptedAt", accepted_by AS "acceptedBy", acceptance_required AS "acceptanceRequired",
  to_char(arrival_flagged_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "arrivalFlaggedAt", arrival_flagged_by AS "arrivalFlaggedBy", arrival_flag_remark AS "arrivalFlagRemark",
  to_char(mis_flagged_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "misFlaggedAt", mis_flagged_by AS "misFlaggedBy", mis_flag_remark AS "misFlagRemark",
  CASE WHEN closed_at IS NULL THEN '—' ELSE CONCAT(FLOOR(EXTRACT(EPOCH FROM (closed_at-started_at))/86400)::int,'d ',FLOOR(MOD(EXTRACT(EPOCH FROM (closed_at-started_at)),86400)/3600)::int,'h ',FLOOR(MOD(EXTRACT(EPOCH FROM (closed_at-started_at)),3600)/60)::int,'m') END AS hours,
  status, idle_reason AS "idleReason", owner_name AS owner, requester_login AS "requesterLogin", requester_role AS "requesterRole",
  to_char(ideal_requested_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "idealRequestedAt",
  ideal_requested_by AS "idealRequestedBy",to_char(ideal_approved_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "idealApprovedAt",ideal_approved_by AS "idealApprovedBy",
  to_char(closed_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "closedAt",
  oem_responsibility_history AS "oemResponsibilityHistory", oem_responsibility AS "oemResponsibility", closed_by AS "closedBy", maintenance_work AS "maintenanceWork", (maintenance_audio <> '') AS "maintenanceAudioAvailable", delayed_reason AS "delayedReason", to_char(expected_completion_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS "expectedCompletionAt", (expected_completion_changed_at IS NOT NULL) AS "expectedCompletionChangeUsed", verification_status AS "verificationStatus",
  to_char(verified_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "verifiedAt",
  verified_by AS "verifiedBy", first_trip_done AS "firstTripDone",
  to_char(first_trip_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "firstTripAt",
  first_trip_by AS "firstTripBy", (first_trip_card_image <> '') AS "firstTripCardUploaded",
  first_trip_remark AS "firstTripRemark",
  (SELECT to_char(pfta.production_first_trip_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') FROM production_first_trip_acceptances pfta WHERE pfta.request_reference=maintenance_requests.reference) AS "productionFirstTripAt",
  COALESCE((SELECT pfta.production_first_trip_by FROM production_first_trip_acceptances pfta WHERE pfta.request_reference=maintenance_requests.reference),'') AS "productionFirstTripBy",
  COALESCE((SELECT pfta.production_first_trip_login FROM production_first_trip_acceptances pfta WHERE pfta.request_reference=maintenance_requests.reference),'') AS "productionFirstTripLogin",
  COALESCE((SELECT pfta.production_first_trip_remark FROM production_first_trip_acceptances pfta WHERE pfta.request_reference=maintenance_requests.reference),'') AS "productionFirstTripRemark",
  meter_type AS "meterType", opening_meter_reading AS "openingMeterReading",
  opening_meter_readings AS "openingMeterReadings", closing_meter_readings AS "closingMeterReadings",
  (opening_meter_file <> '') AS "openingMeterFileUploaded", opening_meter_file_name AS "openingMeterFileName",
  closing_meter_reading AS "closingMeterReading", (closing_meter_file <> '') AS "closingMeterFileUploaded",
  closing_meter_file_name AS "closingMeterFileName"`;

const infoPulseProjection=`archived_at AS "archivedAt",reference AS ref,equipment_name AS equipment,equipment_group AS "equipmentGroup",door_number AS door,
  (SELECT to_char(pfta.production_first_trip_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') FROM production_first_trip_acceptances pfta WHERE pfta.request_reference=maintenance_requests.reference) AS "productionFirstTripAt",
  registration_number AS reg,site,category,complaint,owner_name AS owner,requester_login AS "requesterLogin",
  to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "createdAt",
  to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS start,status,idle_reason AS "idleReason",
  to_char(closed_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "closedAt",
  to_char(expected_completion_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS "expectedCompletionAt",
  verification_status AS "verificationStatus",to_char(verified_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "verifiedAt",
  meter_type AS "meterType",EXISTS(SELECT 1 FROM maintenance_daily_remarks remark WHERE remark.request_reference=maintenance_requests.reference) AS "hasDailyRemarks"`;

function requestEquipmentNotificationDetails(request={}){
  return [
    String(request.equipment||'').trim(),
    String(request.door||'').trim()?`Door: ${String(request.door).trim()}`:'',
    String(request.chassis||'').trim()?`Chassis: ${String(request.chassis).trim()}`:'',
  ].filter(Boolean).join(' | ')||'Not available';
}

let requestDriverSyncRunning=false;
async function syncTemporaryRequestDrivers(){
  if(!oracleConfigured||!databaseReady||requestDriverSyncRunning)return {skipped:true};
  requestDriverSyncRunning=true;
  let updated=0;
  try{
    const {rows}=await pool.query(`SELECT reference,door_number,equipment_name,site,
      to_char(started_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS lookup_date,
      to_char(started_at AT TIME ZONE 'Asia/Kolkata','HH24:MI:SS') AS lookup_time
      FROM maintenance_requests
      WHERE archived_at IS NULL AND lower(driver_name_source) IN ('demo','manual')
      ORDER BY created_at ASC LIMIT 500`);
    for(const row of rows){
      try{
        const result=await oracleDriverLookup({
          date:row.lookup_date,
          time:row.lookup_time,
          location:row.site,
          equipmentNo:row.door_number||row.equipment_name
        });
        const actualName=String(result?.driverName||'').trim();
        if(!result?.found||!actualName)continue;
        const source=`Oracle${result.source?` - ${result.source}`:''}`.slice(0,200);
        const response=await pool.query(`UPDATE maintenance_requests SET driver_name=$1,driver_name_source=$2,driver_synced_at=NOW()
          WHERE reference=$3 AND lower(driver_name_source) IN ('demo','manual')`,[actualName,source,row.reference]);
        updated+=response.rowCount;
      }catch(error){console.error(`Oracle driver sync failed for ${row.reference}.`,error)}
    }
    return {checked:rows.length,updated};
  }finally{requestDriverSyncRunning=false}
}

async function attachDailyRemarks(rows,client=pool){
  if(!rows.length)return rows;
  const {rows:equipmentRows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Equipment master'`);
  rows=requestsWithDoorNumbers(rows,equipmentRows.map(row=>row.record_data));
  const refs=rows.map((row)=>row.ref);
  const {rows:remarks}=await client.query(`SELECT request_reference AS "requestReference",remark,delay_reason AS "delayReason",delayed_reason AS "delayedReason",
    author_login AS "authorLogin",author_name AS "authorName",to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS "createdAt"
    FROM maintenance_daily_remarks WHERE request_reference=ANY($1::text[]) ORDER BY created_at DESC`,[refs]);
  const grouped=new Map();
  for(const remark of remarks){const list=grouped.get(remark.requestReference)||[];list.push(remark);grouped.set(remark.requestReference,list)}
  // Tables show only approved delayed reasons; legacy free-text values are not displayed.
  return rows.map((row)=>({...row,delayedReason:approvedDelayedReason(row.delayedReason),dailyRemarks:grouped.get(row.ref)||[]}));
}

// Site and role routing with the WhatsApp on/off switches ignored, for Telegram.
function routingReportSettings(settings){
  return {...settings,enabled:true,events:Object.fromEntries(Object.entries(settings.events||{}).map(([key,event])=>[key,{...event,enabled:true}]))};
}

async function requestWorkflowWhatsAppLogins(client,{eventType,site,ignoreSwitches=false}){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  const settings=await storedWhatsAppReportSettings();
  return workflowWhatsAppRecipientLogins(rows,{eventType,site,settings:ignoreSwitches?routingReportSettings(settings):settings});
}

let workflowReminderRunning=false;
async function sendScheduledWorkflowWhatsAppReminders(now=new Date()){
  if(!databaseReady||workflowReminderRunning)return {skipped:true};
  // Switched off on the Automation Centre: no reminder slots are used up, so reminders resume when it is ON again.
  if(!await automationOn('request-reminders'))return {skipped:true,reason:'switched off in the Automation Centre'};
  const reportSettings=await storedWhatsAppReportSettings();
  const telegramReminders=Boolean(telegramConfiguration().botToken);
  if(!telegramReminders&&!whatsappPurposeEnabled(reportSettings,'offRoadEscalation',now)&&!whatsappPurposeEnabled(reportSettings,'idleReminder',now))return {skipped:true};
  workflowReminderRunning=true;
  let sent=0,failed=0,skipped=0;
  try{
    const {rows}=await pool.query(`SELECT reference AS ref,equipment_name AS equipment,equipment_group AS "equipmentGroup",door_number AS door,
      site,category,complaint,complaint_audio AS "complaintAudio",maintenance_work AS "maintenanceWork",maintenance_audio AS "maintenanceAudio",ideal_requested_by AS "idealRequestedBy",chassis_number AS chassis,registration_number AS reg,owner_name AS owner,idle_reason AS "idleReason",status,started_at AS "startedAtRaw",
      expected_completion_at AS "expectedCompletionAtRaw",ideal_requested_at AS "idleAtRaw"
      FROM maintenance_requests WHERE archived_at IS NULL AND verified_at IS NULL AND (
        (status NOT IN ('Closed','Idle','Ideal') AND started_at<=$1::timestamptz-($2::int*INTERVAL '1 hour')) OR
        ((status IN ('Idle','Ideal') OR vehicle_idle=TRUE) AND ideal_requested_at IS NOT NULL AND ideal_requested_at<=$1::timestamptz-($3::int*INTERVAL '1 hour'))
      )`,[now,reportSettings.reminders.offRoad.hours,reportSettings.reminders.idle.hours]);
    for(const request of rows){
      const idle=['Idle','Ideal','Closed'].includes(request.status);
      const eventType=idle?'idle':'opened';
      const eventTime=new Date(idle?request.idleAtRaw:request.startedAtRaw);
      const purpose=idle?'idleReminder':'offRoadEscalation';
      const whatsappReminder=whatsappPurposeEnabled(reportSettings,purpose,now);
      if(!whatsappReminder&&!telegramReminders)continue;
      // A reminder switched off for WhatsApp still repeats on Telegram at the saved interval.
      const slotSettings=whatsappReminder?reportSettings:{...reportSettings,reminders:{
        offRoad:{...reportSettings.reminders.offRoad,enabled:true},idle:{...reportSettings.reminders.idle,enabled:true}}};
      const slotKey=workflowReminderSlot(eventType,eventTime,now,slotSettings);
      if(!slotKey)continue;
      const recipients=await requestWorkflowWhatsAppLogins(pool,{eventType,site:request.site,ignoreSwitches:!whatsappReminder});
      const equipmentDetails=requestEquipmentNotificationDetails(request);
      const reminderText=`SITE: ${request.site||'Not recorded'}\n${idle?'Idle reminder':'Off Road escalation'} for ${request.ref}\n${equipmentDetails}\n${idle?`Idle since ${requestNotificationTime(eventTime)}. Reason: ${request.idleReason||'Not recorded'}`:`Off Road since ${requestNotificationTime(eventTime)}`}\n${workflowRequestLink(request.ref,publicBaseUrl())}`;
      // Personal reminders are deduplicated per eligible operational user, even when WhatsApp is paused.
      const workflowTemplate=idle
        ? {templateKey:'requestIdle',parameters:[equipmentDetails,request.site,requestNotificationTime(eventTime),request.idleReason||'Not recorded',request.ref,'Project Manager or Production Manager must approve Make On Road',workflowRequestLink(request.ref,publicBaseUrl())],context:{request}}
        : {templateKey:'requestOpened',parameters:[request.ref,request.site,request.equipmentGroup||request.equipment||'Not available',request.door||'Not available',request.category||'Breakdown',request.owner||'Production User',requestNotificationTime(eventTime),request.expectedCompletionAtRaw?requestNotificationTime(request.expectedCompletionAtRaw):'Not set',workflowRequestLink(request.ref,publicBaseUrl())],context:{request}};
      for(const login of recipients){
        const claim=await pool.query(`INSERT INTO whatsapp_workflow_dispatches (event_type,request_reference,recipient_login,slot_key)
          VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`,[idle?'idle_repeat':'offroad_escalation',request.ref,login,slotKey]);
        if(!claim.rows.length){skipped+=1;continue}
        const results=await sendWhatsAppNotifications(pool,[login],request.ref,`${idle?'Idle reminder':'Off Road escalation'} for ${request.ref}.`,workflowTemplate,{workflowType:eventType,site:request.site,purpose,telegramGroup:false,telegramMessage:reminderText});
        const status=results[0]?.status||'Skipped';
        if(status==='Sent')sent+=1;else failed+=1;
        await pool.query(`UPDATE whatsapp_workflow_dispatches SET status=$1,updated_at=NOW() WHERE id=$2`,[status,claim.rows[0].id]);
      }
    }
    return {sent,failed,skipped};
  }finally{workflowReminderRunning=false}
}

app.get('/api/info-pulse/birthdays',requireSession,async(req,res,next)=>{
  try{
    res.set('Cache-Control','private, no-store');
    res.json({names:await currentBirthdayNames(new Date(),{loadRoster:cdirDirectory})});
  }catch(error){next(error)}
});

app.get('/api/info-pulse',requireSession,async(req,res,next)=>{
  try{
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization)
      return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
    const operationalRole=authorization.session.role==='normal'&&['Production User','Maintenance User','MIS User'].includes(authorization.session.assignedRole);
    if(authorization.session.role!=='super'&&!operationalRole&&authorization.session.permissions?.readRequests!==true)
      return res.status(403).json({error:'Your assigned role is not authorized to view Info Pulse.'});
    const scope=infoPulseRequestScope(authorization.session,authorization.user);
    const revisions=typeof currentDataRevisions==='function'?await currentDataRevisions(['request-feed','master-data']):{};
    const etag=typeof privateVersionEtag==='function'?privateVersionEtag('info-pulse',revisions,{scope,login:authorization.session.login,role:authorization.session.role,assignedRole:authorization.session.assignedRole}):'';
    if(etag&&typeof sendPrivateNotModified==='function'&&sendPrivateNotModified(req,res,etag))return;
    const {rows}=await pool.query(`SELECT ${infoPulseProjection} FROM maintenance_requests WHERE archived_at IS NULL ORDER BY created_at DESC`);
    const visibleRows=requestsVisibleToSession(scopeInfoPulseRequests(rows,scope),authorization.session);
    const payload={requests:await attachDailyRemarks(visibleRows),scope};
    if(typeof sendPrivateJson==='function')return sendPrivateJson(req,res,'info-pulse',payload,{etag});
    return res.json(payload);
  }catch(error){next(error)}
});

// Records when a user last saw the login Info Pulse so it opens once per
// four hours across every sign-in and device, not on every login.
app.post('/api/info-pulse/prompt',requireSession,async(req,res,next)=>{
  try{
    res.set('Cache-Control','no-store');
    const authorization=await currentDashboardAuthorization(req.session);
    const operationalRole=authorization?.session.role==='normal'&&['Production User','Maintenance User','MIS User'].includes(authorization.session.assignedRole);
    if(!authorization||(authorization.session.role!=='super'&&!operationalRole&&authorization.session.permissions?.readRequests!==true))
      return res.json({show:false,closeAfterMs:0,nextAvailableAt:0});
    res.json(await claimInfoPulsePrompt((text,values)=>pool.query(text,values),infoPulsePromptKey(req.session)));
  }catch(error){next(error)}
});

registerRequestCorrectionRoutes();

// Archiving never runs on startup: it requires an explicit admin preview token.
app.get('/api/request-archives/preview',requireSession,requireAdministrator,async(req,res,next)=>{
  try{res.set('Cache-Control','no-store');res.json(await previewRequestArchive(pool));}catch(error){next(error);}
});
app.get('/api/request-archives',requireSession,requireAdministrator,async(req,res,next)=>{
  try{res.set('Cache-Control','no-store');res.json((await pool.query('SELECT * FROM request_archive_batches ORDER BY created_at DESC')).rows);}catch(error){next(error);}
});
app.post('/api/request-archives',requireSession,requireAdministrator,async(req,res,next)=>{
  try{
    const result=await archiveRequests(pool,{token:req.body?.token,reason:req.body?.reason,actor:req.session.login});
    req.audit={eventType:'Archive',module:'Maintenance Requests',action:'Archive unverified requests',targetType:'Archive batch',targetReference:result.batchId,reason:req.body.reason,changedFields:[{field:'Archived requests',before:0,after:result.count}]};
    res.json(result);
  }catch(error){maintenanceWriteFailure(error,res,next);}
});
app.post('/api/request-archives/:batchId/restore',requireSession,requireAdministrator,async(req,res,next)=>{
  try{
    const result=await restoreRequestArchive(pool,{batchId:req.params.batchId,actor:req.session.login});
    req.audit={eventType:'Archive',module:'Maintenance Requests',action:'Restore request archive',targetType:'Archive batch',targetReference:result.batchId,changedFields:[{field:'Restored requests',before:0,after:result.count}]};
    res.json(result);
  }catch(error){maintenanceWriteFailure(error,res,next);}
});
// Protect old tabs and deep links; the database also prevents racing writes.
app.use('/api/requests/:reference',requireSession,async(req,res,next)=>{
  try{
    const {rows}=await pool.query('SELECT archived_at FROM maintenance_requests WHERE reference=$1',[req.params.reference]);
    if(rows[0]?.archived_at)return res.status(409).json({error:'This request is archived. An administrator must restore it first.'});
    next();
  }catch(error){next(error);}
});

app.get('/api/reports/bd-ageing',requireSession,bdAgeingReportHandler({
  loadRequests:async(session)=>{
    const authorization=await currentDashboardAuthorization(session);
    if(!authorization)throw Object.assign(new Error('This user account no longer exists. Please sign in again.'),{status:401});
    const scope=infoPulseRequestScope(authorization.session,authorization.user);
    const {rows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL ORDER BY created_at DESC`);
    return {requests:requestsVisibleToSession(scopeInfoPulseRequests(rows,scope),authorization.session),scope};
  },
}));

app.get('/api/requests',requireSession,async(req,res,next)=>{
  try{
    // HR sessions issued before dashboard access was added have readRequests=false.
    // Resolve current account permissions rather than retaining that stale denial.
    if(req.session.assignedRole==='HR User'){
      const authorization=await currentDashboardAuthorization(req.session);
      if(!authorization)return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
      req.session={...req.session,...authorization.session};
    }
    const operationalRole=req.session.role==='normal'&&['Production User','Maintenance User','MIS User'].includes(req.session.assignedRole);
    const generalDashboard=req.session.assignedRole==='General User'&&req.query.scope==='dashboard'&&req.session.permissions?.viewDashboardRequests===true;
    if(req.session.role!=='super'&&!operationalRole&&!generalDashboard&&req.session.permissions?.readRequests!==true)
      return res.status(403).json({error:'Your assigned role is not authorized to view maintenance requests.'});
    const requesterLogin=String(req.session.login||'').trim().toLowerCase();
    const dashboardScope=req.query.scope==='dashboard';
    let query=req.session.role==='normal'&&req.session.assignedRole==='Production User'&&!dashboardScope
      ? {text:`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND requester_login=$1 ORDER BY created_at DESC`,values:[requesterLogin]}
      : {text:`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL ORDER BY created_at DESC`,values:[]};
    let scopedSite=null,scopedManagerSites=null;
    if(req.session.role==='normal'){
      const operationalUser=await currentUserRecord(req.session);
      scopedSite=userSiteScope(operationalUser);
    }
    if(req.session.role==='super'&&req.session.permissions?.adminLevel==='Manager'){
      const manager=await currentUserRecord(req.session);
      scopedManagerSites=managerReportScope({...manager,site:assignedUserSiteName(manager)}).sites;
    }
    const revisions=typeof currentDataRevisions==='function'?await currentDataRevisions(['request-feed','master-data']):{};
    const etag=typeof privateVersionEtag==='function'?privateVersionEtag('requests',revisions,{
      dashboardScope,requesterLogin,scopedSite,scopedManagerSites,
      role:req.session.role,assignedRole:req.session.assignedRole,permissions:req.session.permissions,
    }):'';
    if(etag&&typeof sendPrivateNotModified==='function'&&sendPrivateNotModified(req,res,etag))return;
    // Production users read their own rows, which is a small indexed query. Every
    // other role reads the same full feed, so those polls share one read and its
    // remarks for a few seconds instead of repeating both per user.
    const ownRowsOnly=query.values.length>0;
    const readFeed=async()=>attachDailyRemarks((await pool.query(query)).rows);
    const rows=ownRowsOnly?await readFeed():await requestFeedCache.read(readFeed,JSON.stringify(revisions));
    const siteVisibleRows=scopedManagerSites!==null
      ? rows.filter((row)=>reportScopeIncludesSite({sites:scopedManagerSites},row.site))
      : scopedSite===null
      ? rows
      : scopedSite
        ? rows.filter((row)=>reportScopeIncludesSite(scopedSite,row.site))
        : [];
    const payload=requestsVisibleToSession(siteVisibleRows,req.session);
    if(typeof sendPrivateJson==='function')return sendPrivateJson(req,res,'requests',payload,{etag});
    return res.json(payload);
  }catch(error){next(error)}
});

const requestTimelineProjection=`status, issues, running_bd_at AS "runningBdAt",meter_type AS "meterType",opening_meter_reading AS "openingMeterReading",closing_meter_reading AS "closingMeterReading",opening_meter_readings AS "openingMeterReadings",closing_meter_readings AS "closingMeterReadings",vehicle_idle AS "vehicleIdle",id AS "timelineRequestId",started_at AS start,accepted_at AS "acceptedAt",closed_at AS "closedAt",first_trip_at AS "firstTripAt",verified_at AS "verifiedAt",expected_completion_at AS "expectedCompletionAt",expected_completion_changed_at AS "expectedCompletionChangedAt",ideal_requested_at AS "idealRequestedAt",ideal_approved_at AS "idealApprovedAt",in_progress_at AS "inProgressAt",NOW() AS "timelineRecordedAt"`;

const requestCorrectionProjection=`id,request_reference AS "requestReference",site,correction_type AS "correctionType",
  original_values AS "originalValues",proposed_changes AS "proposedChanges",reason,status,
  apply_error AS "applyError",returned_at AS "returnedAt",returned_by AS "returnedBy",
  evidence_name AS "evidenceName",evidence_type AS "evidenceType",
  requested_by_login AS "requestedByLogin",requested_by_name AS "requestedByName",requested_at AS "requestedAt",
  reviewed_by_login AS "reviewedByLogin",reviewed_by_name AS "reviewedByName",reviewed_at AS "reviewedAt",review_remark AS "reviewRemark",
  applied_by_login AS "appliedByLogin",applied_by_name AS "appliedByName",applied_at AS "appliedAt"`;
const requestCorrectionSourceProjection=`id AS "timelineRequestId",reference,site,equipment_name AS equipment,equipment_group AS "equipmentGroup",door_number AS door,
  requester_login AS "requesterLogin",
  started_at AS "startedAt",started_at AS start,category,complaint,driver_name AS "driverName",superior_name AS "superiorName",meter_type AS "meterType",opening_meter_reading AS "openingMeterReading",
  accepted_at AS "acceptedAt",accepted_by AS "acceptedBy",expected_completion_at AS "expectedCompletionAt",
  closed_at AS "closedAt",closed_by AS "closedBy",maintenance_work AS "maintenanceWork",delayed_reason AS "delayedReason",
  verified_at AS "verifiedAt",verified_by AS "verifiedBy",first_trip_done AS "firstTripDone",first_trip_at AS "firstTripAt",first_trip_by AS "firstTripBy",
  closing_meter_reading AS "closingMeterReading",NOW() AS "timelineRecordedAt"`;

async function requestCorrectionAccessContext(session,client=pool){
  const user=await currentUserRecord(session,client);
  const adminLevel=String(session?.permissions?.adminLevel||'').trim().toLowerCase();
  const administrator=session?.role==='super'&&['admin','super admin'].includes(adminLevel);
  const managerRoles=managerRoleSelection(session?.permissions?.managerRoles?.length?session.permissions.managerRoles:session?.permissions?.managerRole);
  const manager=session?.role==='super'&&adminLevel==='manager';
  // Corrections go straight to the site's Project Manager. Department managers,
  // including the Production Manager, only raise them.
  const pm=manager&&managerRoles.includes(CORRECTION_REVIEWER_ROLE);
  // The department manager requests the correction for their own department's stage(s).
  const allowedTypes=manager?requestCorrectionTypesForManagerRoles(managerRoles):[];
  const requester=allowedTypes.length>0;
  return {user,administrator,pm,requester,allowedTypes,login:String(session?.login||'').trim().toLowerCase(),scope:pm||requester?managerReportScope(user):null};
}

function correctionVisibleToContext(correction,context){
  return context.administrator
    ||(context.pm&&reportScopeIncludesSite(context.scope,correction.site))
    ||(context.requester&&String(correction.requestedByLogin||'').trim().toLowerCase()===context.login);
}

const CORRECTION_REVIEWER_ROLE='Project Manager';
async function correctionProjectManagerLogins(client,site){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  return [...new Set(rows.flatMap((row)=>{
    const user=row.record_data||{},profile=resolveMobileAccess({user});
    const login=String(user.login||'').trim().toLowerCase();
    return login&&profile.sessionRole==='super'&&profile.permissions.adminLevel==='Manager'
      &&(profile.permissions.managerRoles||[]).includes(CORRECTION_REVIEWER_ROLE)&&userManagesSite(user,site)?[login]:[];
  }))];
}

async function correctionAdministratorLogins(client=pool){
  const {rows}=await client.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
  return [...new Set(rows.flatMap((row)=>{
    const user=row.record_data||{},profile=resolveMobileAccess({user});
    const adminLevel=String(profile.permissions?.adminLevel||'').trim().toLowerCase();
    const login=String(user.login||'').trim().toLowerCase();
    return profile.sessionRole==='super'&&['admin','super admin'].includes(adminLevel)&&login?[login]:[];
  }))];
}

// Breakdown types offered in the correction form: the Repair type master, as on the Off Road form.
async function correctionBreakdownTypes(client=pool){
  const {rows}=await client.query(`SELECT DISTINCT trim(record_data->>'repairType') AS name FROM master_records
    WHERE master_name='Repair type master' AND COALESCE(trim(record_data->>'repairType'),'')<>'' ORDER BY 1`);
  return rows.map((row)=>row.name);
}

function correctionStageError(type,row={}){
  if(type==='maintenanceAcceptance'&&!row.acceptedAt)return 'Maintenance acceptance has not been recorded yet.';
  if(type==='onRoad'&&!row.closedAt)return 'The On Road entry has not been recorded yet.';
  if(type==='misVerification'&&!row.verifiedAt)return 'MIS verification has not been recorded yet.';
  return '';
}

function correctionValuesStillMatch(type,current,original,proposed){
  const snapshot=requestCorrectionSnapshot(current,type);
  return Object.keys(proposed||{}).every((key)=>JSON.stringify(snapshot[key]??'')===JSON.stringify(original?.[key]??''));
}

function registerRequestCorrectionRoutes(){
  app.get('/api/request-corrections/returned',requireSession,async(req,res,next)=>{
    try{
      const login=String(req.session.login||'').trim().toLowerCase();
      const {rows}=await pool.query(`SELECT ${requestCorrectionProjection} FROM request_corrections
        WHERE lower(trim(requested_by_login))=$1 AND status=$2 ORDER BY returned_at,id`,[login,REQUEST_CORRECTION_STATUS.RETURNED]);
      const sources=rows.length?(await pool.query(`SELECT ${requestCorrectionSourceProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=ANY($1::text[])`,[rows.map(row=>row.requestReference)])).rows:[];
      const byReference=new Map(sources.map(row=>[row.reference,row]));
      res.set('Cache-Control','private, no-store');
      res.json({records:rows.map(row=>{const current=byReference.get(row.requestReference);return {...row,canManage:true,canDelete:true,
        ...(current?{currentValues:requestCorrectionSnapshot(current,row.correctionType),currentTimeline:{'Production submission':current.startedAt,'Maintenance acceptance':current.acceptedAt,'Maintenance closure':current.closedAt,'First trip':current.firstTripAt,'MIS verification':current.verifiedAt}}:{})};}),fieldOptions:rows.length?{breakdownTypes:await correctionBreakdownTypes()}:{}});
    }catch(error){next(error)}
  });

  app.patch('/api/request-corrections/:id/admin-decision',requireSession,async(req,res,next)=>{
    const client=await pool.connect();
    try{
      const access=await requestCorrectionAccessContext(req.session,client);
      if(!access.administrator)return res.status(403).json({error:'Only Admin can return or reject an approved correction.'});
      const id=Number(req.params.id),decision=req.body?.decision,remark=String(req.body?.remark||'').trim();
      if(!Number.isSafeInteger(id)||id<=0||!['revert','reject'].includes(decision))return res.status(400).json({error:'Select a valid correction and decision.'});
      if(decision==='reject'&&requestCorrectionReviewRemarkError(remark))return res.status(400).json({error:'Enter an Admin rejection reason between 5 and 1,000 characters.'});
      await client.query('BEGIN');
      const {rows}=await client.query(`SELECT ${requestCorrectionProjection} FROM request_corrections WHERE id=$1 FOR UPDATE`,[id]);
      const before=rows[0];
      if(!before)throw Object.assign(new Error('Correction request not found.'),{status:404});
      if(decision==='revert'&&(!before.applyError||![REQUEST_CORRECTION_STATUS.APPROVED,REQUEST_CORRECTION_STATUS.RETURNED].includes(before.status)))throw Object.assign(new Error('Revert is available only for a correction with a recorded application error.'),{status:409});
      if(decision==='reject'&&before.status!==REQUEST_CORRECTION_STATUS.APPROVED)throw Object.assign(new Error('Only an approved correction can be rejected by Admin.'),{status:409});
      const status=decision==='revert'?REQUEST_CORRECTION_STATUS.RETURNED:REQUEST_CORRECTION_STATUS.REJECTED;
      const saved=(await client.query(`UPDATE request_corrections SET status=$1,returned_at=NOW(),returned_by=$2,
        apply_error=CASE WHEN $3='reject' THEN $4 ELSE apply_error END WHERE id=$5 RETURNING ${requestCorrectionProjection}`,
        [status,req.session.name||access.login,decision,remark,id])).rows[0];
      await client.query('COMMIT');
      await addTicketNotificationsBestEffort(pool,[saved.requestedByLogin],saved.requestReference,`Correction #${id} for ${saved.requestReference}: ${decision==='revert'?'returned for editing or deletion':'rejected by Admin'}. ${decision==='revert'?saved.applyError:remark}`,null,{whatsapp:false});
      req.audit={eventType:'Correction',module:'Maintenance Requests',action:decision==='revert'?'Revert correction to requester':'Admin rejected approved correction',targetType:'Maintenance request',targetReference:saved.requestReference,reason:decision==='revert'?saved.applyError:remark,changedFields:[{field:'Correction status',before:before.status,after:status}]};
      res.json(saved);
    }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
  });

  app.get('/api/request-corrections',requireSession,async(req,res,next)=>{
  try{
    const context=await requestCorrectionAccessContext(req.session);
    if(!context.administrator&&!context.pm&&!context.requester)return res.status(403).json({error:'This account cannot access request corrections.'});
    const {rows}=await pool.query(`SELECT ${requestCorrectionProjection} FROM request_corrections ORDER BY requested_at DESC,id DESC`);
    res.set('Cache-Control','private, no-store');
    res.json({records:rows.filter((row)=>correctionVisibleToContext(row,context)).map((row)=>({...row,
      canManage:canManagePendingCorrection(row,{...context,inScope:reportScopeIncludesSite(context.scope,row.site)}),
      canDelete:canDeletePendingCorrection(row,{...context,inScope:reportScopeIncludesSite(context.scope,row.site)})})),capabilities:{canCreate:context.requester,canReview:context.pm,canApply:context.administrator,allowedTypes:context.allowedTypes},
      fieldOptions:context.requester||context.administrator?{breakdownTypes:await correctionBreakdownTypes()}:{}});
  }catch(error){next(error)}
});

  app.get('/api/request-corrections/:id/evidence',requireSession,async(req,res,next)=>{
  try{
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid correction is required.'});
    const context=await requestCorrectionAccessContext(req.session);
    const {rows}=await pool.query(`SELECT site,requested_by_login AS "requestedByLogin",evidence_data AS "evidenceData",evidence_name AS "evidenceName",evidence_type AS "evidenceType" FROM request_corrections WHERE id=$1`,[id]);
    const row=rows[0];
    if(!row)return res.status(404).json({error:'Correction request not found.'});
    if(!correctionVisibleToContext(row,context))return res.status(403).json({error:'This correction belongs to a different location.'});
    res.set('Cache-Control','private, no-store');
    res.json(row);
  }catch(error){next(error)}
});

  app.post('/api/request-corrections',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const access=await requestCorrectionAccessContext(req.session,client);
    if(!access.requester)return res.status(403).json({error:'Only a Production, Maintenance, or MIS Manager can request a correction.'});
    const reference=String(req.body?.requestReference||'').trim();
    const type=requestCorrectionType(req.body?.correctionType);
    if(!access.allowedTypes.includes(type))return res.status(403).json({error:'You can request corrections only for the entries of your own department.'});
    const reason=String(req.body?.reason||'').trim();
    const evidenceData=String(req.body?.evidenceData||'');
    const evidenceName=String(req.body?.evidenceName||'').trim().slice(0,240);
    const evidenceType=String(req.body?.evidenceType||'image/jpeg').trim().slice(0,100);
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT ${requestCorrectionSourceProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE`,[reference]);
    const request=rows[0];
    if(!request){await client.query('ROLLBACK');return res.status(404).json({error:'Maintenance request not found.'})}
    if(!reportScopeIncludesSite(access.scope,request.site)){await client.query('ROLLBACK');return res.status(403).json({error:'This request belongs to a different location.'})}
    const stageError=correctionStageError(type,request);
    if(stageError){await client.query('ROLLBACK');return res.status(409).json({error:stageError})}
    const originalValues=requestCorrectionSnapshot(request,type);
    let proposedChanges;
    try{proposedChanges=normalizeRequestCorrectionChanges(type,req.body?.proposedChanges||{},originalValues)}
    catch(error){await client.query('ROLLBACK');return res.status(error.status||400).json({error:error.message})}
    if(Object.prototype.hasOwnProperty.call(proposedChanges,'category')){
      const breakdownTypes=await correctionBreakdownTypes(client);
      if(breakdownTypes.length&&!breakdownTypes.some((name)=>name.toLowerCase()===String(proposedChanges.category).trim().toLowerCase())){await client.query('ROLLBACK');return res.status(400).json({error:'Select a Breakdown type from the list.'})}
    }
    const validationError=requestCorrectionValidationError({type,reason,evidenceData,evidenceName,proposedChanges,originalValues});
    if(validationError){await client.query('ROLLBACK');return res.status(400).json({error:validationError})}
    const inserted=await client.query(`INSERT INTO request_corrections
      (request_reference,site,correction_type,original_values,proposed_changes,reason,evidence_data,evidence_name,evidence_type,status,requested_by_login,requested_by_name)
      VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8,$9,$10,$11,$12) RETURNING ${requestCorrectionProjection}`,
      [reference,request.site,type,JSON.stringify(originalValues),JSON.stringify(proposedChanges),reason,evidenceData,evidenceName,evidenceType,REQUEST_CORRECTION_STATUS.PENDING,access.login,req.session.name||req.session.login||'User']);
    await client.query('COMMIT');
    const saved=inserted.rows[0];
    // Forwarded directly to the site's Project Manager; nobody reviews their own request.
    const pmLogins=(await correctionProjectManagerLogins(pool,request.site)).filter((login)=>login!==access.login);
    await addTicketNotificationsBestEffort(pool,pmLogins,reference,`Correction approval is required for ${reference} (${REQUEST_CORRECTION_TYPES[type].label}) at ${request.site}. Requested by ${saved.requestedByName}.`,null,{whatsapp:false});
    req.audit={eventType:'Correction',module:'Maintenance Requests',action:'Manager requested correction',targetType:'Maintenance request',targetReference:reference,reason,
      changedFields:[...requestCorrectionChangedFields(type,originalValues,proposedChanges),{field:'Correction status',before:'Draft',after:REQUEST_CORRECTION_STATUS.PENDING},{field:'Evidence image',before:'',after:evidenceName}]};
    res.status(201).json(saved);
  }catch(error){await client.query('ROLLBACK').catch(()=>{});if(error.code==='23505')return res.status(409).json({error:'This request already has an open correction of the selected type.'});next(error)}finally{client.release()}
});

  // Lock the same row used by review/apply so a concurrent decision cannot be overwritten.
  async function managePendingCorrection(req,res,next){
    const client=await pool.connect();
    try{
      const id=Number(req.params.id);
      if(!Number.isSafeInteger(id)||id<=0)return res.status(400).json({error:'A valid correction is required.'});
      await client.query('BEGIN');
      const context=await requestCorrectionAccessContext(req.session,client);
      const {rows}=await client.query(`SELECT ${requestCorrectionProjection} FROM request_corrections WHERE id=$1 FOR UPDATE`,[id]);
      const before=rows[0];
      if(!before)throw Object.assign(new Error('Correction request not found.'),{status:404});
      const deleting=req.method==='DELETE';
      const scopedContext={...context,inScope:reportScopeIncludesSite(context.scope,before.site)};
      const permitted=deleting?canDeletePendingCorrection(before,scopedContext):canManagePendingCorrection(before,scopedContext);
      if(!permitted)throw Object.assign(new Error(deleting
        ?'Only the assigned site Project Manager can delete a pending correction.'
        :'Only an Admin or the requesting department manager can edit a pending correction.'),{status:403});
      let saved;
      if(deleting){
        saved=(await client.query(`UPDATE request_corrections SET status=$1 WHERE id=$2 RETURNING ${requestCorrectionProjection}`,[REQUEST_CORRECTION_STATUS.DELETED,id])).rows[0];
      }else{
        const reason=String(req.body?.reason||'').trim();
        if(reason.length<10||reason.length>1000)throw Object.assign(new Error('Enter a correction reason between 10 and 1,000 characters.'),{status:400});
        let originalValues=before.originalValues;
        let currentSource=null;
        if(before.status===REQUEST_CORRECTION_STATUS.RETURNED){
          const current=await client.query(`SELECT ${requestCorrectionSourceProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE`,[before.requestReference]);
          currentSource=current.rows[0];
          if(!currentSource)throw Object.assign(new Error('The maintenance request no longer exists.'),{status:404});
          originalValues=requestCorrectionSnapshot(currentSource,before.correctionType);
        }
        const proposedChanges=normalizeRequestCorrectionChanges(before.correctionType,req.body?.proposedChanges||{},originalValues);
        if(currentSource)validateReturnedCorrection(currentSource,proposedChanges,reason);
        if(Object.prototype.hasOwnProperty.call(proposedChanges,'category')){
          const options=await correctionBreakdownTypes(client);
          if(options.length&&!options.some((name)=>name.toLowerCase()===String(proposedChanges.category).trim().toLowerCase()))throw Object.assign(new Error('Select a Breakdown type from the list.'),{status:400});
        }
        if(currentSource){
          saved=(await client.query(`UPDATE request_corrections SET proposed_changes=$1::jsonb,reason=$2,original_values=$3::jsonb,status=$4,
            apply_error='',returned_at=NULL,returned_by='',reviewed_by_login='',reviewed_by_name='',reviewed_at=NULL,review_remark=''
            WHERE id=$5 RETURNING ${requestCorrectionProjection}`,[JSON.stringify(proposedChanges),reason,JSON.stringify(originalValues),REQUEST_CORRECTION_STATUS.PENDING,id])).rows[0];
        }else saved=(await client.query(`UPDATE request_corrections SET proposed_changes=$1::jsonb,reason=$2 WHERE id=$3 RETURNING ${requestCorrectionProjection}`,[JSON.stringify(proposedChanges),reason,id])).rows[0];
      }
      await client.query('COMMIT');
      req.audit={eventType:'Correction',module:'Maintenance Requests',action:deleting?'Delete pending correction':'Edit pending correction',targetType:'Maintenance request',targetReference:before.requestReference,reason:saved.reason,
        changedFields:[{field:'Correction ID',before:String(id),after:String(id)},{field:'Recorded application error',before:before.applyError||'',after:saved.applyError||''},{field:'Correction status',before:before.status,after:saved.status},...(deleting?[]:[
          ...requestCorrectionChangedFields(before.correctionType,{...before.originalValues,...before.proposedChanges},Object.fromEntries([...new Set([...Object.keys(before.proposedChanges),...Object.keys(saved.proposedChanges)])].map((key)=>[key,saved.proposedChanges[key]??before.originalValues[key]]))),
          {field:'Reason',before:before.reason,after:saved.reason}])]};
      if(before.status===REQUEST_CORRECTION_STATUS.RETURNED&&!deleting){
        const pmLogins=(await correctionProjectManagerLogins(pool,saved.site)).filter(login=>login!==context.login);
        await addTicketNotificationsBestEffort(pool,pmLogins,saved.requestReference,`Returned correction #${id} was edited by ${saved.requestedByName} and needs fresh PM approval.`,null,{whatsapp:false});
      }
      res.json(saved);
    }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
  }
  app.patch('/api/request-corrections/:id',requireSession,managePendingCorrection);
  app.delete('/api/request-corrections/:id',requireSession,managePendingCorrection);

  app.patch('/api/request-corrections/:id/review',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const id=Number(req.params.id),decision=String(req.body?.decision||'').trim().toLowerCase(),remark=String(req.body?.remark||'').trim();
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid correction is required.'});
    if(!['approve','reject'].includes(decision))return res.status(400).json({error:'Select Approve or Reject.'});
    const remarkError=requestCorrectionReviewRemarkError(remark);
    if(remarkError)return res.status(400).json({error:remarkError});
    await client.query('BEGIN');
    const context=await requestCorrectionAccessContext(req.session,client);
    const {rows}=await client.query(`SELECT ${requestCorrectionProjection} FROM request_corrections WHERE id=$1 FOR UPDATE`,[id]);
    const before=rows[0];
    if(!before){await client.query('ROLLBACK');return res.status(404).json({error:'Correction request not found.'})}
    if(!context.pm||!reportScopeIncludesSite(context.scope,before.site)){await client.query('ROLLBACK');return res.status(403).json({error:'Only the assigned site Project Manager can review this correction.'})}
    if(String(before.requestedByLogin||'').trim().toLowerCase()===context.login){await client.query('ROLLBACK');return res.status(403).json({error:'You requested this correction, so another Project Manager of the site must review it.'})}
    if(before.status!==REQUEST_CORRECTION_STATUS.PENDING){await client.query('ROLLBACK');return res.status(409).json({error:'This correction is no longer awaiting PM approval.'})}
    const status=decision==='approve'?REQUEST_CORRECTION_STATUS.APPROVED:REQUEST_CORRECTION_STATUS.REJECTED;
    const updated=await client.query(`UPDATE request_corrections SET status=$1,reviewed_by_login=$2,reviewed_by_name=$3,reviewed_at=NOW(),review_remark=$4 WHERE id=$5 RETURNING ${requestCorrectionProjection}`,
      [status,String(req.session.login||'').trim().toLowerCase(),req.session.name||req.session.login||'Project Manager',remark,id]);
    await client.query('COMMIT');
    const saved=updated.rows[0];
    const adminLogins=status===REQUEST_CORRECTION_STATUS.APPROVED?await correctionAdministratorLogins(pool):[];
    await addTicketNotificationsBestEffort(pool,[saved.requestedByLogin,...adminLogins],saved.requestReference,`Correction ${saved.id} for ${saved.requestReference} was ${status.toLowerCase()} by ${saved.reviewedByName}. ${status===REQUEST_CORRECTION_STATUS.APPROVED?'Admin may now apply the approved change.':'The record remains unchanged.'}`,null,{whatsapp:false});
    req.audit={eventType:'Correction',module:'Maintenance Requests',action:decision==='approve'?'Approve correction':'Reject correction',targetType:'Maintenance request',targetReference:saved.requestReference,reason:remark,
      changedFields:[{field:'Correction status',before:before.status,after:status}]};
    res.json(saved);
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

  app.patch('/api/request-corrections/:id/apply',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  let failedCorrection=null;
  try{
    const access=await requestCorrectionAccessContext(req.session,client);
    if(!access.administrator)return res.status(403).json({error:'Only an Admin or Super Admin can apply an approved correction.'});
    const id=Number(req.params.id);
    if(!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid correction is required.'});
    await client.query('BEGIN');
    const correctionResult=await client.query(`SELECT ${requestCorrectionProjection} FROM request_corrections WHERE id=$1 FOR UPDATE`,[id]);
    const correction=correctionResult.rows[0];
    if(!correction){await client.query('ROLLBACK');return res.status(404).json({error:'Correction request not found.'})}
    if(correction.status!==REQUEST_CORRECTION_STATUS.APPROVED){await client.query('ROLLBACK');return res.status(409).json({error:'This correction is locked until the assigned PM approves it.'})}
    await client.query('SAVEPOINT correction_apply');
    failedCorrection=correction;
    const requestResult=await client.query(`SELECT ${requestCorrectionSourceProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE`,[correction.requestReference]);
    const before=requestResult.rows[0];
    if(!before){await client.query('ROLLBACK');return res.status(404).json({error:'The maintenance request no longer exists.'})}
    if(!correctionValuesStillMatch(correction.correctionType,before,correction.originalValues,correction.proposedChanges)){
      throw Object.assign(new Error('The original request changed after this correction was submitted. Edit this correction using the latest values.'),{status:409,code:'CORRECTION_STALE'});
    }
    const timelineKey={startedAt:'start',acceptedAt:'acceptedAt',expectedCompletionAt:'expectedCompletionAt',closedAt:'closedAt',firstTripAt:'firstTripAt',verifiedAt:'verifiedAt'};
    const timelineChanges=Object.fromEntries(Object.entries(correction.proposedChanges).filter(([key])=>timelineKey[key]).map(([key,value])=>[timelineKey[key],value||null]));
    validateRequestTimelineChange(before,timelineChanges,{now:before.timelineRecordedAt,userEntered:Object.keys(timelineChanges).filter((key)=>key!=='expectedCompletionAt')});
    const fields=requestCorrectionFields(correction.correctionType).filter((field)=>Object.prototype.hasOwnProperty.call(correction.proposedChanges,field.key));
    const values=[];
    const assignments=fields.map((field)=>{
      values.push(correction.proposedChanges[field.key]===''&&field.kind==='datetime'?null:correction.proposedChanges[field.key]);
      const cast=field.kind==='datetime'?'::timestamptz':field.kind==='boolean'?'::boolean':'';
      return `${field.column}=$${values.length}${cast}`;
    });
    values.push(correction.requestReference);
    await client.query(`UPDATE maintenance_requests SET ${assignments.join(',')} WHERE reference=$${values.length}`,values);
    const timelineEvents=requestCorrectionTimelineFields(correction.correctionType,correction.proposedChanges);
    if(timelineEvents.length)await recordRequestTimeline(client,req,correction.requestReference,before,{events:timelineEvents,sources:Object.fromEntries(timelineEvents.map((event)=>[event,'user'])),reason:correction.reason,requireCorrectionReason:timelineEvents});
    const updated=await client.query(`UPDATE request_corrections SET status=$1,applied_by_login=$2,applied_by_name=$3,applied_at=NOW() WHERE id=$4 RETURNING ${requestCorrectionProjection}`,
      [REQUEST_CORRECTION_STATUS.APPLIED,String(req.session.login||'').trim().toLowerCase(),req.session.name||req.session.login||'Administrator',id]);
    await client.query('COMMIT');
    const saved=updated.rows[0];
    failedCorrection=null;
    const pmLogins=await correctionProjectManagerLogins(pool,saved.site);
    await addTicketNotificationsBestEffort(pool,[...pmLogins,saved.requestedByLogin],saved.requestReference,`Approved correction ${saved.id} was applied to ${saved.requestReference} by ${saved.appliedByName}.`,null,{whatsapp:false});
    req.audit={eventType:'Correction',module:'Maintenance Requests',action:'Apply approved correction',targetType:'Maintenance request',targetReference:saved.requestReference,reason:saved.reason,
      changedFields:[...requestCorrectionChangedFields(saved.correctionType,saved.originalValues,saved.proposedChanges),{field:'Correction status',before:REQUEST_CORRECTION_STATUS.APPROVED,after:REQUEST_CORRECTION_STATUS.APPLIED}]};
    res.json(saved);
  }catch(error){
    if(failedCorrection&&correctionErrorIsActionable(error)){
      try{
        await returnFailedCorrection(client,failedCorrection,error,req.session.name||req.session.login||'Admin');
        await addTicketNotificationsBestEffort(pool,[failedCorrection.requestedByLogin],failedCorrection.requestReference,`Correction #${failedCorrection.id} was returned: ${error.message} Edit or delete this correction to continue.`,null,{whatsapp:false});
        req.audit={eventType:'Correction',module:'Maintenance Requests',action:'Automatically return correction after application error',targetType:'Maintenance request',targetReference:failedCorrection.requestReference,reason:error.message,changedFields:[{field:'Correction status',before:REQUEST_CORRECTION_STATUS.APPROVED,after:REQUEST_CORRECTION_STATUS.RETURNED}]};
        return res.status(409).json({error:error.message,returned:true});
      }catch(returnError){await client.query('ROLLBACK').catch(()=>{});return next(returnError)}
    }
    await client.query('ROLLBACK').catch(()=>{});next(error);
  }finally{client.release()}
});
}

async function recordRequestTimeline(client,req,reference,before,{events,sources={},reason='',requireCorrectionReason=[]}={}){
  const {rows}=await client.query(`SELECT ${requestTimelineProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
  const after=rows[0];
  if(!after)throw Object.assign(new Error('Request changed before its timeline could be recorded.'),{status:409});
  const changes=buildRequestTimelineChanges(before,after,{events,sources,reason,requireCorrectionReason,now:after.timelineRecordedAt,actorLogin:req.session.login,actorName:req.session.name}).map(change=>({...change,requestId:String(after.timelineRequestId)}));
  if(!changes.length)return;
  await client.query(`INSERT INTO audit_events (event_type,outcome,actor_login,actor_name,actor_role,module,action,target_type,target_reference,reason,changed_fields,occurred_at)
    VALUES ('Workflow timeline','Success',$1,$2,$3,'Maintenance Requests','Record workflow timestamps','Maintenance request',$4,$5,$6::jsonb,$7)`,
    [String(req.session.login||''),String(req.session.name||''),String(req.session.permissions?.adminLevel||req.session.assignedRole||req.session.role||''),reference,String(reason||'').trim(),JSON.stringify(changes),after.timelineRecordedAt]);
}

async function withRequestTimelineTransaction(req,reference,write){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT site,status,${requestTimelineProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE`,[reference]);
    if(!rows.length)throw Object.assign(new Error('This request no longer exists.'),{status:409});
    const result=await write(client,rows[0]);
    if(result.timelineEvents)await recordRequestTimeline(client,req,reference,rows[0],{events:result.timelineEvents,sources:result.timelineSources,reason:result.timelineReason,requireCorrectionReason:result.timelineRequireReason});
    await client.query('COMMIT');
    return result;
  }catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release()}
}


app.get('/api/requests/:reference/timeline',requireSession,async(req,res,next)=>{
  try{
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization)return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
    const {session,user}=authorization;
    const operational=session.role==='normal'&&['Production User','Maintenance User','MIS User'].includes(session.assignedRole);
    if(session.role!=='super'&&!operational&&session.permissions?.readRequests!==true)return res.status(403).json({error:'Your assigned role cannot view request timelines.'});
    const reference=String(req.params.reference||'').trim();
    const {rows}=await pool.query(`SELECT ${requestProjection},${requestTimelineProjection},${requestHistoryTimelineSql} AS "workflowHistory",breakdown_reason_history AS "reasonHistory" FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    const request=rows[0];
    if(!request)return res.status(404).json({error:'Request not found.'});
    if(session.role==='super'&&session.permissions?.adminLevel==='Manager'&&!reportScopeIncludesSite(managerReportScope(user),request.site))return res.status(403).json({error:'This request belongs to a different location.'});
    if(session.role==='normal'){
      const assignedScope=userSiteScope(user);
      if(!reportScopeIncludesSite(assignedScope,request.site))return res.status(403).json({error:'This request belongs to a different location.'});
      if(session.assignedRole==='Production User'&&String(request.requesterLogin||'').trim().toLowerCase()!==String(user.login||req.session.login||'').trim().toLowerCase())return res.status(403).json({error:'Only your own request timelines are available.'});
    }
    const {rows:records}=await pool.query(`SELECT changed_fields FROM audit_events WHERE event_type='Workflow timeline' AND action='Record workflow timestamps' AND outcome='Success' AND target_type='Maintenance request' AND target_reference=$1 AND changed_fields @> $2::jsonb ORDER BY occurred_at ASC,id ASC`,[reference,JSON.stringify([{requestId:String(request.timelineRequestId)}])]);
    const history=records.flatMap(row=>Array.isArray(row.changed_fields)?row.changed_fields:[]).filter(item=>item?.requestId===String(request.timelineRequestId)&&REQUEST_TIMELINE_FIELDS.includes(item?.event)).map(item=>({event:item.event,oldValue:parseRequestTimelineTimestamp(item.oldValue)?.toISOString()??null,newValue:parseRequestTimelineTimestamp(item.newValue)?.toISOString()??null,source:['system','user'].includes(item.source)?item.source:'unknown',recordedAt:parseRequestTimelineTimestamp(item.recordedAt)?.toISOString()??null,actorLogin:String(item.actorLogin||''),actorName:String(item.actorName||''),reason:String(item.reason||''),correction:item.correction===true}));
    res.set('Cache-Control','no-store');
    const {timelineRequestId,timelineRecordedAt,reasonHistory,...visibleRequest}=request;
    const [requestWithRemarks]=await attachDailyRemarks([visibleRequest]);
    res.json({reference,request:requestWithRemarks,reasonHistory:Array.isArray(reasonHistory)?reasonHistory:[],events:requestTimelineEvents(request,history),history,durations:requestTimelineDurations(request)});
  }catch(error){next(error)}
});

app.get('/api/requests/:reference/complaint-media',requireSession,async(req,res,next)=>{
  try{
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization)return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
    const {session,user}=authorization;
    const operational=session.role==='normal'&&['Production User','Maintenance User','MIS User'].includes(session.assignedRole);
    if(session.role!=='super'&&!operational&&session.permissions?.readRequests!==true)return res.status(403).json({error:'Your assigned role cannot view request attachments.'});
    const reference=String(req.params.reference||'').trim();
    const {rows}=await pool.query('SELECT site,requester_login AS "requesterLogin" FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1',[reference]);
    const request=rows[0];
    if(!request)return res.status(404).json({error:'Request not found.'});
    if(session.role==='super'&&session.permissions?.adminLevel==='Manager'&&!reportScopeIncludesSite(managerReportScope(user),request.site))return res.status(403).json({error:'This request belongs to a different location.'});
    if(session.role==='normal'){
      const assignedScope=userSiteScope(user);
      if(!reportScopeIncludesSite(assignedScope,request.site))return res.status(403).json({error:'This request belongs to a different location.'});
      if(session.assignedRole==='Production User'&&String(request.requesterLogin||'').trim().toLowerCase()!==String(user.login||req.session.login||'').trim().toLowerCase())return res.status(403).json({error:'Only your own request attachments are available.'});
    }
    const media=await pool.query('SELECT complaint_media FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1',[reference]);
    res.set('Cache-Control','no-store');
    res.json({items:media.rows[0]?.complaint_media||[]});
  }catch(error){next(error)}
});

const requestAudioFields={
  complaint:{column:'complaint_audio',fallbackName:'complaint-audio.webm'},
  maintenance:{column:'maintenance_audio',fallbackName:'maintenance-audio.webm'},
};

app.get('/api/requests/:reference/audio/:kind',requireSession,async(req,res,next)=>{
  try{
    const audio=requestAudioFields[String(req.params.kind||'')];
    if(!audio)return res.status(404).json({error:'Request audio is not available.'});
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization)return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
    const {session,user}=authorization;
    const operational=session.role==='normal'&&['Production User','Maintenance User','MIS User'].includes(session.assignedRole);
    if(session.role!=='super'&&!operational&&session.permissions?.readRequests!==true)return res.status(403).json({error:'Your assigned role cannot play request audio.'});
    const reference=String(req.params.reference||'').trim();
    const {rows}=await pool.query(`SELECT site,requester_login AS "requesterLogin",${audio.column} AS data FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    const request=rows[0];
    if(!request)return res.status(404).json({error:'Request audio is not available.'});
    if(session.role==='super'&&session.permissions?.adminLevel==='Manager'&&!reportScopeIncludesSite(managerReportScope(user),request.site))return res.status(404).json({error:'Request audio is not available.'});
    if(session.role==='normal'){
      const assignedScope=userSiteScope(user);
      if(!reportScopeIncludesSite(assignedScope,request.site))return res.status(404).json({error:'Request audio is not available.'});
      if(session.assignedRole==='Production User'&&String(request.requesterLogin||'').trim().toLowerCase()!==String(user.login||req.session.login||'').trim().toLowerCase())return res.status(404).json({error:'Request audio is not available.'});
    }
    return sendDataUrlMedia(res,request.data,{name:audio.fallbackName,fallbackType:'audio/webm'});
  }catch(error){next(error)}
});

const arrivalDelaySql=`((acceptance_required=TRUE AND accepted_at IS NULL AND started_at<=NOW()-INTERVAL '1 hour')
  OR (accepted_at IS NOT NULL AND accepted_at>started_at+INTERVAL '1 hour'))`;
const arrivalFlagReadySql=`(NOT ${arrivalDelaySql} OR (arrival_flagged_at IS NOT NULL AND length(btrim(arrival_flag_remark,E' \\t\\n\\r'))>0))`;
const arrivalRedFlagError=()=>Object.assign(new Error('Raise a red flag and save the arrival delay reason before continuing with this request.'),{status:409,code:'ARRIVAL_RED_FLAG_REQUIRED'});
const etcChangeLimitError=()=>Object.assign(new Error('The ETC has already been changed once and is now locked.'),{status:409,code:'ETC_CHANGE_LIMIT_REACHED'});
function requireArrivalFlagPermission(req,res,next){
  if(maintenanceManagerSession(req.session))return next();
  return requirePermission(req.session?.permissions?.editRequests===true?'editRequests':'closeRequests',{role:'Maintenance User'})(req,res,next);
}
function maintenanceWriteFailure(error,res,next){
  if(error.status)return res.status(error.status).json({error:error.message,...(error.code?{code:error.code}:{})});
  return next(error);
}
async function withMaintenanceArrivalGuard(req,reference,write,sharedClient=null){
  const client=sharedClient||await pool.connect();
  try{
    if(!sharedClient)await client.query('BEGIN');
    // Lock the request through every related write. NOW() is shared with the
    // acceptance update, so its timestamp and the one-hour check cannot diverge.
    const {rows}=await client.query(`SELECT site,complaint,oem_responsibility AS "oemResponsibility",${arrivalFlagReadySql} AS arrival_flag_ready,acceptance_required AS "acceptanceRequired",${requestTimelineProjection}
      FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') FOR UPDATE`,[reference]);
    if(!rows.length)throw Object.assign(new Error('Only active, unverified requests can be updated.'),{status:409});
    if(req.session.role==='normal'){
      const user=await currentUserRecord(req.session,client);
      const assignedScope=userSiteScope(user);
      if(!reportScopeIncludesSite(assignedScope,rows[0].site))throw Object.assign(new Error('This vehicle is outside your assigned maintenance location.'),{status:403});
    }else if(maintenanceManagerSession(req.session)&&!userManagesSite(await currentUserRecord(req.session,client),rows[0].site)){
      throw Object.assign(new Error('This vehicle is outside your assigned sites.'),{status:403});
    }
    if(!rows[0].arrival_flag_ready)throw arrivalRedFlagError();
    const responsibilityChangeReason=req.body?.responsibilityChangeReason ?? '';
    if(typeof responsibilityChangeReason!=='string'||responsibilityChangeReason.length>1000)throw Object.assign(new Error('Responsibility change reason must be text up to 1000 characters.'),{status:400});
    const result=await write(client,rows[0],reference);
    if(req.body?.complaint!==undefined){
      await client.query(`UPDATE maintenance_requests SET breakdown_reason_history=breakdown_reason_history || jsonb_build_array(jsonb_build_object(
        'from',$1::text,'to',complaint,'changedBy',$2::text,'login',$3::text,'changedAt',NOW()))
        WHERE reference=$4 AND complaint IS DISTINCT FROM $1::text`,
        [rows[0].complaint,req.session.name||req.session.login||'',req.session.login||'',reference]);
    }
    // Audit only an actual persisted change; never trust a client-supplied history.
    if(req.body?.oemResponsibility!==undefined){
      const saved=await client.query('SELECT oem_responsibility FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1',[reference]);
      const next=saved.rows[0]?.oem_responsibility;
      if(next!==undefined&&next!==rows[0].oemResponsibility){
        await client.query(`UPDATE maintenance_requests SET oem_responsibility_history=oem_responsibility_history || jsonb_build_array(jsonb_build_object(
          'from',$1::text,'to',$2::text,'changedBy',$3::text,'login',$4::text,'changedAt',NOW(),'reason',$6::text)) WHERE reference=$5`,
          [rows[0].oemResponsibility||'',next,req.session.name||req.session.login||'',req.session.login||'',reference,responsibilityChangeReason.trim()]);
        if(result.rows)result.rows=(await client.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference])).rows;
      }
    }
    if(result.timelineEvents)await recordRequestTimeline(client,req,reference,rows[0],{events:result.timelineEvents,sources:result.timelineSources,reason:result.timelineReason,requireCorrectionReason:result.timelineRequireReason});
    if(!sharedClient)await client.query('COMMIT');
    return result;
  }catch(error){if(!sharedClient)await client.query('ROLLBACK');throw error}
  finally{if(!sharedClient)client.release()}
}

async function withLinkedMaintenanceSelection(req,reference,write){
  if(req.body?.targetReferences===undefined)return withMaintenanceArrivalGuard(req,reference,write);
  const selected=req.body.targetReferences;
  if(!Array.isArray(selected)||!selected.length||selected.some(value=>typeof value!=='string')||selected.length>100)throw Object.assign(new Error('Select at least one linked ticket.'),{status:400});
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const anchor=await client.query('SELECT reference,linked_request_references FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1',[reference]);
    if(!anchor.rows.length)throw Object.assign(new Error('This ticket no longer exists.'),{status:409});
    const allowed=new Set([reference,...(anchor.rows[0].linked_request_references||[])]);
    const references=[...new Set(selected)].sort();
    if(references.some(value=>!allowed.has(value)))throw Object.assign(new Error('Select only tickets linked to this request.'),{status:400});
    const results=[];
    for(const target of references)results.push(await withMaintenanceArrivalGuard(req,target,write,client));
    await client.query('COMMIT');
    return {rows:results.flatMap(result=>result.rows),delayedClosure:results.some(result=>result.delayedClosure)};
  }catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release()}
}

app.post('/api/requests/:reference/daily-remarks',requireSession,requireMaintenanceUpdatePermission('closeRequests'),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const remark=String(req.body?.remark||'').trim();
    // Responsibility and its required daily update are committed in one guarded transaction.
    const oemResponsibility=req.body?.oemResponsibility;
    if(oemResponsibility!==undefined&&!['OEM','NON OEM'].includes(oemResponsibility))return res.status(400).json({error:'Choose OEM or NON OEM.'});
    // delayedReason is the master reason chosen for the breakdown type. The legacy delay_reason column mirrors it
    // so reports, Info Pulse and WhatsApp alerts keep showing the delay reason for every daily update.
    const dailyDelayedReason=approvedDelayedReason(req.body?.delayedReason);
    if(oemResponsibility!==undefined&&!dailyDelayedReason)return res.status(400).json({error:'Select the delayed reason before assigning OEM responsibility.'});
    const delayReason=String(req.body?.delayReason||'').trim()||dailyDelayedReason;
    if(!remark||!delayReason)return res.status(400).json({error:'Enter today’s update and select the delayed reason.'});
    const authorLogin=String(req.session.login||'').trim().toLowerCase();
    const authorName=req.session.name||'Maintenance User';
    const {eligible,updatedToday}=await withMaintenanceArrivalGuard(req,reference,async(client)=>{
      const eligible=await client.query(`SELECT ${requestProjection},requester_login FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql}`,[reference]);
      if(!eligible.rows.length)throw arrivalRedFlagError();
      if(oemResponsibility!==undefined&&!eligible.rows[0].acceptedAt)throw Object.assign(new Error('Accept the vehicle before assigning OEM responsibility.'),{status:400});
      if(oemResponsibility!==undefined&&eligible.rows[0].oemResponsibility&&eligible.rows[0].oemResponsibility!==oemResponsibility)throw Object.assign(new Error('Breakdown responsibility is locked and cannot be changed.'),{status:409});
      const existingToday=await client.query(`SELECT id FROM maintenance_daily_remarks WHERE request_reference=$1
        AND (created_at AT TIME ZONE 'Asia/Kolkata')::date=(NOW() AT TIME ZONE 'Asia/Kolkata')::date LIMIT 1`,[reference]);
      const updatedToday=existingToday.rows.length>0;
      if(updatedToday){
        await client.query(`UPDATE maintenance_daily_remarks SET remark=$1,delay_reason=$2,author_login=$3,author_name=$4,delayed_reason=CASE WHEN $6<>'' THEN $6 ELSE delayed_reason END WHERE id=$5`,
          [remark,delayReason,authorLogin,authorName,existingToday.rows[0].id,dailyDelayedReason]);
      }else{
        await client.query(`INSERT INTO maintenance_daily_remarks (request_reference,remark,delay_reason,author_login,author_name,delayed_reason) VALUES ($1,$2,$3,$4,$5,$6)`,
          [reference,remark,delayReason,authorLogin,authorName,dailyDelayedReason]);
      }
      if(dailyDelayedReason)await client.query(`UPDATE maintenance_requests SET delayed_reason=$1 WHERE reference=$2`,[dailyDelayedReason,reference]);
      if(oemResponsibility!==undefined)await client.query(`UPDATE maintenance_requests SET oem_responsibility=$1 WHERE reference=$2`,[oemResponsibility,reference]);
      return {eligible,updatedToday};
    });
    try{
    const {rows:userRows}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
    const recipients=[String(eligible.rows[0].requester_login||'').trim().toLowerCase()];
    for(const row of userRows){const user=row.record_data||{};const login=String(user.login||'').trim().toLowerCase();if(!login)continue;
      const profile=resolveMobileAccess({user});const siteMatches=reportScopeIncludesSite(userSiteScope(user),eligible.rows[0].site);
      if(profile.sessionRole==='super'&&profile.permissions.adminLevel==='Admin')recipients.push(login);
      if(profile.sessionRole==='super'&&profile.permissions.adminLevel==='Manager'&&profile.permissions.managerRoles.some((role)=>['Maintenance Manager','Production Manager'].includes(role))&&userManagesSite(user,eligible.rows[0].site))recipients.push(login);
    }
    await addTicketNotificationsBestEffort(pool,recipients,reference,`${authorName} ${updatedToday?'updated today’s':'added a'} daily maintenance update for ${reference}.`,
      {templateKey:'dailyUpdate',parameters:[authorName,reference],context:{request:eligible.rows[0],remark,delayReason,updatedAt:new Date(),url:workflowRequestLink(reference,publicBaseUrl())}},{whatsapp:true,site:eligible.rows[0].site});
    }catch(error){
      console.error(`Request ${reference} daily update was saved, but its notification recipients could not be resolved.`,error);
    }
    const {rows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    res.status(updatedToday?200:201).json((await attachDailyRemarks(rows))[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

app.patch('/api/requests/:reference/arrival-flag',requireSession,requireArrivalFlagPermission,async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const remark=typeof req.body?.remark==='string'?req.body.remark.trim():'';
    if(!remark||remark.length>2000)return res.status(400).json({error:'Enter a remark explaining the vehicle arrival delay (1 to 2,000 characters).'});
    const {rows:currentRows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    const current=currentRows[0];
    if(!current)return res.status(404).json({error:'This maintenance request no longer exists.'});
    if(req.session.role==='normal'){
      const user=await currentUserRecord(req.session);
      const assignedScope=userSiteScope(user);
      if(!reportScopeIncludesSite(assignedScope,current.site))
        return res.status(403).json({error:'This vehicle is outside your assigned maintenance location.'});
    }else if(maintenanceManagerSession(req.session)&&!userManagesSite(await currentUserRecord(req.session),current.site)){
      return res.status(403).json({error:'This vehicle is outside your assigned sites.'});
    }
    if(current.arrivalFlaggedAt&&String(current.arrivalFlagRemark||'').trim())return res.json((await attachDailyRemarks(currentRows))[0]);
    const {rows}=await pool.query(`UPDATE maintenance_requests
      SET arrival_flagged_at=COALESCE(arrival_flagged_at,NOW()),arrival_flagged_by=CASE WHEN arrival_flagged_at IS NULL THEN $1 ELSE arrival_flagged_by END,arrival_flag_remark=$2
      WHERE reference=$3 AND ${arrivalDelaySql}
        AND status NOT IN ('Closed','Idle','Ideal') AND verified_at IS NULL
        AND length(btrim(arrival_flag_remark,E' \\t\\n\\r'))=0 AND site=$4
      RETURNING ${requestProjection}`,[req.session.name||'Maintenance User',remark,reference,current.site]);
    if(!rows.length)return res.status(409).json({error:'A red flag can be raised only for an active, unverified request whose vehicle is overdue or arrived more than one hour late.'});
    req.audit={eventType:'Workflow',module:'Maintenance Requests',action:current.arrivalFlaggedAt?'Complete arrival red flag reason':'Red flag vehicle arrival',targetType:'Maintenance request',targetReference:reference,reason:remark,changedFields:[{field:'arrivalFlaggedAt',before:current.arrivalFlaggedAt||'',after:rows[0].arrivalFlaggedAt},{field:'arrivalFlaggedBy',before:current.arrivalFlaggedBy||'',after:rows[0].arrivalFlaggedBy},{field:'arrivalFlagRemark',before:current.arrivalFlagRemark||'',after:rows[0].arrivalFlagRemark}]};
    res.json((await attachDailyRemarks(rows))[0]);
  }catch(error){next(error)}
});

async function activeRequestConflict({door='',chassis=''}={},client=pool){
  const normalizedDoor=String(door||'').trim();
  const normalizedChassis=String(chassis||'').trim();
  if(!normalizedDoor&&!normalizedChassis)return null;
  const {rows}=await client.query(`SELECT reference AS ref,door_number AS door,chassis_number AS chassis,site,complaint,issues,status,
      vehicle_idle AS "vehicleIdle",ideal_requested_at AS "idealRequestedAt",ideal_approved_at AS "idealApprovedAt",
      owner_name AS owner,
      to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "createdAt",
      to_char(closed_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "closedAt",
      to_char(verified_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "verifiedAt"
    FROM maintenance_requests
    WHERE archived_at IS NULL AND (
      ($1<>'' AND lower(trim(door_number))=lower(trim($1))) OR
      ($2<>'' AND lower(trim(chassis_number))=lower(trim($2)))
    ) ORDER BY created_at DESC`,[normalizedDoor,normalizedChassis]);
  // A request hidden from every operational view must not silently block a
  // replacement. Closure/verification timestamps also outrank stale status text.
  return rows.find(isIdleVehicleRequest)||requestsVisibleGlobally(rows).find(isActiveMaintenanceRequest)||null;
}

async function createRequestWithVehicleLock({door='',chassis='',existingReference='',existingReason=''},write){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    // Match the existing case-insensitive door OR chassis conflict policy.
    // Stable ordering prevents overlapping vehicle identities from deadlocking.
    const keys=[['door',door],['chassis',chassis]]
      .map(([field,value])=>[field,String(value||'').trim().toLowerCase()])
      .filter(([,value])=>value).map(([field,value])=>`bdms-request:${field}:${value}`).sort();
    for(const key of keys)await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    const duplicate=await activeRequestConflict({door,chassis},client);
    if(duplicate && isIdleVehicleRequest(duplicate))throw Object.assign(new Error(activeRequestConflictMessage(duplicate,door)),{status:409,duplicate:true,idleApprovalPending:true,existingReference:duplicate.ref});
    if(duplicate && !(existingReference===duplicate.ref && ['same','different'].includes(existingReason)))throw Object.assign(new Error(activeRequestConflictMessage(duplicate,door)),{status:409,duplicate:true,existingReference:duplicate.ref});
    const result=await write(client,duplicate);
    await client.query('COMMIT');
    return result;
  }catch(error){await client.query('ROLLBACK');throw error}
  finally{client.release()}
}

app.get('/api/requests/conflict',requireSession,requirePermission('createRequests'),async(req,res,next)=>{
  try{
    const door=String(req.query.door||'').trim(),chassis=String(req.query.chassis||'').trim();
    if(!door&&!chassis)return res.status(400).json({error:'Select a door number before checking active requests.'});
    const conflict=await activeRequestConflict({door,chassis});
    if(!conflict)return res.json({duplicate:false});
    res.json({duplicate:true,idleApprovalPending:isIdleVehicleRequest(conflict),existingReference:conflict.ref,status:conflict.status,door:conflict.door,complaint:conflict.complaint,issues:conflict.issues,message:activeRequestConflictMessage(conflict,door)});
  }catch(error){next(error)}
});

app.get('/api/request-shifts',requireSession,async(req,res,next)=>{
  try{
    const user=await currentUserRecord(req.session);
    const scope=dashboardEquipmentScope(req.session,user);
    const {rows}=await pool.query("SELECT record_data FROM master_records WHERE master_name='Shift Master' ORDER BY created_at ASC");
    res.json(rows.map(row=>row.record_data).filter(row=>!scope.restrictToScope||reportScopeIncludesSite({sites:scope.allowedSites},row.site)));
  }catch(error){next(error)}
});

app.post('/api/requests',requireSession,requirePermission('createRequests'),async(req,res,next)=>{
  try{
    const {ref,equipment='',equipmentGroup='',door,reg='',chassis='',driverName='',driverNameSource='',site='Not assigned',category='Maintenance request',complaint,complaintAudio='',complaintLanguage='',start,meterType=''}=req.body||{};
    const storedSite=displaySiteName(site)||'Not assigned';
    const storedComplaintLanguage=(String(complaintLanguage).trim().toLowerCase().match(/^(en|hi|mr|bn|or|te|gu|pa|ta|kn)(-|$)/i)||[])[1]||'';
    const normalizedMeterType=String(meterType).trim().toUpperCase();
    if(!ref||!door||!complaint)return res.status(400).json({error:'Reference, door number and complaint are required.'});
    if(!validRequestAudioDataUrl(complaintAudio))return res.status(400).json({error:'Complaint audio must be a supported recording up to 3 MB.'});
    const complaintMedia=req.body?.complaintMedia??[];
    if(req.body?.complaintMedia!==undefined&&!validComplaintMedia(complaintMedia))return res.status(400).json({error:'Attach at most one photo and one video, in supported formats, up to 5 MB each.'});
    if(!['KMR','HMR'].includes(normalizedMeterType))return res.status(400).json({error:'Choose a valid KMR/HMR meter type.'});
    const requester=await currentUserRecord(req.session);
    if(req.session.role==='super'&&req.session.permissions?.adminLevel==='Manager'){
      if(!resolveMobileAccess({user:requester}).permissions.createRequests)return res.status(403).json({error:'Create request privilege is not enabled for this manager.'});
      if(!userManagesSite(requester,storedSite))return res.status(403).json({error:'Create maintenance requests only for your assigned sites.'});
    }
    if(req.session.role==='normal'){
      const assignedScope=userSiteScope(requester);
      if(!reportScopeIncludesSite(assignedScope,storedSite))return res.status(403).json({error:'Create maintenance requests only for your assigned location.'});
    }
    const startedAt=String(start||'').trim()?parseRequestTimelineTimestamp(start):new Date();
    validateRequestTimelineChange({}, {start:startedAt||String(start)}, {userEntered:['start']});
    const superior=String(requester.superior||'').trim().slice(0,200);
    const storedDriverName=String(driverName).trim().slice(0,200);
    const storedDriverSource=storedDriverName?(String(driverNameSource).trim().slice(0,200)||'Manual'):'';
    const {rows}=await createRequestWithVehicleLock({door,chassis,existingReference:req.body?.existingReference,existingReason:req.body?.existingReason},async(client,duplicate)=>{
    if(duplicate && displaySiteName(duplicate.site)!==storedSite)throw Object.assign(new Error('The existing request belongs to a different location.'),{status:403});
    const shiftRows=await client.query("SELECT record_data FROM master_records WHERE master_name='Shift Master' ORDER BY created_at ASC");
    const requestShift=requestShiftLabel({start:startedAt,site:storedSite},shiftRows.rows.map(row=>row.record_data));
    const result=await client.query(`INSERT INTO maintenance_requests
      (reference,equipment_name,equipment_group,door_number,registration_number,chassis_number,driver_name,driver_name_source,superior_name,site,category,complaint,complaint_audio,complaint_language,started_at,acceptance_required,status,owner_name,requester_login,requester_role,meter_type,opening_meter_reading,opening_meter_file,opening_meter_file_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$22,$14,TRUE,'Open',$15,$16,$17,$18,$19,$20,$21)
      RETURNING ${requestProjection}`,
      [ref,equipment,String(equipmentGroup).trim().slice(0,200),door,reg,chassis,storedDriverName,storedDriverSource,String(superior).trim().slice(0,200),storedSite,category,complaint,complaintAudio,startedAt,req.session.name||'Mobile User',String(req.session.login||'').trim().toLowerCase(),String(req.session.assignedRole||'').trim(),normalizedMeterType,'','','',storedComplaintLanguage]);
    await client.query('UPDATE maintenance_requests SET request_shift=$2 WHERE reference=$1',[ref,requestShift]);
    result.rows[0].requestShift=requestShift;
    if(complaintMedia.length){
      await client.query('UPDATE maintenance_requests SET complaint_media=$2::jsonb WHERE reference=$1',[ref,JSON.stringify(complaintMedia)]);
      result.rows[0].complaintMediaAvailable=true;
    }
    if(duplicate){
      const linked=await client.query('SELECT reference,linked_request_references FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE',[duplicate.ref]);
      const references=[...new Set([duplicate.ref,...(linked.rows[0]?.linked_request_references||[]),ref])];
      await client.query(`UPDATE maintenance_requests SET linked_request_references=(SELECT COALESCE(jsonb_agg(item),'[]'::jsonb) FROM jsonb_array_elements_text($1::jsonb) item WHERE item<>reference) WHERE archived_at IS NULL AND reference=ANY($2::text[])`,[JSON.stringify(references),references]);
      result.rows[0].linkedRequestReferences=references.filter(value=>value!==ref);
    }
    await recordRequestTimeline(client,req,ref,{}, {events:['start'],sources:{start:String(start||'').trim()?'user':'system'}});
    return result;
    });
    // Acknowledge the committed request before reports or external delivery.
    // Polling can already see it while those follow-up operations are running.
    res.status(201).json(rows[0]);
    setImmediate(async()=>{
      try{
        await sendRequestEventReports('opened',rows[0]);
        const recipients=await requestStakeholderLogins(pool,{site:rows[0].site,requesterLogin:rows[0].requesterLogin});
        const whatsappRecipients=await requestWorkflowWhatsAppLogins(pool,{eventType:'opened',site:rows[0].site});
        const equipmentDetails=requestEquipmentNotificationDetails(rows[0]);
        const openedAt=requestNotificationTime(startedAt);
        const openedBy=req.session.name||'Production User';
        await addTicketNotificationsBestEffort(pool,recipients,rows[0].ref,`Request ${rows[0].ref} opened for ${equipmentDetails}. Breakdown: ${rows[0].category}. Date & time: ${openedAt}. Location: ${rows[0].site}. User: ${openedBy}.`,
          {templateKey:'requestOpened',parameters:[rows[0].ref,rows[0].site,rows[0].equipmentGroup||rows[0].equipment||'Not available',rows[0].door||'Not available',rows[0].category,openedBy,openedAt,rows[0].expectedCompletionAt||'Not set',workflowRequestLink(rows[0].ref,publicBaseUrl())],context:{request:rows[0]}},
          {whatsapp:true,whatsappRecipients,workflowType:'opened',site:rows[0].site});
      }catch(error){console.error(`Request ${rows[0].ref} saved, but opening notifications could not be completed.`,error.message)}
    });
  }catch(error){
    if(error.duplicate)return res.status(409).json({duplicate:true,idleApprovalPending:Boolean(error.idleApprovalPending),existingReference:error.existingReference,error:error.message});
    if(error.code==='23505'&&error.constraint==='maintenance_requests_reference_key')return res.status(409).json({code:'REQUEST_REFERENCE_CONFLICT',error:'This request reference already exists. Refresh the request form and try again.'});
    maintenanceWriteFailure(error,res,next);
  }
});


// Narrow manager action; the existing edit/daily-update permission and locks stay unchanged.
function registerReopenBreakdownRoute(){
app.patch('/api/requests/:reference/reopen-breakdown',requireSession,async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim(),reason=String(req.body?.reason||'').trim();
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization||!canReopenBreakdown(authorization.session))return res.status(403).json({error:'Only Maintenance Managers and Project Managers can reopen a breakdown.'});
    const identity=(await pool.query('SELECT door_number AS door,chassis_number AS chassis,site FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1',[reference])).rows[0];
    if(!identity)return res.status(404).json({error:'Request not found.'});
    if(!userManagesSite(authorization.user,identity.site))return res.status(403).json({error:'This vehicle is outside your assigned sites.'});
    if(!identity.door&&!identity.chassis)return res.status(409).json({error:'Vehicle identity is missing. Additional review is required.'});
    const result=await createRequestWithVehicleLock(identity,async(client)=>{
      const before=(await client.query(`SELECT ${requestProjection},${requestTimelineProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE`,[reference])).rows[0];
      if(!before)throw Object.assign(new Error('Request no longer exists.'),{status:409});
      const current=await currentDashboardAuthorization(req.session,client);
      if(!current||!canReopenBreakdown(current.session)||!userManagesSite(current.user,before.site))throw Object.assign(new Error('This action is outside your manager permissions or assigned sites.'),{status:403});
      if(before.door!==identity.door||before.chassis!==identity.chassis)throw Object.assign(new Error('Vehicle identity changed. Refresh and try again.'),{status:409});
      const error=reopenBreakdownError(before,reason);
      if(error)throw Object.assign(new Error(error),{status:409});
      const newer=await client.query(`SELECT reference FROM maintenance_requests WHERE archived_at IS NULL AND reference<>$1 AND created_at >= (SELECT created_at FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1)
        AND (($2<>'' AND lower(trim(door_number))=lower(trim($2))) OR ($3<>'' AND lower(trim(chassis_number))=lower(trim($3)))) LIMIT 1`,[reference,identity.door||'',identity.chassis||'']);
      if(newer.rowCount)throw Object.assign(new Error('A newer request exists for this vehicle. Additional review is required.'),{status:409});
      await client.query(`UPDATE maintenance_requests SET workflow_history=workflow_history || jsonb_build_array(${requestHistorySnapshotSql} || jsonb_build_object('time',NOW(),'action','Reopen breakdown','reason',$2::text,'actor',$3::text)) WHERE reference=$1`,[reference,reason,req.session.login]);
      const updated=await client.query(`UPDATE maintenance_requests SET status=CASE WHEN in_progress_at IS NOT NULL THEN 'In progress' ELSE 'Accepted' END,
        closed_at=NULL,closed_by=''
        WHERE reference=$1 RETURNING ${requestProjection}`,[reference]);
      await recordRequestTimeline(client,req,reference,before,{events:['closedAt'],reason,sources:{closedAt:'user'}});
      await client.query(`INSERT INTO audit_events(event_type,outcome,actor_login,actor_name,actor_role,module,action,target_type,target_reference,reason,changed_fields)
        VALUES('Workflow correction','Success',$1,$2,$6,'Maintenance Requests','Reopen breakdown','Maintenance request',$3,$4,$5::jsonb)`,[req.session.login,req.session.name||'',reference,reason,JSON.stringify([{field:'Status',before:before.status,after:updated.rows[0].status}]),managerRoleSelection(current.session.permissions.managerRoles?.length?current.session.permissions.managerRoles:current.session.permissions.managerRole).join(', ')]);
      return updated;
    });
    res.json(result.rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

}

function registerBreakdownResponsibilityRoute(){
app.patch('/api/requests/:reference/breakdown-responsibility',requireSession,async(req,res,next)=>{
  try{
    if(!canEditBreakdownResponsibility(req.session))return res.status(403).json({error:'Only Maintenance Managers and Project Managers can change saved breakdown responsibility.'});
    if(!['OEM','NON OEM'].includes(req.body?.oemResponsibility))return res.status(400).json({error:'Choose OEM or NON OEM.'});
    const reference=String(req.params.reference||'').trim();
    const {rows}=await withMaintenanceArrivalGuard(req,reference,async(client,before)=>{
      if(!userManagesSite(await currentUserRecord(req.session,client),before.site))throw Object.assign(new Error('This vehicle is outside your assigned sites.'),{status:403});
      if(!before.acceptedAt)throw Object.assign(new Error('Accept the vehicle before assigning OEM responsibility.'),{status:400});
      if(req.body.previousResponsibility!==before.oemResponsibility)throw Object.assign(new Error('Breakdown responsibility has changed. Refresh and review before saving.'),{status:409});
      return client.query(`UPDATE maintenance_requests SET oem_responsibility=$1 WHERE reference=$2 RETURNING ${requestProjection}`,[req.body.oemResponsibility,reference]);
    });
    res.json(rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

}

app.patch('/api/requests/:reference',requireSession,requireMaintenanceUpdatePermission('editRequests'),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const {category='Maintenance request',complaint,expectedCompletionAt,meterType='',openingMeterReading='',openingMeterFile='',openingMeterFileName=''}=req.body||{};
    const explicitAcceptance=req.body?.acceptRequest===true;
    const oemResponsibility=req.body?.oemResponsibility;
    if(oemResponsibility!==undefined&&!['OEM','NON OEM'].includes(oemResponsibility))return res.status(400).json({error:'Choose OEM or NON OEM.'});
    const editDelayedReason=approvedDelayedReason(req.body?.delayedReason);
    const normalizedMeterType=String(meterType).trim().toUpperCase();
    let normalizedOpeningMeterReading=String(openingMeterReading).trim();
    const openingMeterReadings=req.body?.openingMeterReadings ?? {};
    if(!validMeterReadings(openingMeterReadings))return res.status(400).json({error:'Enter valid opening HMR and KMR readings.'});
    if(!reference||!complaint)return res.status(400).json({error:'The complaint is required.'});
    if(!String(expectedCompletionAt||'').trim())return res.status(400).json({error:'Enter the expected time for completion.'});
    if(!['KMR','HMR'].includes(normalizedMeterType))return res.status(400).json({error:'Choose a valid KMR/HMR meter type.'});
    // Validate supplied data here; Maintenance User completeness is checked under the row lock.
    if(normalizedOpeningMeterReading&&!validMeterReading(normalizedOpeningMeterReading))return res.status(400).json({error:`Enter a valid opening ${normalizedMeterType} reading.`});
    if(openingMeterFile&&!validMeterEvidenceDataUrl(openingMeterFile))return res.status(400).json({error:`Upload a JPEG, PNG, WebP, or PDF trip card up to 5 MB.`});
    const {rows}=await withMaintenanceArrivalGuard(req,reference,async(client,before)=>{
    const expectedAt=requestExpectedCompletionValue(before.expectedCompletionAt,expectedCompletionAt);
    if(maintenanceMetersRequired(req.session)&&req.body?.openingMeterReading===undefined){
      normalizedOpeningMeterReading=String(openingMeterReadings[normalizedMeterType] ?? before.openingMeterReadings?.[normalizedMeterType] ?? (before.meterType===normalizedMeterType?before.openingMeterReading:'') ?? '').trim();
    }
    requireMaintenanceMeters(req.session,before,{...req.body,openingMeterReadings:{...openingMeterReadings,[normalizedMeterType]:normalizedOpeningMeterReading}},['opening']);
    const accepting=!before.acceptedAt&&(before.acceptanceRequired||explicitAcceptance);
    if(accepting&&!['OEM','NON OEM'].includes(oemResponsibility))throw Object.assign(new Error('Select OEM or NON OEM before accepting the vehicle.'),{status:400});
    if(oemResponsibility!==undefined&&before.oemResponsibility&&before.oemResponsibility!==oemResponsibility&&!canEditBreakdownResponsibility(req.session))throw Object.assign(new Error('Breakdown responsibility is locked and cannot be changed.'),{status:409});
    if(oemResponsibility!==undefined&&(req.body.previousResponsibility!==undefined||(before.oemResponsibility&&before.oemResponsibility!==oemResponsibility))&&req.body.previousResponsibility!==(before.oemResponsibility||''))throw Object.assign(new Error('Breakdown responsibility has changed. Refresh and review before saving.'),{status:409});
    const previousExpectedAt=parseRequestTimelineTimestamp(before.expectedCompletionAt);
    const nextExpectedAt=parseRequestTimelineTimestamp(expectedAt);
    const revisingEtc=Boolean(previousExpectedAt&&nextExpectedAt&&previousExpectedAt.getTime()!==nextExpectedAt.getTime());
    if(revisingEtc&&before.expectedCompletionChangedAt)throw etcChangeLimitError();
    validateRequestTimelineChange(before,{expectedCompletionAt:expectedAt||expectedCompletionAt,...(accepting?{acceptedAt:before.timelineRecordedAt}:{})},{now:before.timelineRecordedAt,userEntered:['expectedCompletionAt']});
    buildRequestTimelineChanges(before,{...before,expectedCompletionAt:expectedAt},{events:['expectedCompletionAt'],reason:req.body?.correctionReason,requireCorrectionReason:['expectedCompletionAt']});
    const result=await client.query(`UPDATE maintenance_requests SET category=$1,complaint=$2,
      complaint_language=CASE WHEN complaint=$2 THEN complaint_language ELSE '' END,
      accepted_at=CASE WHEN accepted_at IS NULL AND (acceptance_required OR $11::boolean) THEN NOW() ELSE accepted_at END,accepted_by=CASE WHEN accepted_at IS NULL AND (acceptance_required OR $11::boolean) THEN $8 ELSE accepted_by END,expected_completion_at=$3::timestamptz,expected_completion_changed_at=CASE WHEN $13::boolean THEN NOW() ELSE expected_completion_changed_at END,meter_type=$4,
      opening_meter_reading=$5,opening_meter_file=CASE WHEN $6<>'' THEN $6 ELSE opening_meter_file END,opening_meter_file_name=CASE WHEN $6<>'' THEN $7 ELSE opening_meter_file_name END,
      opening_meter_readings=opening_meter_readings || $10::jsonb,
      delayed_reason=CASE WHEN $12<>'' THEN $12 ELSE delayed_reason END,
      oem_responsibility=COALESCE($14::text,oem_responsibility)
      WHERE reference=$9 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql}
        AND (NOT $13::boolean OR expected_completion_changed_at IS NULL)
      RETURNING ${requestProjection}`,[category,complaint,expectedAt,normalizedMeterType,normalizedOpeningMeterReading,openingMeterFile,String(openingMeterFileName).trim().slice(0,255),req.session.name||'Maintenance User',reference,JSON.stringify({...openingMeterReadings,[normalizedMeterType]:normalizedOpeningMeterReading}),explicitAcceptance,editDelayedReason,revisingEtc,oemResponsibility??null]);
    if(!result.rows.length&&revisingEtc)throw etcChangeLimitError();
    if(!result.rows.length)throw arrivalRedFlagError();
    return {...result,timelineEvents:[...(accepting?['acceptedAt']:[]),'expectedCompletionAt'],timelineSources:{acceptedAt:'system',expectedCompletionAt:'user'},timelineReason:req.body?.correctionReason||'',timelineRequireReason:['expectedCompletionAt']};
    });
    res.json(rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});


app.patch('/api/requests/:reference/close',requireSession,requirePermission('closeRequests',{role:'Maintenance User'}),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const closingDate=String(req.body?.closingDate||'');
    const closingTime=String(req.body?.closingTime||'');
    const maintenanceWork=String(req.body?.maintenanceWork||'').trim();
    const maintenanceAudio=String(req.body?.maintenanceAudio||'');
    const maintenanceWorkLanguage=(String(req.body?.maintenanceWorkLanguage||'').trim().toLowerCase().match(/^(en|hi|mr|bn|or|te|gu|pa|ta|kn)(-|$)/i)||[])[1]||'';
    const status=String(req.body?.status||'Closed').trim();
    const ideal=req.body?.ideal===true||String(req.body?.ideal||'').toLowerCase()==='true';
    const idleReason=String(req.body?.idleReason||'').trim();
    const delayedReason=String(req.body?.delayedReason||'').trim().slice(0,160);
    const meterType=String(req.body?.meterType||'').trim().toUpperCase();
    const openingMeterReading=String(req.body?.openingMeterReading||'').trim();
    const openingMeterFile=String(req.body?.openingMeterFile||'');
    const openingMeterFileName=String(req.body?.openingMeterFileName||'').trim().slice(0,255);
    const openingMeterReadings=req.body?.openingMeterReadings ?? {};
    const closingMeterReadings=req.body?.closingMeterReadings ?? {};
    const closingMeterReading=String(req.body?.closingMeterReading||'').trim();
    const closingMeterFile=String(req.body?.closingMeterFile||'');
    const closingMeterFileName=String(req.body?.closingMeterFileName||'').trim().slice(0,255);
    const closedAt=parseRequestTimelineTimestamp(`${closingDate}T${closingTime}`);
    if(!closedAt)return res.status(400).json({error:'Enter a valid closing date and 12-hour time with AM/PM.'});
    if(!maintenanceWork)return res.status(400).json({error:'Describe the maintenance work completed.'});
    if(ideal&&!['No driver','No work'].includes(idleReason))return res.status(400).json({error:'Choose an Idle reason: No driver or No work.'});
    if(!validRequestAudioDataUrl(maintenanceAudio))return res.status(400).json({error:'Maintenance audio must be a supported recording up to 3 MB.'});
    if(!ideal&&!REQUEST_CLOSE_STATUSES.includes(status))return res.status(400).json({error:'Choose a valid maintenance status.'});
    const {rows:existingRows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    if(!existingRows.length)return res.status(409).json({error:'This request no longer exists.'});
    if(req.session.role==='normal'){
      const user=await currentUserRecord(req.session);
      const assignedScope=userSiteScope(user);
      if(!reportScopeIncludesSite(assignedScope,existingRows[0].site))return res.status(403).json({error:'This vehicle is outside your assigned maintenance location.'});
    }
    if(!req.body?.targetReferences&&(ideal||status==='Closed')&&existingRows[0].status==='Closed'&&!existingRows[0].verifiedAt&&(!ideal||isIdleVehicleRequest(existingRows[0])))return res.json(existingRows[0]);
    const primaryReference=reference;
    const {rows,delayedClosure}=await withLinkedMaintenanceSelection(req,reference,async(client,before,reference=primaryReference)=>{
    // Each visit keeps its own opening evidence; only the on-road evidence is shared.
    const openingMeterReadings=reference===primaryReference ? (req.body?.openingMeterReadings??{}) : (before.openingMeterReadings||{});
    const openingMeterReading=reference===primaryReference ? String(req.body?.openingMeterReading||'').trim() : '';
    const openingMeterFile=reference===primaryReference ? String(req.body?.openingMeterFile||'') : '';
    const openingMeterFileName=reference===primaryReference ? String(req.body?.openingMeterFileName||'').trim().slice(0,255) : '';
    const delayedReason=reference===primaryReference ? String(req.body?.delayedReason||'').trim().slice(0,160) : '';
    if(before.status==='Running BD')before={...before,firstTripAt:null,verifiedAt:null};
    requireMaintenanceMeters(req.session,before,{...req.body,openingMeterReadings,openingMeterReading},['opening','closing']);
    if(ideal||status==='Closed'){
      validateRequestTimelineChange(before,{closedAt},{now:before.timelineRecordedAt,userEntered:['closedAt']});
      buildRequestTimelineChanges(before,{...before,closedAt},{events:['closedAt'],reason:req.body?.correctionReason,requireCorrectionReason:['closedAt']});
    }
    const {rows:meterRows}=await client.query(`SELECT meter_type,opening_meter_reading,opening_meter_file,expected_completion_at,delayed_reason FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql}`,[reference]);
    if(!meterRows.length)throw arrivalRedFlagError();
    const delayedClosure=(ideal||status==='Closed')&&delayedReasonRequired(meterRows[0].expected_completion_at,closedAt);
    // Closing is never blocked for a missing delayed reason; the reason recorded from the Delayed reason column is kept as is.
    const effectiveDelayedReason=delayedReason||String(meterRows[0].delayed_reason||'').trim();
    if(openingMeterReading&&!validMeterReading(openingMeterReading))throw Object.assign(new Error(`Enter a valid opening ${meterType||meterRows[0].meter_type||'KMR/HMR'} reading.`),{status:400});
    if(openingMeterFile&&!validMeterEvidenceDataUrl(openingMeterFile))throw Object.assign(new Error(`Upload an opening ${meterType||meterRows[0].meter_type||'KMR/HMR'} JPEG, PNG, WebP, or PDF up to 5 MB.`),{status:400});
    if(!validMeterReadings(openingMeterReadings)||!validMeterReadings(closingMeterReadings))throw Object.assign(new Error('Enter valid HMR and KMR readings.'),{status:400});
    if(closingMeterReading&&!validMeterReading(closingMeterReading))throw Object.assign(new Error('Enter a valid closing HMR/KMR reading.'),{status:400});
    validateClosingMeterReadings(before,{meterType,openingMeterReadings,openingMeterReading,closingMeterReadings,closingMeterReading});
    if(closingMeterFile&&!validMeterEvidenceDataUrl(closingMeterFile))throw Object.assign(new Error('Upload a JPEG, PNG, WebP, or PDF trip card up to 5 MB.'),{status:400});
    if(openingMeterReading||openingMeterFile||closingMeterReading||closingMeterFile||Object.keys(openingMeterReadings).length||Object.keys(closingMeterReadings).length){
      const effectiveMeterType=['KMR','HMR'].includes(meterType)?meterType:String(meterRows[0].meter_type||'').trim().toUpperCase();
      if(!['KMR','HMR'].includes(effectiveMeterType))throw Object.assign(new Error('Choose a valid KMR/HMR meter type.'),{status:400});
      await client.query(`UPDATE maintenance_requests SET meter_type=CASE WHEN meter_type='' THEN $1 ELSE meter_type END,
        opening_meter_reading=CASE WHEN $2<>'' THEN $2 ELSE opening_meter_reading END,
        opening_meter_file=CASE WHEN $3<>'' THEN $3 ELSE opening_meter_file END,
        opening_meter_file_name=CASE WHEN $3<>'' THEN $4 ELSE opening_meter_file_name END,
        opening_meter_readings=opening_meter_readings || $6::jsonb,
        closing_meter_readings=closing_meter_readings || $7::jsonb,
        closing_meter_reading=CASE WHEN $8<>'' THEN $8 ELSE closing_meter_reading END,
        closing_meter_file=CASE WHEN $9<>'' THEN $9 ELSE closing_meter_file END,
        closing_meter_file_name=CASE WHEN $9<>'' THEN $10 ELSE closing_meter_file_name END
        WHERE reference=$5 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql}`,[effectiveMeterType,openingMeterReading,openingMeterFile,openingMeterFileName,reference,
          JSON.stringify(Object.fromEntries(Object.entries({...openingMeterReadings,...(openingMeterReading?{[effectiveMeterType]:openingMeterReading}:{})}).filter(([,value])=>value!==''))),
          JSON.stringify(Object.fromEntries(Object.entries({...closingMeterReadings,...(closingMeterReading?{[effectiveMeterType]:closingMeterReading}:{})}).filter(([,value])=>value!==''))),
          closingMeterReading,closingMeterFile,closingMeterFileName]);
    }
    const issues=status==='Running BD'||before.issues?.length?resolveRequestIssues(before,req.body?.resolvedIssuesByReference?.[reference] ?? req.body?.resolvedIssues):[];
    if((ideal||status==='Closed')&&before.issues?.length&&hasOutstandingRequestIssues(issues))throw Object.assign(new Error('Resolve every outstanding issue before closing this ticket.'),{status:400});
    if(status==='Running BD'&&!hasOutstandingRequestIssues(issues))throw Object.assign(new Error('All issues are fixed. Use On road — maintenance completed.'),{status:400});
    if(status==='Running BD'||before.issues?.length)await client.query(`UPDATE maintenance_requests SET workflow_history=workflow_history || jsonb_build_array(${requestHistorySnapshotSql} || jsonb_build_object('time',NOW())) WHERE reference=$1`,[reference]);
    const {rows}=ideal
      ? await client.query(`UPDATE maintenance_requests SET closed_at=$7,closed_by=$4,maintenance_work=$1,maintenance_audio=$2,maintenance_work_language=$6,status='Closed',idle_reason=$3,delayed_reason=$8,
          ideal_requested_at=NOW(),ideal_requested_by=$4,ideal_approved_at=NULL,ideal_approved_by='',vehicle_idle=TRUE
          WHERE reference=$5 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql} RETURNING ${requestProjection}`,
          [maintenanceWork,maintenanceAudio,idleReason,req.session.name||'Maintenance User',reference,maintenanceWorkLanguage,closedAt,effectiveDelayedReason])
      : status==='Closed'
        ? await client.query(`UPDATE maintenance_requests SET closed_at=$1,closed_by=$2,maintenance_work=$3,maintenance_audio=$4,maintenance_work_language=$7,delayed_reason=$5,status='Closed'
            WHERE reference=$6 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql} RETURNING ${requestProjection}`,
            [closedAt,req.session.name||'Maintenance User',maintenanceWork,maintenanceAudio,effectiveDelayedReason,reference,maintenanceWorkLanguage])
        : await client.query(`UPDATE maintenance_requests SET closed_at=NULL,closed_by='',maintenance_work=$1,maintenance_audio=$2,maintenance_work_language=$6,status=$3,
            in_progress_at=CASE WHEN status<>'In progress' AND $3='In progress' THEN COALESCE(in_progress_at,NOW()) ELSE in_progress_at END,
            in_progress_by=CASE WHEN status<>'In progress' AND $3='In progress' AND in_progress_at IS NULL THEN $5 ELSE in_progress_by END
            WHERE reference=$4 AND status NOT IN ('Closed','Idle','Ideal') AND (verified_at IS NULL OR status='Running BD') AND ${arrivalFlagReadySql} RETURNING ${requestProjection}`,
            [maintenanceWork,maintenanceAudio,status,reference,req.session.name||req.session.login||'Maintenance User',maintenanceWorkLanguage]);
    if(!rows.length)throw arrivalRedFlagError();
    if(rows.length && (status==='Running BD'||before.issues?.length)){
      const saved=await client.query(`UPDATE maintenance_requests SET issues=$1::jsonb,running_bd_at=CASE WHEN status='Running BD' THEN $2::timestamptz ELSE NULL END,verified_at=NULL,verified_by='',verification_status='',first_trip_at=NULL,first_trip_done=FALSE,first_trip_by='',first_trip_card_image='' WHERE reference=$3 RETURNING ${requestProjection}`,[JSON.stringify(status==='Running BD'||before.issues?.length?issues:[]),closedAt,reference]);
      rows[0]=saved.rows[0];
      await client.query('DELETE FROM production_first_trip_acceptances WHERE request_reference=$1',[reference]);
    }
    const timelineEvents=ideal?['closedAt','idealRequestedAt','idealApprovedAt']:status==='Closed'?['closedAt']:['inProgressAt'];
    return {rows,delayedClosure,timelineEvents,timelineSources:{closedAt:'user',idealRequestedAt:'system',idealApprovedAt:'system',inProgressAt:'system'},timelineReason:ideal||status==='Closed'?req.body?.correctionReason||'':'',timelineRequireReason:ideal||status==='Closed'?['closedAt']:[]};
    });
    for(const savedRow of rows){
    const rows=[savedRow];
    if(ideal){
      try{
      const {rows:userRows}=await pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`);
      const whatsappRecipients=workflowWhatsAppRecipientLogins(userRows,{eventType:'idle',site:rows[0].site,settings:await storedWhatsAppReportSettings()});
      const equipmentDetails=requestEquipmentNotificationDetails(rows[0]);
      const idleAt=requestNotificationTime(new Date());
      await addTicketNotificationsBestEffort(pool,whatsappRecipients,rows[0].ref,`Request ${rows[0].ref} was marked Idle (${rows[0].idleReason}) by ${req.session.name||'Maintenance User'}. Project Manager or Production Manager approval is required to Make On Road.`,
        {templateKey:'requestIdle',parameters:[equipmentDetails,rows[0].site,idleAt,rows[0].idleReason,rows[0].ref,'Project Manager or Production Manager must approve Make On Road',workflowRequestLink(rows[0].ref,publicBaseUrl())],context:{request:rows[0]}},
        {whatsapp:true,whatsappRecipients,workflowType:'idle',site:rows[0].site});
      }catch(error){
        console.error(`Request ${rows[0].ref} was marked Idle, but its notification recipients could not be resolved.`,error);
      }
    }else if(status==='Running BD'){
      try{
        const recipients=await requestStakeholderLogins(pool,{site:rows[0].site,requesterLogin:rows[0].requesterLogin});
        const whatsappRecipients=await requestWorkflowWhatsAppLogins(pool,{eventType:'closed',site:rows[0].site});
        const equipmentDetails=requestEquipmentNotificationDetails(rows[0]);
        const handoffAt=requestNotificationTime(closedAt);
        await addTicketNotificationsBestEffort(pool,recipients,rows[0].ref,`Request ${rows[0].ref} marked Running BD for ${equipmentDetails} at ${rows[0].site} by ${req.session.name||'Maintenance User'} at ${handoffAt}. Maintenance work: ${rows[0].maintenanceWork}. MIS verification is required; the ticket remains open until all issues are fixed. Open request: ${workflowRequestLink(rows[0].ref,publicBaseUrl())}`,null,
          {whatsapp:true,whatsappRecipients,workflowType:'closed',site:rows[0].site});
      }catch(error){
        console.error(`Request ${rows[0].ref} was marked Running BD, but its notification recipients could not be resolved.`,error);
      }
    }else if(status==='Closed'){
      await sendRequestEventReports('closed',rows[0]);
      try{
        const recipients=await requestStakeholderLogins(pool,{site:rows[0].site,requesterLogin:rows[0].requesterLogin});
        const whatsappRecipients=await requestWorkflowWhatsAppLogins(pool,{eventType:'closed',site:rows[0].site});
        const equipmentDetails=requestEquipmentNotificationDetails(rows[0]);
        const closedAtLabel=requestNotificationTime(closedAt);
        const closedBy=req.session.name||'Maintenance User';
        await addTicketNotificationsBestEffort(pool,recipients,rows[0].ref,`Request ${rows[0].ref} closed for ${equipmentDetails}. Breakdown: ${rows[0].category}. Closing date & time: ${closedAtLabel}. Maintenance work: ${rows[0].maintenanceWork}. Closed by: ${closedBy}.`,
          {templateKey:'requestClosed',parameters:[rows[0].ref,equipmentDetails,rows[0].site,closedBy,closedAtLabel,rows[0].hours||'Not available',workflowRequestLink(rows[0].ref,publicBaseUrl())],context:{request:rows[0]}},
          {whatsapp:true,whatsappRecipients,workflowType:'closed',site:rows[0].site});
        await notifyProductionFirstTripPending(rows[0],closedAt,closedBy);
      }catch(error){
        console.error(`Request ${rows[0].ref} was closed, but its notification recipients could not be resolved.`,error);
      }
    }
    }
    res.json(req.body?.targetReferences ? {updatedRequests:rows} : rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

app.patch('/api/requests/:reference/ideal-onroad',requireSession,async(req,res,next)=>{
  try{
    const manager=await currentUserRecord(req.session);
    const designation=flowDesignationForUser(manager,{permissions:req.session.permissions,assignedRole:req.session.assignedRole});
    const canApproveIdle=req.session.role==='super'&&(designation?.key==='projectManager'||req.session.permissions?.adminLevel==='Manager');
    if(!canApproveIdle)return res.status(403).json({error:'Only an assigned manager can approve an Idle request.'});
    const reference=String(req.params.reference||'').trim();
    const eligible=await pool.query(`SELECT site FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 AND (status IN ('Idle','Ideal') OR (status='Closed' AND vehicle_idle=TRUE))`,[reference]);
    if(!eligible.rows.length||!userManagesSite(manager,eligible.rows[0].site))return res.status(409).json({error:'This Idle request is no longer awaiting your approval or is outside your assigned sites.'});
    const {rows}=await withRequestTimelineTransaction(req,reference,async(client,before)=>{
    if(!isIdleVehicleRequest(before)||before.site!==eligible.rows[0].site)throw Object.assign(new Error('This Idle request is no longer awaiting your approval.'),{status:409});
    validateRequestTimelineChange(before,{closedAt:before.closedAt||before.timelineRecordedAt},{now:before.timelineRecordedAt});
    const result=await client.query(`UPDATE maintenance_requests SET status='Closed',closed_at=CASE WHEN status='Closed' THEN closed_at ELSE COALESCE(ideal_requested_at,NOW()) END,closed_by=CASE WHEN status='Closed' OR closed_by<>'' THEN closed_by ELSE $1 END,
      vehicle_idle=FALSE,ideal_approved_at=NOW(),ideal_approved_by=$1 WHERE reference=$2 AND (status IN ('Idle','Ideal') OR (status='Closed' AND vehicle_idle=TRUE)) AND site=$3
      RETURNING ${requestProjection}`,[req.session.name||'Project / Production Manager',reference,eligible.rows[0].site]);
    if(!result.rows.length)throw Object.assign(new Error('This Idle request is no longer awaiting your approval.'),{status:409});
    return {...result,timelineEvents:['closedAt','idealApprovedAt'],timelineSources:{closedAt:'system',idealApprovedAt:'system'}};
    });
    if(!rows.length)return res.status(409).json({error:'This Idle request is no longer awaiting your approval.'});
    await sendRequestEventReports('closed',rows[0]);
    try{
    const recipients=await requestStakeholderLogins(pool,{site:rows[0].site,requesterLogin:rows[0].requesterLogin});
    const whatsappRecipients=await requestWorkflowWhatsAppLogins(pool,{eventType:'closed',site:rows[0].site});
    const approvedAt=requestNotificationTime(new Date());
    const equipmentDetails=requestEquipmentNotificationDetails(rows[0]);
    await addTicketNotificationsBestEffort(pool,recipients,rows[0].ref,`Request ${rows[0].ref} was approved on road and closed at ${approvedAt} by ${req.session.name||'Project / Production Manager'}. It is now awaiting MIS verification.`,
      {templateKey:'requestClosed',parameters:[rows[0].ref,equipmentDetails,rows[0].site,req.session.name||'Project / Production Manager',approvedAt,rows[0].hours||'Not available',workflowRequestLink(rows[0].ref,publicBaseUrl())],context:{request:rows[0]}},
      {whatsapp:true,whatsappRecipients,workflowType:'closed',site:rows[0].site});
    await notifyProductionFirstTripPending(rows[0],new Date(),req.session.name||'Project / Production Manager');
    }catch(error){
      console.error(`Request ${rows[0].ref} was approved on road, but its notification recipients could not be resolved.`,error);
    }
    res.json(rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

app.patch('/api/requests/:reference/idle-cancel',requireSession,async(req,res,next)=>{
  try{
    if(req.session.role!=='super'||req.session.permissions?.adminLevel!=='Manager'||!managerRoleSelection(req.session.permissions?.managerRoles?.length?req.session.permissions.managerRoles:req.session.permissions?.managerRole).includes('Maintenance Manager'))
      return res.status(403).json({error:'Only the assigned Maintenance Manager can cancel an Idle request.'});
    const manager=await currentUserRecord(req.session);
    const reference=String(req.params.reference||'').trim();
    const eligible=await pool.query(`SELECT site FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 AND (status IN ('Idle','Ideal') OR (status='Closed' AND vehicle_idle=TRUE)) AND verified_at IS NULL`,[reference]);
    if(!eligible.rows.length||!userManagesSite(manager,eligible.rows[0].site))return res.status(409).json({error:'This Idle request is no longer awaiting your decision or is outside your assigned sites.'});
    const {rows}=await withRequestTimelineTransaction(req,reference,async(client,before)=>{
    if(!isIdleVehicleRequest(before)||before.verifiedAt||before.site!==eligible.rows[0].site)throw Object.assign(new Error('This Idle request is no longer awaiting your decision.'),{status:409});
    const result=await client.query(`UPDATE maintenance_requests SET status='In progress',idle_reason='',closed_at=NULL,closed_by='',
      vehicle_idle=FALSE,ideal_requested_at=NULL,ideal_requested_by='',ideal_approved_at=NULL,ideal_approved_by='',
      in_progress_at=COALESCE(in_progress_at,NOW()),in_progress_by=CASE WHEN in_progress_at IS NULL THEN $2 ELSE in_progress_by END
      WHERE reference=$1 AND (status IN ('Idle','Ideal') OR (status='Closed' AND vehicle_idle=TRUE)) AND verified_at IS NULL AND site=$3
      RETURNING ${requestProjection}`,[reference,req.session.name||req.session.login||'Maintenance Manager',eligible.rows[0].site]);
    if(!result.rows.length)throw Object.assign(new Error('This Idle request is no longer awaiting your decision.'),{status:409});
    return {...result,timelineEvents:['closedAt','idealRequestedAt','idealApprovedAt','inProgressAt'],timelineSources:{closedAt:'system',idealRequestedAt:'system',idealApprovedAt:'system',inProgressAt:'system'},timelineReason:'Idle status cancelled by Maintenance Manager.'};
    });
    if(!rows.length)return res.status(409).json({error:'This Idle request is no longer awaiting your decision.'});
    try{
    const recipients=await requestStakeholderLogins(pool,{site:rows[0].site,requesterLogin:rows[0].requesterLogin});
    await addTicketNotificationsBestEffort(pool,recipients,rows[0].ref,`Idle status for request ${rows[0].ref} was cancelled by ${req.session.name||'Maintenance Manager'}. The request has returned to active maintenance.`,null,{whatsapp:false});
    }catch(error){
      console.error(`Request ${rows[0].ref} Idle status was cancelled, but its notification recipients could not be resolved.`,error);
    }
    res.json(rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

function administratorSession(session){
  const adminLevel=String(session?.permissions?.adminLevel||'').trim().toLowerCase();
  return session?.role==='super'&&['admin','super admin'].includes(adminLevel);
}

// Removes requests together with everything that hangs off them (daily remarks
// cascade; correction requests and WhatsApp dispatch records are removed here)
// in one transaction. Verified and Idle requests are removed only
// for an Admin. Returns the removed rows (for the Audit Trail) and the skipped
// references with the reason each one was kept.
async function deleteMaintenanceRequests(references,{administrator=false}={}){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=ANY($1::text[]) FOR UPDATE`,[references]);
    const byRef=new Map(rows.map(row=>[row.ref,row]));
    const skipped=[],eligible=[];
    for(const reference of references){
      const blocker=requestDeletionBlocker(byRef.get(reference),{administrator});
      if(blocker)skipped.push({ref:reference,error:blocker});else eligible.push(reference);
    }
    let deleted=[];
    if(eligible.length){
      await client.query(`DELETE FROM request_corrections WHERE request_reference=ANY($1::text[])`,[eligible]);
      await client.query(`DELETE FROM whatsapp_workflow_dispatches WHERE request_reference=ANY($1::text[])`,[eligible]);
      const result=await client.query(`DELETE FROM maintenance_requests WHERE reference=ANY($1::text[]) AND ($2::boolean OR verified_at IS NULL) AND ($2::boolean OR status NOT IN ('Idle','Ideal')) RETURNING reference`,[eligible,administrator]);
      if(result.rowCount!==eligible.length)throw Object.assign(new Error('A request changed while it was being deleted. Refresh and try again.'),{status:409});
      deleted=eligible.map(ref=>byRef.get(ref));
    }
    await client.query('COMMIT');
    return {deleted,skipped};
  }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
  finally{client.release()}
}

app.delete('/api/requests/:reference',requireSession,requirePermission('deleteRequests',{role:'Maintenance User'}),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const outcome=await deleteMaintenanceRequests([reference],{administrator:administratorSession(req.session)});
    if(!outcome.deleted.length)return res.status(409).json({error:outcome.skipped[0]?.error||'The request no longer exists.'});
    req.audit={targetType:'Maintenance request',targetReference:reference,changedFields:requestDeletionSnapshot(outcome.deleted[0])};
    res.status(204).end();
  }catch(error){if(error.status===409)return res.status(409).json({error:error.message});next(error)}
});

// Admin / Super Admin only: remove several requests (for example demo or test
// entries) from every operational stage, including verified history, in one go.
app.post('/api/requests/bulk-delete',requireSession,requireAdministrator,async(req,res,next)=>{
  try{
    const references=normalizeDeletionReferences(req.body?.references);
    if(!references.length)return res.status(400).json({error:'Select at least one request to delete.'});
    const reason=String(req.body?.reason||req.get(AUDIT_REASON_HEADER)||'').trim();
    if(!reason)return res.status(400).json({error:'A deletion reason is required for the Audit Trail.'});
    const outcome=await deleteMaintenanceRequests(references,{administrator:true});
    const deletedRefs=outcome.deleted.map(row=>row.ref);
    req.audit={action:'Delete requests',targetType:'Maintenance request',targetReference:deletedRefs.join(', ')||references.join(', '),reason,
      changedFields:[{field:'Requests deleted',before:'',after:String(deletedRefs.length)},{field:'Requests skipped',before:'',after:String(outcome.skipped.length)},
        ...outcome.deleted.slice(0,50).flatMap(row=>requestDeletionSnapshot(row))]};
    res.json({deleted:deletedRefs,skipped:outcome.skipped});
  }catch(error){if(error.status===409)return res.status(409).json({error:error.message});next(error)}
});

app.patch('/api/requests/:reference/mis-flag',requireSession,requirePermission('verifyRequests',{role:'MIS User'}),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const remark=typeof req.body?.remark==='string'?req.body.remark.trim():'';
    if(!remark||remark.length>2000)return res.status(400).json({error:'Enter a remark describing the issue (1 to 2,000 characters).'});
    const misUser=await currentUserRecord(req.session);
    const misScope=userSiteScope(misUser);
    if(!misScope.sites.length)return res.status(403).json({error:'A location must be assigned before this MIS user can raise a red flag.'});
    const {rows:existingRows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    const existing=existingRows[0];
    if(!existing)return res.status(404).json({error:'This request no longer exists.'});
    if(!reportScopeIncludesSite(misScope,existing.site))return res.status(403).json({error:'This request belongs to a different location.'});
    if(existing.misFlaggedAt)return res.status(409).json({error:'An MIS red flag has already been saved for this request. Its original remark is retained in the MIS Red Flag Report.'});
    if(!['Closed','Running BD'].includes(existing.status)||existing.verifiedAt)return res.status(409).json({error:'Only closed requests awaiting MIS verification can be red flagged.'});
    const {rows}=await pool.query(`UPDATE maintenance_requests
      SET mis_flagged_at=NOW(),mis_flagged_by=$1,mis_flag_remark=$2
      WHERE reference=$3 AND status IN ('Closed','Running BD') AND verified_at IS NULL AND mis_flagged_at IS NULL
        AND site=$4
      RETURNING ${requestProjection}`,[req.session.name||req.session.login||'MIS User',remark,reference,existing.site]);
    if(!rows.length)return res.status(409).json({error:'This request was already flagged, verified, or changed. Refresh to see its latest details.'});
    req.audit={eventType:'Workflow',module:'Maintenance Requests',action:'Raise MIS red flag',targetType:'Maintenance request',targetReference:reference,reason:remark,changedFields:[{field:'misFlaggedAt',before:'',after:rows[0].misFlaggedAt},{field:'misFlaggedBy',before:'',after:rows[0].misFlaggedBy},{field:'misFlagRemark',before:'',after:rows[0].misFlagRemark}]};
    res.json((await attachDailyRemarks(rows))[0]);
  }catch(error){next(error)}
});

app.patch('/api/requests/:reference/production-first-trip',requireSession,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    if(!productionFirstTripSession(req.session))return res.status(403).json({error:'Only Production users or Production Managers can record the first production trip.'});
    const reference=String(req.params.reference||'').trim();
    const firstTripAt=parseRequestTimelineTimestamp(`${req.body?.firstTripDate}T${req.body?.firstTripTime}`);
    const remark=String(req.body?.productionFirstTripRemark||req.body?.remark||'').trim();
    if(!firstTripAt)return res.status(400).json({error:'Enter a valid production first-trip date and 12-hour time with AM/PM.'});
    if(!remark)return res.status(400).json({error:'Enter the production first-trip remark or work-start note.'});
    if(remark.length>1000)return res.status(400).json({error:'Keep the production first-trip remark within 1,000 characters.'});
    const user=await currentUserRecord(req.session,client);
    const scope=req.session.role==='normal'?userSiteScope(user):managerReportScope(user);
    if(!scope.sites?.length)return res.status(403).json({error:'A location must be assigned before recording the production first trip.'});
    await client.query('BEGIN');
    const {rows:requestRows}=await client.query(`SELECT reference,site,status,vehicle_idle,started_at AS start,COALESCE(closed_at,running_bd_at) AS closed_at,verified_at,verification_status,equipment_group,door_number,chassis_number
      FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1 FOR UPDATE`,[reference]);
    const request=requestRows[0];
    if(!request)throw Object.assign(new Error('This request no longer exists.'),{status:404});
    if(!reportScopeIncludesSite(scope,request.site))throw Object.assign(new Error('This request belongs to a different production location.'),{status:403});
    if(!['Closed','Running BD'].includes(String(request.status||'').trim())||!request.closed_at||request.vehicle_idle)throw Object.assign(new Error('Production first trip can be recorded only after the vehicle is released on road and is no longer Idle.'),{status:409});
    const closedAt=request.closed_at instanceof Date?request.closed_at:parseRequestTimelineTimestamp(request.closed_at);
    const closedAtMs=closedAt instanceof Date?closedAt.getTime():Number(closedAt);
    if(!Number.isFinite(closedAtMs))throw Object.assign(new Error('Production first trip can be recorded only after Maintenance makes the vehicle on road.'),{status:409});
    if(!isProductionFirstTripRequired(request))throw Object.assign(new Error(`Production first-trip entry is available only for requests generated on or after ${PRODUCTION_FIRST_TRIP_ROLLOUT_LABEL}.`),{status:409});
    if(closedAt&&firstTripAt.getTime()<closedAt.getTime())throw Object.assign(new Error('Production first-trip time cannot be before the vehicle was made on road.'),{status:400});
    if(firstTripAt.getTime()>Date.now())throw Object.assign(new Error('Production first-trip time cannot be in the future.'),{status:400});
    const actorName=req.session.name||user?.employee||req.session.login||'Production User';
    const actorLogin=String(req.session.login||user?.login||'').trim().toLowerCase();
    const insert=await client.query(`INSERT INTO production_first_trip_acceptances
        (request_reference,site,equipment_group,door_number,chassis_number,maintenance_closed_at,production_first_trip_at,production_first_trip_by,production_first_trip_login,production_first_trip_remark)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (request_reference) DO NOTHING
      RETURNING request_reference`,[
      request.reference,request.site||'',request.equipment_group||'',request.door_number||'',request.chassis_number||'',closedAt,firstTripAt,actorName,actorLogin,remark,
    ]);
    if(!insert.rowCount)throw Object.assign(new Error('Production first trip has already been recorded for this request. Refresh to see the latest entry.'),{status:409});
    const {rows}=await client.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    await client.query('COMMIT');
    const saved=rows[0];
    req.audit={eventType:'Workflow',module:'Maintenance Requests',action:'Record production first trip',targetType:'Maintenance request',targetReference:reference,reason:remark,changedFields:[
      {field:'productionFirstTripAt',before:'',after:saved.productionFirstTripAt||firstTripAt.toISOString()},
      {field:'productionFirstTripBy',before:'',after:saved.productionFirstTripBy||actorName},
      {field:'site',before:'',after:saved.site||request.site||''},
      {field:'door',before:'',after:saved.door||request.door_number||''},
    ]};
    const [withRemarks]=await attachDailyRemarks([saved]);
    res.json(withRemarks);
  }catch(error){
    await client.query('ROLLBACK').catch(()=>{});
    if(error.status)return res.status(error.status).json({error:error.message});
    next(error);
  }finally{client.release()}
});

app.patch('/api/requests/:reference/verify',requireSession,requirePermission('verifyRequests',{role:'MIS User'}),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const firstTripDone=req.body?.firstTripDone===true||String(req.body?.firstTripDone||'').toLowerCase()==='true';
    const firstTripAt=firstTripDone?parseRequestTimelineTimestamp(`${req.body?.firstTripDate}T${req.body?.firstTripTime}`):null;
    const firstTripCardImage=String(req.body?.firstTripCardImage||'');
    const firstTripRemark=String(req.body?.firstTripRemark||'').trim();
    if(firstTripRemark.length>2000)return res.status(400).json({error:'Trip-card update remark must be 2000 characters or fewer.'});
    const closingMeterReading=String(req.body?.closingMeterReading||'').trim();
    const closingMeterReadings=req.body?.closingMeterReadings ?? {};
    if(!validMeterReadings(closingMeterReadings)||Object.values(closingMeterReadings).some((reading)=>!validMeterReading(reading)))return res.status(400).json({error:'Enter valid closing HMR and KMR readings.'});
    if(firstTripDone&&!firstTripAt)return res.status(400).json({error:'Enter a valid first-trip date and 12-hour time with AM/PM.'});
    if(!validTripCardImageDataUrl(firstTripCardImage))return res.status(400).json({error:'Upload a JPEG, PNG, or WebP trip-card image up to 5 MB.'});
    if(!validMeterReading(closingMeterReading))return res.status(400).json({error:'Enter a valid closing KMR/HMR reading.'});
    const misUser=await currentUserRecord(req.session);
    const misScope=userSiteScope(misUser);
    if(!misScope.sites.length)return res.status(403).json({error:'A location must be assigned before this MIS user can verify requests.'});
    const {rows:existingRows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
    if(!existingRows.length)return res.status(409).json({error:'This request no longer exists.'});
    const existing=existingRows[0];
    if(!reportScopeIncludesSite(misScope,existing.site))return res.status(403).json({error:'This request belongs to a different location.'});
    if(!['Closed','Running BD'].includes(existing.status))return res.status(409).json({error:'Only closed requests can be verified.'});
    if(isIdleVehicleRequest(existing))return res.status(409).json({error:'Maintenance is closed, but the vehicle is still Idle. Release it on road before recording its first trip.'});
    // Mobile browsers can retry a slow image upload after the first request has
    // already committed. Return the saved row so that retry is idempotent.
    if(existing.verifiedAt)return res.json(existing);
    if(!firstTripDone)return res.status(400).json({error:'MIS first-trip confirmation is mandatory before completing verification.'});
    const {rows,idempotent}=await withRequestTimelineTransaction(req,reference,async(client,before)=>{
    if(before.site!==existing.site||!['Closed','Running BD'].includes(before.status))throw Object.assign(new Error('This request could not be verified because its status changed. Refresh and try again.'),{status:409});
    if(before.verifiedAt)return {...await client.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]),idempotent:true};
    if(isIdleVehicleRequest(before))throw Object.assign(new Error('Release the Idle vehicle on road before verifying its first trip.'),{status:409});
    if(before.status==='Running BD')before={...before,closedAt:before.runningBdAt};
    validateRequestTimelineChange(before,{firstTripAt,verifiedAt:before.timelineRecordedAt},{now:before.timelineRecordedAt,userEntered:['firstTripAt']});
    buildRequestTimelineChanges(before,{...before,firstTripAt},{events:['firstTripAt'],reason:req.body?.correctionReason,requireCorrectionReason:['firstTripAt']});
    const primaryMeterType=['HMR','KMR'].includes(before.meterType)?before.meterType:'HMR';
    validateClosingMeterReadings(before,{meterType:primaryMeterType,closingMeterReadings,closingMeterReading});
    const result=await client.query(`UPDATE maintenance_requests SET verification_status='Verified',verified_at=NOW(),verified_by=$1,
      first_trip_done=$2,first_trip_at=$3,first_trip_by=$4,first_trip_card_image=$5,first_trip_remark=$10,closing_meter_reading=$6,closing_meter_readings=closing_meter_readings || $9::jsonb WHERE reference=$7 AND status IN ('Closed','Running BD') AND verified_at IS NULL AND site=$8
      RETURNING ${requestProjection}`,[req.session.name||'MIS User',firstTripDone,firstTripAt,firstTripDone?(req.session.name||'MIS User'):'',firstTripCardImage,closingMeterReading,reference,existing.site,JSON.stringify({...closingMeterReadings,[primaryMeterType]:closingMeterReading}),firstTripRemark]);
    if(!result.rows.length)throw Object.assign(new Error('This request could not be verified because its status changed. Refresh and try again.'),{status:409});
    return {...result,timelineEvents:['firstTripAt','verifiedAt'],timelineSources:{firstTripAt:'user',verifiedAt:'system'},timelineReason:req.body?.correctionReason||'',timelineRequireReason:['firstTripAt']};
    });
    if(idempotent)return res.json(rows[0]);
    if(!rows.length){
      const {rows:retryRows}=await pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference]);
      if(retryRows[0]?.verifiedAt&&reportScopeIncludesSite(misScope,retryRows[0].site))return res.json(retryRows[0]);
      return res.status(409).json({error:'This request could not be verified because its status changed. Refresh and try again.'});
    }
    res.json(rows[0]);
    void sendRequestEventReports('verified',rows[0]);
    void (async()=>{
      try{
        const recipients=await requestStakeholderLogins(pool,{site:rows[0].site,requesterLogin:rows[0].requesterLogin});
        const whatsappRecipients=await requestWorkflowWhatsAppLogins(pool,{eventType:'verified',site:rows[0].site});
        const equipmentDetails=requestEquipmentNotificationDetails(rows[0]);
        const verifiedAt=requestNotificationTime(`${rows[0].verifiedAt.replace(' ','T')}+05:30`);
        const verifiedBy=req.session.name||'MIS User';
        const closingMeter=`${rows[0].meterType||'KMR/HMR'} ${rows[0].closingMeterReading||closingMeterReading}`;
        await addTicketNotificationsBestEffort(pool,recipients,rows[0].ref,`Request ${rows[0].ref} was verified by ${req.session.name||'MIS User'}${firstTripDone?' and its first trip was completed':' with its first trip still pending'}.`,
          {templateKey:'requestVerified',parameters:[rows[0].ref,equipmentDetails,rows[0].site,verifiedBy,verifiedAt,closingMeter,workflowRequestLink(rows[0].ref,publicBaseUrl())],context:{request:rows[0]}},
          {whatsapp:true,whatsappRecipients,workflowType:'verified',site:rows[0].site});
      }catch(error){
        console.error(`Request ${rows[0].ref} was verified, but its notification recipients could not be resolved.`,error);
      }
    })();
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

app.get('/api/requests/:reference/trip-card',requireSession,requirePermission('verifyRequests',{role:'MIS User'}),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const misUser=await currentUserRecord(req.session);
    const misScope=userSiteScope(misUser);
    if(!misScope.sites.length)return res.status(403).json({error:'A location must be assigned before this MIS user can view trip cards.'});
    const {rows}=await pool.query(`SELECT site,first_trip_card_image AS image FROM maintenance_requests
      WHERE reference=$1 AND status IN ('Closed','Running BD') AND verified_at IS NOT NULL`,[reference]);
    if(!rows.length)return res.status(404).json({error:'Verified closed request not found.'});
    if(!reportScopeIncludesSite(misScope,rows[0].site))return res.status(403).json({error:'This request belongs to a different location.'});
    if(!validTripCardImageDataUrl(rows[0].image))return res.status(404).json({error:'Trip-card image is not available.'});
    res.json({image:rows[0].image});
  }catch(error){next(error)}
});

app.get('/api/requests/:reference/meter-file',requireSession,async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const stage=req.query.stage==='closing'?'closing':'opening';
    const {rows}=await pool.query(`SELECT requester_login,site,
      CASE WHEN $2='closing' THEN closing_meter_file ELSE opening_meter_file END AS file,
      CASE WHEN $2='closing' THEN closing_meter_file_name ELSE opening_meter_file_name END AS name
      FROM maintenance_requests WHERE archived_at IS NULL AND reference=$1`,[reference,stage]);
    if(!rows.length)return res.status(404).json({error:'Maintenance request not found.'});
    const row=rows[0];
    if(req.session.role==='normal'&&!reportScopeIncludesSite(userSiteScope(await currentUserRecord(req.session)),row.site))
      return res.status(403).json({error:'This request belongs to a different location.'});
    let allowed=req.session.role==='super'||req.session.permissions?.readRequests===true;
    if(req.session.role==='normal'&&req.session.assignedRole==='Maintenance User')allowed=true;
    if(req.session.role==='normal'&&req.session.assignedRole==='Production User')allowed=String(row.requester_login||'').trim().toLowerCase()===String(req.session.login||'').trim().toLowerCase();
    if(req.session.role==='normal'&&req.session.assignedRole==='MIS User'){
      const user=await currentUserRecord(req.session);
      allowed=reportScopeIncludesSite(userSiteScope(user),row.site);
    }
    if(!allowed)return res.status(403).json({error:'You are not authorized to view this meter file.'});
    if(!validMeterEvidenceDataUrl(row.file))return res.status(404).json({error:`${stage==='closing'?'Closing':'Opening'} meter file is not available.`});
    res.json({file:row.file,name:row.name||`${stage}-meter-evidence`});
  }catch(error){next(error)}
});

app.get('/api/reference/repair-types',requireSession,async(req,res,next)=>{
  try{
    const {rows}=await pool.query(`
      SELECT id, record_data->>'repairType' AS repair_type
      FROM master_records
      WHERE master_name=$1
      ORDER BY created_at ASC
    `,['Repair type master']);
    res.json(rows.map((row)=>({id:row.id,repairType:String(row.repair_type||'').trim()})).filter((row)=>row.repairType));
  }catch(error){next(error)}
});

app.get('/api/dashboard/equipment',(req,res,next)=>{
  res.set('Cache-Control','private, no-store, no-cache, must-revalidate');
  res.vary('Authorization');
  next();
},requireSession,async(req,res,next)=>{
  try{
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization)
      return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
    if(!canReadDashboardEquipment(authorization.session))
      return res.status(403).json({error:'Your assigned role is not authorized to view dashboard fleet data.'});
    const scope=dashboardEquipmentScope(authorization.session,authorization.user);
    if(!dashboardEquipmentScopeIsUsable(scope))
      return res.status(409).json({error:'No dashboard site or region is assigned to this account. Contact an administrator.'});
    const revisions=typeof currentDataRevisions==='function'?await currentDataRevisions(['request-feed','master-data']):{};
    const etag=typeof privateVersionEtag==='function'?privateVersionEtag('dashboard-equipment',revisions,{scope,login:authorization.session.login,role:authorization.session.role,assignedRole:authorization.session.assignedRole}):'';
    if(etag&&typeof sendPrivateNotModified==='function'&&sendPrivateNotModified(req,res,etag))return;
    const {rows}=await pool.query(`SELECT id,record_data FROM master_records
      WHERE master_name='Equipment master' ORDER BY created_at ASC`);
    const records=rows.map(({id,record_data})=>({
      id,
      ...(record_data&&typeof record_data==='object'&&!Array.isArray(record_data)?record_data:{}),
    }));
    // Rebuild the midnight opening fleet from shared request history. The
    // account's full site assignment is applied to both snapshots below.
    const countDay=indiaCountDayWindow();
    const {rows:fleetRequests}=await pool.query(`SELECT reference AS ref, equipment_name AS equipment, equipment_group AS "equipmentGroup",
      door_number AS door, registration_number AS reg, chassis_number AS chassis, site, status, vehicle_idle AS "vehicleIdle",owner_name AS owner,
      to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI:SS') AS "createdAt",
      (lower(trim(status)) <> 'closed' OR vehicle_idle=TRUE) AS "currentlyActive",
      started_at < $1 AND ((closed_at IS NULL OR closed_at >= $1) OR (ideal_requested_at < $1 AND (ideal_approved_at IS NULL OR ideal_approved_at >= $1))) AS "openAtMidnight",
      CASE WHEN ideal_requested_at IS NOT NULL AND ideal_requested_at < $1
        AND (ideal_approved_at IS NULL OR ideal_approved_at >= $1) THEN 'Idle'
        WHEN ideal_requested_at IS NULL AND lower(trim(status)) IN ('idle','ideal') THEN 'Idle'
        ELSE 'In progress' END AS "midnightStatus"
      FROM maintenance_requests
      WHERE archived_at IS NULL AND (lower(trim(status)) <> 'closed' OR vehicle_idle=TRUE
        OR (started_at < $1 AND ((closed_at IS NULL OR closed_at >= $1) OR (ideal_requested_at < $1 AND (ideal_approved_at IS NULL OR ideal_approved_at >= $1)))))`,[countDay.openingAt]);
    const {rows:shiftRows}=await pool.query(`SELECT id,record_data FROM master_records
      WHERE master_name='Shift Master' ORDER BY created_at ASC`);
    const shiftRecords=shiftRows.map(({id,record_data})=>({
      id,
      ...(record_data&&typeof record_data==='object'&&!Array.isArray(record_data)?record_data:{}),
    })).filter(row=>!scope.restrictToScope||!Array.isArray(scope.allowedSites)||!scope.allowedSites.length||scope.allowedSites.some(site=>String(site||'').trim().toLowerCase()===String(row.site||'').trim().toLowerCase()));
    const activeFleetRequests=fleetRequests.filter(row=>row.currentlyActive??String(row.status||'').trim().toLowerCase()!=='closed');
    const openingFleetRequests=fleetRequests.filter(row=>row.openAtMidnight).map(row=>({...row,status:row.midnightStatus}));
    const fleetSnapshot=dashboardFleetSnapshot(records,activeFleetRequests);
    const openingFleetSnapshot=dashboardFleetSnapshot(records,openingFleetRequests);
    const scopedFleet=scopeDashboardEquipmentRecords(fleetSnapshot,authorization.session,authorization.user,scope);
    const scopedOpeningFleet=scopeDashboardEquipmentRecords(openingFleetSnapshot,authorization.session,authorization.user,scope);
    const breakdownCountChange=dailyCountChange(
      fleetChartCounts(scopedOpeningFleet).breakdown.total,
      fleetChartCounts(scopedFleet).breakdown.total,
      countDay.day,
    );
    const payload={
      records:scopedFleet,
      scope,
      shiftRecords,
      breakdownCountChange,
      nextCountDayAt:countDay.nextMidnightAt.toISOString(),
    };
    if(typeof sendPrivateJson==='function')return sendPrivateJson(req,res,'dashboard-equipment',payload,{etag});
    return res.json(payload);
  }catch(error){next(error)}
});

app.get('/api/reports/master-data',requireSession,async(req,res,next)=>{
  try{
    res.set('Cache-Control','private, no-store');
    res.vary('Authorization');
    const authorization=await currentDashboardAuthorization(req.session);
    if(!authorization)return res.status(401).json({error:'This user account no longer exists. Please sign in again.'});
    const {session,user}=authorization;
    const allowed=session.role==='normal'
      ? ['Production User','Maintenance User','MIS User'].includes(session.assignedRole)||(session.assignedRole==='General User'&&generalUserCanAccessMenu(session,'Reports'))
      : session.role==='super'&&(accessAllows(session.permissions?.tabAccess,'Reports')||accessAllows(session.permissions?.mobileTabAccess,'Reports'));
    if(!allowed)return res.status(403).json({error:'Your assigned role is not authorized to view reports.'});
    const scope=dashboardEquipmentScope(session,user);
    if(!dashboardEquipmentScopeIsUsable(scope))return res.status(409).json({error:'No report site is assigned to this account. Contact an administrator.'});
    const {rows}=await pool.query(`SELECT id,master_name,record_data FROM master_records WHERE master_name IN ('Equipment master','Vehicle transfers','Shift Master') ORDER BY created_at ASC`);
    const equipment=rows.filter(row=>row.master_name==='Equipment master').map(row=>({id:row.id,...row.record_data}));
    const transfers=rows.filter(row=>row.master_name==='Vehicle transfers').map(row=>({id:row.id,...row.record_data}));
    const shifts=rows.filter(row=>row.master_name==='Shift Master').map(row=>({id:row.id,...row.record_data}));
    const transferRecords=transfers.filter(row=>!scope.restrictToScope||[row.source,row.destination].some(site=>reportScopeIncludesSite({sites:scope.allowedSites},site)));
    const shiftRecords=shifts.filter(row=>!scope.restrictToScope||reportScopeIncludesSite({sites:scope.allowedSites},row.site));
    let equipmentRecords=scopeDashboardEquipmentRecords(equipment,session,user,scope);
    let driverLookupWarning='';
    if(req.query.includeDrivers==='1'){
      if(oracleConfigured){
        try{equipmentRecords=withFleetDriverNames(equipmentRecords,await oracleLatestFleetDrivers());}
        catch(error){
          console.error('Fleet driver lookup failed.',error.message);
          driverLookupWarning='Latest Oracle drivers are temporarily unavailable. Showing saved driver names where available.';
        }
      }else driverLookupWarning='Oracle driver lookup is not configured. Showing saved driver names where available.';
    }
    res.json({equipmentRecords,transferRecords,shiftRecords,driverLookupWarning});
  }catch(error){next(error)}
});

const integrationSecrets=await createIntegrationSecretStore(pool,process.env.MIS_INTEGRATION_KEY_FILE||path.join(process.env.LOCALAPPDATA||process.env.HOME||os.homedir(),process.env.LOCALAPPDATA?'CaliberERP':'data/caliber-mis','integration.key'));
// The release approval buttons are answered through the MIS Telegram webhook (set below).
const telegramCallbacks={handle:null,text:null};
const misTelegram=registerMisTelegram(app,{pool,store:integrationSecrets,requireSession,onCallback:input=>telegramCallbacks.handle?telegramCallbacks.handle(input):null,onText:input=>telegramCallbacks.text?telegramCallbacks.text(input):null,
 sendReleaseApprovalSample:()=>createReleaseApprovalSample({pool,sendButtons:(chatId,text,buttons,options)=>misTelegram.sendButtons(chatId,text,buttons,options)})()});
registerReleaseNotice(app,{pool,sign:data=>integrationSecrets.sign(RELEASE_NOTICE_PURPOSE,data),drain:()=>misTelegram.drain()});
app.get('/api/mis-ticket-sites',requireSession,async(req,res,next)=>{
 try{const scope=await logBookScope(req.session);let sites=scope.sites;if(sites===null){const {rows}=await pool.query("SELECT DISTINCT site FROM mis_log_books WHERE book_date>=$$2026-11-01$$ AND deleted_at IS NULL UNION SELECT record_data->>'site' AS site FROM master_records WHERE master_name='Equipment master'");sites=[...new Set(rows.map(row=>displaySiteName(row.site)).filter(Boolean))];if(!sites.length)sites=['Not assigned'];}res.set('Cache-Control','no-store').json({sites:sites.length?sites.map(displaySiteName):['Not assigned']});}catch(error){next(error)}
});
app.get('/api/mis-admin/status',requireSession,requireMisAdministrator,async(req,res,next)=>{
 try{const {rows}=await activeBookReader(pool).query(`SELECT current_database() AS database,NOW() AS checked_at,(SELECT count(*)::int FROM mis_log_books WHERE book_type='vehicle' AND book_date>=$$2026-11-01$$ AND deleted_at IS NULL) AS vlb,(SELECT count(*)::int FROM mis_log_books WHERE book_type='equipment' AND book_date>=$$2026-11-01$$ AND deleted_at IS NULL) AS elb,(SELECT count(*)::int FROM mis_scan_cards c WHERE ${operationalScanSql('c')}) AS scans`);res.set('Cache-Control','no-store').json({...rows[0],connected:true,hotScanStorage:Boolean(scanImageStorage),scanBackupUrl:'/?page=scan-backup'});}catch(error){next(error)}
});
app.post('/api/mis-admin/backup',requireSession,requireMisAdministrator,async(req,res,next)=>{
 try{const {filePath,...result}=await createStoredBackup({triggerType:'MIS manual backup',actor:req.session});req.audit={eventType:'Administration',module:'MIS Full Backup',action:'Create database recovery backup',targetReference:result.fileName};res.status(201).json(result);}catch(error){next(error)}
});
const groqScanSettings=registerGroqScanSettings(app,{store:integrationSecrets,requireSession,requireAdministrator});
const savedOracleConfig=async()=>await integrationSecrets.read('oracle')||(process.env.NEXUS_ERP_ORACLE_CONFIG?JSON.parse(process.env.NEXUS_ERP_ORACLE_CONFIG):null);
// After every Pulse snapshot: retire aliases Pulse now carries as real doors, suspend aliases a real door now shadows (Telegram to the approver and the MIS managers).
const aliasAlertLogins=async()=>[...new Set([(await readAliasApprover(pool)).login,...await misManagerLogins(pool)])];
registerLmvImport(app,{pool,requireSession,requireAdministrator});
const pulseSignInBridge=createPulseSignInBridge({pool});
// Pulse-II's stored copy of Pulse's breakdown list, read once a minute, so BD hours never wait on Pulse.
// PULSE_BREAKDOWN_MIRROR=off switches it off; BD hours then read Pulse live per user as before.
let pulseBreakdownMirror=null;
const pulseMasterSync=registerPulseMasterSync(app,{pool,stateFile:process.env.PULSE_SYNC_STATE_FILE,credentialStore:integrationSecrets,sharedSignIn:pulseSignInBridge,requireSession,requireAdministrator,onSnapshot:()=>reconcileEquipmentAliases(pool,{telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),notifyLogins:aliasAlertLogins})});
// Equipment master is two-way with Pulse: changes made here reach Pulse after one shared OTP.
registerEquipmentMasterOtp(app,{pool,pulse:pulseMasterSync,sharedSignIn:pulseSignInBridge,requireSuper,
 audit:(req,{action,reference,details})=>{req.audit={eventType:'Master data',module:'Equipment master',action,targetType:'Equipment master',targetReference:reference,details};}});
// Urgent production release: the release workflow asks for an OTP on the owner's Telegram.
const releaseIdentity=createGithubOidcVerifier({audience:'pulse-ii-release',repository:'caliberaitech783-beep/caliber-mis',workflowFile:'main_caliber-mis-783.yml'});
const mergeReleaseIdentity=createGithubOidcVerifier({audience:'pulse-ii-release',repository:'caliberaitech783-beep/caliber-mis',workflowFile:'merge-and-release.yml'});
const releaseApprovalIdentity=async token=>{try{return await releaseIdentity(token);}catch{return mergeReleaseIdentity(token);}};
const releaseAudit=(req,{action,reference,details})=>{req.audit={eventType:'Release',module:'Production release',action,targetType:'Workflow run',targetReference:reference,details};};
const releaseOtp=registerReleaseOtp(app,{pool,
 sendApproval:createReleaseApprovalDelivery({pool,sendButtons:(chatId,text,buttons,options)=>misTelegram.sendButtons(chatId,text,buttons,options)}),
 isApprover:async login=>(await releaseApproverLogins(pool)).includes(String(login||'').toLowerCase()),
 sendOtp:createReleaseOtpDelivery({pool,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),whatsapp:sendReleaseOtp}),
 verifyIdentity:releaseIdentity,audit:releaseAudit,
 // Approve / Reject may also be asked for by "Merge a PR and make it live" (merge-and-release.yml).
 verifyApprovalIdentity:releaseApprovalIdentity});
// Owner, 23 Nov 2026: an employee is created, edited and deleted only in HR Pulse. Every Pulse-II door that
// does so is switched off and opens only when the owner taps Allow on Telegram (shared/employee-master-door.mjs).
const employeeMasterDoor=createEmployeeMasterDoor({pool,sendButtons:(chatId,text,buttons,options)=>misTelegram.sendButtons(chatId,text,buttons,options)});
// A tapped button belongs to a release approval or to the Employee Master door; each knows its own buttons.
// Owner, 27 Nov 2026: trip card batches are approved day by day for every site by Site HR, Office HR, RHR and
// Directors, then locked (shared/attendance-approval.mjs). Approve / Send back on Telegram or from the screen.
const attendanceApproval=createAttendanceApproval({pool,sendButtons:(chatId,text,buttons,options)=>misTelegram.sendButtons(chatId,text,buttons,options),sendText:(chatId,text,options)=>misTelegram.sendText(chatId,text,options),
 // RHR unlock OTP (owner, 27 Nov 2026): Telegram, WhatsApp when Telegram is not connected. approvalOtpDelivery is set below; read when used.
 deliverOtp:request=>approvalOtpDelivery.send(request),
 // A day of a month locked for salary is not unlocked by RHR; finalRoster is set below and read when a request comes.
 salaryLocked:day=>finalRoster.salaryLocked(day)});
// Owner, 12 Dec 2026: a change to MIS batch work goes live only after Mohit Chadda, Dhruv, Stupal or Anoop taps Approve.
// Asked by the pull request check (batch-change-approval.yml, on the pull request's own ref) and by the release.
const batchChangeApproval=registerBatchChangeApproval(app,{pool,
 verifyPrIdentity:createGithubOidcVerifier({audience:'pulse-ii-release',repository:'caliberaitech783-beep/caliber-mis',workflowFile:'batch-change-approval.yml',refPattern:/^refs\/pull\/\d+\/merge$/}),
 verifyReleaseIdentity:releaseIdentity,
 sendButtons:(chatId,text,buttons,options)=>misTelegram.sendButtons(chatId,text,buttons,options),
 // The channel linked to A36 ("OTP OPEN BATCHES"), unless A36 is switched OFF (which stops only this copy).
 channelFor:async()=>await automationOn('batch-change-approval')?(await automationChannelFor(pool,'batch-change-approval'))?.chatId||null:null,
 audit:(req,{action,reference,details})=>{req.audit={eventType:'Release',module:'Batch change approval',action,targetType:'Workflow run',targetReference:reference,details};}});
// A tapped button belongs to a release approval, a batch change approval, the Employee Master door or an attendance day; each knows its own buttons.
telegramCallbacks.handle=async input=>(await releaseOtp.handleTelegramCallback(input))??(await batchChangeApproval.handleTelegramCallback(input))??(await employeeMasterDoor.handleTelegramCallback(input))??attendanceApproval.handleTelegramCallback(input);
// A text after Send back is the reason.
telegramCallbacks.text=input=>attendanceApproval.handleTelegramText(input);
registerAttendanceApproval(app,{approval:attendanceApproval,requireSession,siteAllowed:async(session,site)=>siteAllowed(await logBookScope(session),site),isAdministrator:session=>isMisAdministrator(session)||session?.role==='super'&&['admin','super admin'].includes(String(session?.permissions?.adminLevel||'').trim().toLowerCase())});
attendanceApproval.start();
// Owner, 27 Nov 2026: Pulse-II is the master of trip card attendance. A change HR Pulse makes (present / absent) is asked
// for here, approved with the RHR's OTP and kept here, so both always say the same (shared/hr-attendance-change.mjs).
// logBooks and approvalOtpDelivery are set below; both are read only when a request comes.
// Sanction results (owner, 5 Dec 2026): after a critical OTP passes, its PDF goes to each person on the MIS bot (shared/sanction-results.mjs).
const sanctionResultTelegram=telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)});
async function sendSanctionResultPdf({logins,buffer,filename,caption,eventKey}){const sent=[];for(const login of logins)if(await sanctionResultTelegram.send(login,caption,`${eventKey}:${login}`,{document:{buffer,filename}}))sent.push(login);return sent;}
// Send a PDF on the MIS bot (owner, 5 Dec 2026): Mohit or Manish Chadda pick people and attach a PDF; the same outbox sender.
registerTelegramSendPdf(app,{sender:createTelegramSendPdf({pool,approvers:()=>attendanceApproval.approvers(),sendPdf:sendSanctionResultPdf}),requireSession});
const hrAttendanceChanges=createHrAttendanceChange({pool,approvers:()=>attendanceApproval.approvers(),sendPdf:sendSanctionResultPdf,
 deliverOtp:request=>approvalOtpDelivery.send(request),sendText:(chatId,text,options)=>misTelegram.sendText(chatId,text,options),ensure:()=>logBooks.initialize()});
registerHrAttendanceChange(app,{requireHr:requireHrAttendance(),changes:hrAttendanceChanges});
registerHrCardBatches(app,{pool,guard:requireHrAttendance(),filterSites:sharedLogBookSites(pool)});
// After every production release the workflow reports what it deployed; the owner gets it on Telegram.
registerReleaseReport(app,{verifyIdentity:releaseIdentity,ownerLogins:()=>ownerTelegramLogins(pool),
 telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),audit:releaseAudit});
import {repairDriverHandler} from './server/routes/pulse-repair-drivers.mjs';
app.post('/api/integrations/pulse/repair-drivers',
  createLoginLimiter({limit:240,windowMs:60000,key:req=>req.ip}),repairDriverHandler({pool}));
app.post('/api/integrations/pulse/performance',
  createLoginLimiter({limit:240,windowMs:60000,key:req=>req.ip}),pulsePerformanceHandler({pool}));
// One request asks for its site scope more than once (row security, then the route). Answer the
// later asks from the first read of the user's record instead of reading it again.
const readLogBookScope=async session=>logBookSiteScope(session,await currentUserRecord(session));
const logBookScope=session=>{
  const req=currentRequest();
  if(!req||!session||(req.securitySession||req.session)!==session)return readLogBookScope(session);
  if(req.logBookScopeRead?.session!==session){
    const scope=readLogBookScope(session);
    req.logBookScopeRead={session,scope};
    scope.catch(()=>{if(req.logBookScopeRead?.scope===scope)delete req.logBookScopeRead;});
  }
  return req.logBookScopeRead.scope;
};
// hrCopy is read when a person presses Refresh at a card, by which time the copy from HR Pulse (below) exists.
registerErpEmployees(app,{pool,requireSession,requireAdministrator,getSiteScope:logBookScope,hrCopy:()=>hrEmployeeCopy});
registerEmployeeMasterDoor(app,{door:employeeMasterDoor,requireSession,requireAdministrator});
// C-Dir against HR Pulse: a comparison that changes nothing (shared/cdir-hr-compare.mjs).
registerCdirHrCompare(app,{pool,requireSession,requireAdministrator});
registerEmployeeMaster(app,{pool,requireSession,requireAdministrator,door:employeeMasterDoor});
// HR's all-sites Excel as the Employee Master: preview and apply (shared/hr-employee-master.mjs).
registerHrMasterImport(app,{pool,requireSession,requireAdministrator,door:employeeMasterDoor});
// A Form Master: A Form no., CMLL id and site linked for scanned cards and biometric files (shared/a-form-master.mjs).
registerAFormMaster(app,{pool,requireSession,requireAdministrator});
const scanImageStorage=createScanBlobStorage(scanBlobConfig());
pulseBreakdownMirror=String(process.env.PULSE_BREAKDOWN_MIRROR||'').trim().toLowerCase()==='off'?null:createPulseBreakdownMirror({pool,readFeed:()=>pulseMasterSync.readFullBreakdownFeed(),readFeedRaw:()=>pulseMasterSync.readFullBreakdownFeedRaw(),readChanges:options=>pulseMasterSync.readBreakdownChanges(options)});
// A closed batch is told to HR Pulse for its approval on Telegram (server/services/hr-batch-outbox.mjs). Like the site-move
// outbox it is made further down, with the HR connection; it is read only when a batch is closed or reopened.
let hrBatchOutbox=null;
const logBooks=registerLogBooks(app,{imageStorage:scanImageStorage,pool,requireSession,requireAdministrator,pulseMasterSync,breakdownMirror:pulseBreakdownMirror,getSiteScope:logBookScope,sendDeletionOtp:request=>sendScopedDeletionOtp({pool,...request}),approvalOtp:{pmLogins:vehicleTransferPmLogins,deliver:request=>approvalOtpDelivery.send(request)},tripExceptionOtp:{deliver:request=>tripExceptionOtpDelivery.send(request)},sheetOtpChanges:hrAttendanceChanges,batchEvents:()=>hrBatchOutbox});
// PM approvals by OTP for express site transfers and new equipment raised from a VLB/ELB batch.
// Telegram first, WhatsApp fallback. Pulse is the only Equipment master: vehicle transfers are
// completed in Pulse through its MIS bridge (switch on the Pulse Master Sync page); new assets are
// still refused until Pulse can create them from here.
const approvalOtpDelivery=createOtpDelivery({pool,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),whatsapp:{async send(to,otp){const result=await sendMetaWhatsAppTemplate({to,templateKey:'passwordResetOtp',purpose:'pmApprovalOtp',parameters:[otp]});return Boolean(result?.sent??result?.messageId??result);}}});
const pulseTransferSwitch=createPulseTransferSwitch({pool});
const pulseMasterWriter=createPulseWriter({env:process.env,sharedSignIn:pulseSignInBridge,transferSwitch:pulseTransferSwitch,pool});
// Acceptances Pulse could not take at once (no answer, sign-in) are finished here when Pulse answers.
const transferPulseQueue=createTransferPulseQueue({pool,writer:pulseMasterWriter,
  onCompleted:async({updated})=>{await notifyAcceptedVehicleTransfer(updated);},
  onRefused:async({transfer,error})=>{const recipients=[transfer.pulseRefused?.acceptedLogin,transfer.submittedLogin].filter(Boolean);
    await addTicketNotificationsBestEffort(pool,recipients,transfer.transferNo,`Pulse refused vehicle transfer ${transfer.transferNo} (${transfer.equipment}, ${transfer.source} to ${transfer.destination}): ${error} The vehicle was not moved. Correct it and accept again.`,null,{whatsapp:false});}});
if(process.env.PULSE_TRANSFER_QUEUE!=='0')scheduleBackgroundStart(()=>transferPulseQueue.start(),60000);
app.get('/api/pulse-transfer-write',requireSession,requireAdministrator,async(_req,res,next)=>{try{
  res.set('Cache-Control','no-store').json({...await pulseTransferSwitch.status(),mode:await pulseMasterWriter.transferMode(),waiting:await transferPulseQueue.waiting(),queue:transferPulseQueue.status()});
}catch(error){next(error)}});
app.put('/api/pulse-transfer-write',requireSession,requireAdministrator,async(req,res,next)=>{try{
  if(typeof req.body?.on!=='boolean')return res.status(400).json({error:'Choose ON or OFF.'});
  const before=await pulseTransferSwitch.status();
  const saved=await pulseTransferSwitch.set(req.body.on,req.session.login);
  req.audit={eventType:'Settings',module:'Pulse Master Sync',action:`Send vehicle transfers to Pulse: ${saved.on?'ON':'OFF'}`,targetType:'Setting',targetReference:'pulse_transfer_write',
    changedFields:[{field:'Send vehicle transfers to Pulse',before:before.on?'ON':'OFF',after:saved.on?'ON':'OFF'}]};
  res.json({...saved,mode:await pulseMasterWriter.transferMode(),waiting:await transferPulseQueue.waiting()});
}catch(error){next(error)}});
// Trip Timing exception codes (owner, spec 2026-12-03): Telegram only, no WhatsApp.
const tripExceptionOtpDelivery=createOtpDelivery({pool,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)})});
const expressOtpDeps={pool,requireSession,accessContext:vehicleTransferAccessContext,pmLogins:vehicleTransferPmLogins,deliver:request=>approvalOtpDelivery.send(request),pulseWriter:pulseMasterWriter,ensureSchema:()=>logBooks.initialize()};
// Fetch from Pulse-II with OTP: the one way a worker's site changes (owner, 22 Nov 2026). The OTP goes to the
// Project Manager of the site the worker is leaving, by the same delivery as a vehicle transfer.
// The re-check of saved cards against Employee Master and the one correction run (owner, 22 Nov 2026).
registerCaliberRecheck(app,{pool,requireSession,requireAdministrator,getSiteScope:logBookScope});
// Category transfer (owner, 7 Dec 2026): a machine in the wrong book is moved in the MIS after an OTP. Nothing goes to Pulse.
registerCategoryTransfer(app,{pool,requireSession,getSiteScope:logBookScope,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),
 whatsapp:{async send(to,otp){const result=await sendMetaWhatsAppTemplate({to,templateKey:'passwordResetOtp',purpose:'pmApprovalOtp',parameters:[otp]});return Boolean(result?.sent??result?.messageId??result);}},
 audit:(req,{action,reference,details})=>{req.audit={eventType:'Master data',module:'Machine Roster',action,targetType:'Equipment',targetReference:reference,details};}});
// VTC Master and OD Master (owner, 28 Nov 2026): their days are present in attendance (shared/attendance-masters.mjs).
// The day writer runs even while scheduled jobs are off (production runs with them off, 28 Nov 2026): it only adds the
// arrived days of saved records and skips a day already written, so a running VTC reaches the muster every day.
// requireHr: HR Pulse's VTC Form / VTC approvals put an approved VTC into VTC Master (/api/integrations/hr/vtc).
registerAttendanceMasters(app,{pool,requireSession,requireAdministrator,getSiteScope:logBookScope,timerMs:5*60_000,requireHr:requireHrAttendance()});
// Final Attendance Roster, for salary (owner, 28 Nov 2026): Roster 1 from the trip cards of the days the Directors locked, Roster 2 from
// the biometric punches, the Public Holiday calendar, and a lock only a Director's OTP opens (shared/final-roster.mjs).
// Leave Master, for other staff (owner, 28 Nov 2026): the rule per work type (OB, Coal) and each person's leaves; the roster works out
// which leave days are paid (shared/leave-master.mjs). finalRoster is set on the next line and read when a leave changes.
const leaveMaster=createLeaveMaster({pool,monthPaid:place=>finalRoster.monthPaid(place),approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request)});
registerLeaveMaster(app,{leave:leaveMaster,requireSession,requireAdministrator,getSiteScope:logBookScope});
const finalRoster=createFinalRoster({pool,noPhFor:site=>payLists.forSite(site),sendPdf:sendSanctionResultPdf,leaveFor:place=>leaveMaster.forSite(place),attendanceRead:read=>logBooks.attendanceRead(read),approvers:()=>attendanceApproval.approvers(),ensureApproval:()=>attendanceApproval.ensure(),deliverOtp:request=>approvalOtpDelivery.send(request),
 // A roster whose salary sheet the Director has approved is not unlocked; salaryApproval is set below and read when a request comes.
 salaryApproved:place=>salaryApproval.approvedFor(place),
 // A fix for a locked month waits for the re-run; only a month whose bank file went to the bank is closed to it (salaryBank is made below).
 monthPaid:(place,db)=>salaryBank.paidFor(place,db)});
registerFinalRoster(app,{roster:finalRoster,requireSession,requireAdministrator,getSiteScope:logBookScope});
// Daily mapping of a site's day, Roster 1 and Roster 2 (owner, 12 Dec 2026): locked at once with no issue, a Director's OTP otherwise.
registerDailyMapping(app,{mapping:createDailyMapping({pool,roster:finalRoster,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request)}),requireSession,requireAdministrator,getSiteScope:logBookScope});
// The No-PH list (RHR's OTP) and the Mess exemption list (Mohit Chadda's OTP), site-wise (owner, 4 Dec 2026): shared/pay-lists.mjs.
// The PDF of every list change sanctioned with its OTP goes to Mohit Chadda through the MIS bot (owner, 5 Dec 2026).
const payLists=createPayLists({pool,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request),
 sendPdf:sendSanctionResultPdf});
registerPayLists(app,{lists:payLists,requireSession,requireAdministrator,getSiteScope:logBookScope});
// Salary processing, payroll steps 5 to 8 (owner, 28 Nov 2026): salary master, other income and deductions, the salary sheet from the
// locked roster, saved calculations and the PF / TDS reports, for the site's Office HR, RHR and Directors (shared/salary-calc.mjs).
// Telegram notice at each salary stage (owner, 30 Nov 2026): one summary per person and site, to the person whose turn it is
// (shared/salary-notices.mjs); Automation Centre line A30. Sent from the live server only.
const salaryNoticeTelegram=telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)});
const salaryNotices=createSalaryNotices({pool,approvers:()=>attendanceApproval.approvers(),finance:()=>salaryBank.financeList(),live:isLiveSlot(),
 send:(login,message,eventKey)=>salaryNoticeTelegram.send(login,message,eventKey,{html:true})});
salaryNotices.start();
// Salary setup checks the HR bank connection immediately, before background sync starts.
const hrEmployeeSync=createHrEmployeeSync({pool});
// HR Pulse's loans and salary advances in Salary Processing (owner, 1 Dec 2026): the month's dues come from HR Pulse, and what the
// Director's approval deducted goes back to it through a queue (server/routes/salary-hr-loans.mjs). The recovery queue starts below.
const salaryHrLoans=createSalaryHrLoans({pool,live:isLiveSlot(),hr:{configured:()=>hrEmployeeSync.configured(),loanDues:month=>hrEmployeeSync.loanDues(month),sendLoanRecoveries:body=>hrEmployeeSync.sendLoanRecoveries(body)}});
const salaryHrIncrements=createSalaryHrIncrements({hr:{configured:()=>hrEmployeeSync.configured(),incrementArrears:month=>hrEmployeeSync.incrementArrears(month)}});
// The headcount stop (owner, 30 Dec 2026): a site's salary sheet is saved only once its headcount is passed in HR Pulse.
const salaryHrHeadcount=createSalaryHrHeadcount({hr:{configured:()=>hrEmployeeSync.configured(),salaryReconciliation:month=>hrEmployeeSync.salaryReconciliation(month)}});
const salary=createSalary({pool,roster:finalRoster,hrDetails:()=>hrEmployeeSync.salaryDetails(),approvers:()=>attendanceApproval.approvers(),finance:()=>salaryBank.financeList(),notices:salaryNotices,hrLoans:salaryHrLoans,hrIncrements:salaryHrIncrements,hrHeadcount:salaryHrHeadcount,payLists,hrBanks:hrEmployeeSync.configured()?()=>hrEmployeeSync.approvedBanks():null});
registerSalary(app,{salary,requireSession});
// Finance bank file and release bank file, payroll steps 11 and 13 (owner, 29 Nov 2026): one line per salary to be paid, written at the
// Director's approval and at a release from the hold salary ledger; Finance exports them, matched to what was approved (shared/salary-bank.mjs).
const salaryBank=createSalaryBank({pool,salary,approvers:()=>attendanceApproval.approvers(),loginNames:()=>attendanceApproval.loginNames(),waitingFixes:place=>finalRoster.waitingCount(place)});
registerSalaryBank(app,{bank:salaryBank,requireSession});
// Salary approval, payroll steps 4, 9 and 10 (owner, 28 Nov 2026): RHR reviews and holds, the Director approves, a hold is released
// and an approved sheet opened again only with a Director's OTP (shared/salary-approval.mjs). Step 12, the hold salary ledger, is here too.
const salaryApproval=createSalaryApproval({pool,salary,roster:finalRoster,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request),bank:salaryBank,notices:salaryNotices,hrLoans:salaryHrLoans});
registerSalaryApproval(app,{approval:salaryApproval,requireSession});
// Re-run salary for the month with one OTP (owner, 5 Dec 2026): a locked month re-locked with today's rules and its sheets replaced, site by
// site, after the OTP of Mohit / Manish Chadda; the result PDF to them, Rohit and each site's Office HR and RHR (shared/salary-rerun.mjs).
const salaryRerun=createSalaryRerun({pool,roster:finalRoster,salary,approval:salaryApproval,bank:salaryBank,hrLoans:salaryHrLoans,approvers:()=>attendanceApproval.approvers(),deliverOtp:request=>approvalOtpDelivery.send(request),sendPdf:sendSanctionResultPdf});
registerSalaryRerun(app,{rerun:salaryRerun,requireSession});
// Payroll Dashboard, Sr No wise (owner, 2 Dec 2026): Sr 1 is the salary status of each site, read live. Reads only.
// Its "Waiting with" column is the Salary Tracker's own line of each site (the tracker is made just below).
const payrollDashboard=registerPayrollDashboard(app,{dashboard:createPayrollDashboard({pool,approval:attendanceApproval,roster:finalRoster,salary,tracker:{places:asked=>salaryTracker.places(asked)},attendanceRead:read=>logBooks.attendanceRead(read)}),requireSession});
// HR Pulse › Payroll Management › Salary Hold (owner, 1 Dec 2026): the same holds, from HR Pulse, with the shared key.
registerSalaryHoldHr(app,{approval:salaryApproval,salary});
// HR Pulse › Payroll Management › Final Attendance Roster: the rights and sites of the person's own Pulse-II sign-in.
const misSessionOfHrLogin=misSessionOfLogin({pool,sessionStore,validateSession:(token,session)=>misCredentialClient.validateSession(token,session)});
registerFinalRosterHr(app,{roster:finalRoster,sessionOf:misSessionOfHrLogin,getSiteScope:logBookScope,signInLocationGuard});
// HR Pulse › Payroll Management › Salary Processing and Other Income & Deductions as HR Pulse's own pages (owner, 12 Dec 2026):
// every salary route again under one address, for HR Pulse's server, run as the person's own live Pulse-II sign-in.
registerSalaryProcessingHr(app,{router:express.Router(),sessionOf:misSessionOfHrLogin,register:(router,requireSession)=>{
 registerSalary(router,{salary,requireSession});
 registerSalaryBank(router,{bank:salaryBank,requireSession});
 registerSalaryApproval(router,{approval:salaryApproval,requireSession});
 registerSalaryRerun(router,{rerun:salaryRerun,requireSession});
}});
// HR Pulse keeps its own copy of the roster, salary and other income records in its database (owner, 12 Dec 2026).
registerRosterCopyHr(app,{pool});
// HR Pulse › Dashboard › Working now (owner, 3 Dec 2026): the logins seen in the last 3 minutes, for HR Pulse's server, with the shared key.
registerWorkingNowHr(app,{working:createWorkingNowHr({pool})});
// Salary Tracker (owner, 2 Dec 2026): one read-only line per site across payroll Sr 1 to 13, its people and their problems.
const salaryTracker=createSalaryTracker({pool,approvers:()=>attendanceApproval.approvers(),finance:()=>salaryBank.financeList(),loginNames:()=>attendanceApproval.loginNames(),masterPeek:(people,site)=>salary.masterPeek(people,site)});
registerSalaryTracker(app,{tracker:salaryTracker,requireSession});
// HR Pulse › Dashboard › Payroll as HR Pulse's own page (owner, 14 Dec 2026): the reads of the Payroll Dashboard and of
// the Salary Tracker again under one address, for HR Pulse's server, run as the person's own live Pulse-II sign-in.
registerPayrollDashboardHr(app,{router:express.Router(),sessionOf:misSessionOfHrLogin,register:(router,requireSession)=>{
 registerPayrollDashboard(router,{dashboard:payrollDashboard,requireSession});
 registerSalaryTracker(router,{tracker:salaryTracker,requireSession});
}});
// Two-way with HR Pulse: a site move made here with an OTP is sent to HR Pulse at once (the outbox is made further down, with the HR connection).
let hrSiteMoveOutbox=null;
registerEmployeeSiteMoves(app,{pool,requireSession,requireAdministrator,getSiteScope:logBookScope,pmLogins:vehicleTransferPmLogins,deliver:request=>approvalOtpDelivery.send(request),headLogins:oneDayOtpHeadLogins,afterMove:()=>hrSiteMoveOutbox?.flush()});
registerVehicleTransferExpress(app,{...expressOtpDeps,auditEvent:(req,{action,reference,details})=>{req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action,targetType:'Vehicle transfer',targetReference:reference,changedFields:details?.changedFields||[],details};},
  notify:async(client,transfer)=>{const recipients=await vehicleTransferPmLogins(client,transfer.destination);await addTicketNotificationsBestEffort(client,recipients,transfer.transferNo,`Express transfer ${transfer.transferNo}: ${transfer.equipment} joined ${transfer.destination} from ${transfer.source} with source-site PM OTP approval.`,null,{whatsapp:false});}});
// Temporary Transfer master (owner, 18 Dec 2026): a machine lent to another site from one date to another, approved by the lending site's PM by OTP.
registerTemporaryTransfers(app,{pool,requireSession,accessContext:vehicleTransferAccessContext,pmLogins:vehicleTransferPmLogins,deliver:request=>approvalOtpDelivery.send(request),siteOptions:client=>vehicleTransferSiteOptions(client),siteScope:session=>logBookScope(session),pulseMasterSync,
  auditEvent:(req,{action,reference,details})=>{req.audit={eventType:'Vehicle transfer',module:'Vehicle transfers',action,targetType:'Temporary transfer',targetReference:reference,changedFields:[],details};}});
// Written-machine aliases (card "L21" = Pulse DEMO21-00179) learned once in scan review and applied to every later card.
registerEquipmentAliases(app,{pool,protect:requireSession,requireAdministrator,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),pmLogins:vehicleTransferPmLogins,deliver:request=>approvalOtpDelivery.send(request),audit:(req,{action,reference,details})=>{req.audit={eventType:'Master data',module:'Equipment master',action,targetType:'Equipment alias',targetReference:reference,changedFields:[],details};}});
registerEquipmentCreateExpress(app,{...expressOtpDeps,auditEvent:(req,{action,reference,details})=>{req.audit={eventType:'Master data',module:'Equipment master',action,targetType:'Equipment',targetReference:reference,changedFields:[],details};}});
// Late VLB batch alerts: Telegram to the site Project Managers and the production head when a
// shift's batch is not created, or still open, hours after the shift ended (MIS admin settings).
const vlbBatchAlerts=createVlbBatchAlertWorker({pool,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),pmLogins:vehicleTransferPmLogins,ensureSchema:()=>logBooks.initialize(),pendingReminder:remindPendingPulse});
registerVlbBatchAlertSettings(app,{pool,requireSession,requireAdministrator:requireMisAdministrator,worker:vlbBatchAlerts});
// Express changes approved by OTP that still have to be applied in Pulse by hand (Pulse Master Sync page).
registerPulsePending(app,{pool,requireSession,requireAdministrator,writer:pulseMasterWriter});
if(process.env.VLB_BATCH_ALERTS!=='0')scheduleBackgroundStart(()=>vlbBatchAlerts.start(),90000);
// Stored locked days for Attendance Batch-wise / Month-wise and the HR feed: every 10 minutes, locked site-days that are
// new or changed since they were stored are stored again (one server at a time). ATTENDANCE_DAY_STORE=0 switches it off.
if(attendanceDayStoreEnabled())logBooks.attendanceDayStore.start();
// Stored closed days for the Operations step reports (owner, 18 Nov 2026): every 5 minutes the newest locked site-days that
// are new, changed or locked again are stored again, and after 04:30 IST every locked day of the last 45 days is checked.
// OPERATIONS_DAY_STORE=0 switches it off (the reports then read every day live).
if(operationsDayStoreEnabled())logBooks.operationsDayStore.start();
// The 4 a.m. run (owner, 3 Dec 2026: "fetch the data every day at 4 a.m."): from 04:00 IST the log book pieces of the last
// 45 days are built, the default 11 days first, and every 10 minutes the changed days of those 11 are built again. One
// server at a time, live slot only. REPORT_PREBUILD=0 switches it off (Trip Timing & Gap and Loading then read live).
if(reportPrebuildEnabled()&&isLiveSlot())logBooks.reportPrebuild.start();
// Equipment list check: Equipment Deployment (Pulse-II) against the Pulse equipment list every six
// hours; a difference raises a pop-up notice and a Telegram message until the lists agree.
const equipmentMismatchWhatsApp={async send(login,message){
 const user=(await pool.query("SELECT record_data FROM master_records WHERE master_name='Users & employees' AND lower(trim(record_data->>'login'))=$1 ORDER BY id DESC LIMIT 1",[login])).rows[0]?.record_data||{};
 const phone=String(user.whatsapp||user.mobile||user.phone||user.contact||'').trim();
 if(!phone)return false;
 await sendMetaWhatsAppText({to:phone,message,purpose:'equipmentMismatch'},{env:await metaWhatsAppRuntimeEnv()});
 return true;
}};
const equipmentMismatch=createEquipmentMismatchWorker({pool,pulse:pulseMasterSync,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),whatsapp:equipmentMismatchWhatsApp,defaultLogins:()=>misManagerLogins(pool),ensureSchema:()=>logBooks.initialize()});
registerEquipmentMismatch(app,{pool,worker:equipmentMismatch,protect:[requireSession,requireAdministrator,async(req,res,next)=>{try{req.logBookScope=await logBookScope(req.session);next()}catch(error){if(error.status)return res.status(error.status).json({error:error.message});next(error)}}]});
// Like the VLB batch alerts, this runs on the live server whatever the scheduled-jobs switch says; the slot key stops a second server repeating a check.
if(process.env.EQUIPMENT_MISMATCH_CHECK!=='0')scheduleBackgroundStart(()=>equipmentMismatch.start(),150000);
// Server drive nearly full (A28, owner 24 Nov 2026): the live server reads the shared 500 GB /home drive every
// 10 minutes and tells the release approvers (the owner's logins and Mr Mohit Chadda) at 400 GB, then every 6 hours.
const driveSpaceTelegram=telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)});
const driveSpaceAlert=createDriveSpaceAlert({pool,live:isLiveSlot(),
 alert:async(message,key)=>{for(const login of await releaseApproverLogins(pool)){try{await driveSpaceTelegram.send(login,message,`${key}:${login}`);}catch{/* the next person is still told */}}}});
scheduleBackgroundStart(()=>driveSpaceAlert.start(),120000);
// Caliber's stock exchange filings (A34, Mr Mohit Chadda 10 Dec 2026): the live server reads NSE's public announcements feed every
// 5 minutes and tells him each new filing of the company once. Nobody reached (Telegram not connected, or the line switched OFF):
// the filing is tried again at the next check while the exchange still lists it.
const exchangeFilingWatch=createExchangeFilingWatch({pool,live:isLiveSlot(),
 alert:async(message,key)=>{let reached=false;for(const login of EXCHANGE_FILING_LOGINS){try{reached=await driveSpaceTelegram.send(login,message,`${key}:${login}`)||reached;}catch{/* the next person is still told */}}
  if(!reached)throw new Error('nobody reached');}});
scheduleBackgroundStart(()=>exchangeFilingWatch.start(),135000);
// December VLB / ELB cards still on Day, Night or 12 Hrs (A31, owner 3 Dec 2026): the live server counts them once, at
// 10:00 IST on 10 Dec 2026, and tells the release approvers. It changes no card.
const shiftRuleReminder=createShiftRuleReminder({pool,live:isLiveSlot(),
 alert:async(message,key)=>{for(const login of await releaseApproverLogins(pool))await driveSpaceTelegram.send(login,message,`${key}:${login}`);}});
scheduleBackgroundStart(()=>shiftRuleReminder.start(),180000);
// Telegram/WhatsApp Automation Centre: every automatic message rule, its channels and its count to date.
const automationCentre=createAutomationCentre({pool,ensureSchema:()=>logBooks.initialize(),context:async()=>{
 const [whatsappSettings,whatsappEnv,misBot,vlbAlerts,deletion]=await Promise.all([storedWhatsAppReportSettings(),metaWhatsAppRuntimeEnv(),integrationSecrets.read('mis-telegram').catch(()=>null),readAlertSettings(pool),
  pool.query('SELECT setting_value FROM app_settings WHERE setting_key=$1',['mis_deletion_whatsapp']).then(result=>result.rows[0]?.setting_value,()=>null)]);
 return {whatsappSettings,whatsappConfigured:metaWhatsAppConfiguration(whatsappEnv).configured,misTelegram:{enabled:Boolean(misBot?.enabled&&misBot?.webhookReady)},
  pulseTelegram:telegramConfiguration(),pulseTelegramPurpose:purpose=>telegramPurposeEnabled(whatsappSettings,purpose),vlbAlerts,vlbAlertsRunning:process.env.VLB_BATCH_ALERTS!=='0',scanBatchReportRunning:scanBatchReportEnabled(),shiftReportRunning:shiftReportEnabled()&&isLiveSlot(),healthReportRunning:healthReportEnabled()&&isLiveSlot(),
  driveSpace:driveSpaceAlert.status(),exchangeFilings:exchangeFilingWatch.status(),shiftRuleReminder:shiftRuleReminder.status(),hrDayWatch:hrDayWatch.last(),salaryNotices:{running:isLiveSlot()},scheduledJobs:scheduledJobsEnabled,emailConfigured:ticketEmailConfiguration().configured,deletionWhatsApp:deletion?.enabled===true};
}});
// Site-wise batch completion report on Telegram to the owner: one message per VLB batch when it is closed (MIS_SCAN_BATCH_REPORT=off stops it).
// The Automation Centre sends a sample of it on request.
const scanBatchReporter=createScanBatchReporter({pool,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)})});
// Speed report on Telegram to the owner at 10:00, 16:00 and 21:00 IST (A25): slow or not, batches closed, the longest batch.
// Stopped on 24 Dec 2026: it starts only when MIS_HEALTH_REPORT is on, and on the live slot only. The live figures are read when a report is made (bulkScanning starts below).
const healthReporter=createHealthReporter({pool,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),live:()=>({
 performance:performanceMonitor.snapshot(),pool:{idle:pool.idleCount,waiting:pool.waitingCount},
 scanning:(()=>{try{return bulkScanning.status();}catch{return null;}})(),
 pulseCopy:pulseBreakdownMirror?pulseBreakdownMirror.status():{enabled:false}})});
// Speed rule alarm: Telegram when one of the five daily actions stays above its limit (server/services/speed-alarm.mjs).
// Stopped on 23 Dec 2026: it starts only when MIS_SPEED_ALARM is on. Its figures still feed the Speed report.
const speedAlarm=createSpeedAlarm({monitor:performanceMonitor,telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),recipients:()=>healthReportLogins(pool)});
app.get('/api/diagnostics/speed-test',requireSession,requireMisAdministrator,async(req,res,next)=>{
 try{
  res.set('Cache-Control','no-store').json({...await healthReporter.preview(),speedRule:speedAlarm.status(),vlbPageSteps:pageStepStats(),readLane:readLane.status(),workPriority:workPriorityQueue?.status(),vlbSideReads:sideReadStatus(),vlbPageReuse:pageReuseStatus(),handoverPartners:handoverPartnerCacheStats(),autoSaveSteps:autoSaveStepStats()});
 }catch(error){next(error);}
});
// Shift wise report summary (A37): the moment a batch is locked, its summary goes to the site's Telegram channel and to the
// people of the site and its region (server/services/shift-report-summary.mjs). Live server only; MIS_SHIFT_REPORT=off stops it.
const shiftReporter=createShiftReporter({pool,readBreakdowns:()=>logBooks.readBreakdownRows('system'),drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)});
const lockDeadline=createLockDeadline({pool,drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)});
registerAutomationCentre(app,{pool,currentUserRecord,requireSession,requireAdministrator:requireMisAdministrator,centre:automationCentre,mismatchWorker:equipmentMismatch,scanBatchReporter,healthReporter,misTelegram,exchangeFilingWatch,shiftReporter,lockDeadline,ownerLogins:()=>ownerTelegramLogins(pool)});
scheduleBackgroundStart(()=>automationCentre.start(),180000);
// Equipment alias OTP rule (EQUIPMENT_ALIAS_OTP): aliases saved on a reviewer's choice alone go back to pending once the rule is on; weekly mapping summary to the approver and the MIS managers.
if(aliasOtpEnabled())scheduleBackgroundStart(()=>demoteUnapprovedAliases(pool).catch(e=>console.error('Alias demotion failed:',e?.message||e)),60000);
if(process.env.VLB_BATCH_ALERTS!=='0')scheduleBackgroundStart(()=>{const tick=()=>sendAliasWeeklySummary(pool,{telegram:telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)}),recipients:aliasAlertLogins}).catch(e=>console.error('Alias weekly summary failed:',e?.message||e));void tick();const timer=setInterval(tick,30*60000);timer.unref?.();},120000);
if(scanBatchReportEnabled())scheduleBackgroundStart(()=>scanBatchReporter.start(),90000);
if(shiftReportEnabled()&&isLiveSlot())scheduleBackgroundStart(()=>shiftReporter.start(),95000);
// A39: the 10-hour lock deadline (marks nothing before 1 January 2027).
if(shiftReportEnabled()&&isLiveSlot())scheduleBackgroundStart(()=>lockDeadline.start(),105000);
if(healthReportEnabled()&&isLiveSlot())scheduleBackgroundStart(()=>healthReporter.start(),100000);
if(speedAlarmEnabled()&&isLiveSlot())scheduleBackgroundStart(()=>speedAlarm.start(),110000);
if(isLiveSlot())speedHistory.start();
// The Speed report: one India day's hourly figures of the five site actions (shared/speed-report.mjs colours them).
app.get('/api/speed-report',requireSession,requireMisAdministrator,async(req,res)=>{
  try{res.set('Cache-Control','no-store').json({date:String(req.query.date),hours:await speedHistory.day(String(req.query.date||'')),recent:workflowTimings.snapshot()});}
  catch(error){res.status(error.status||500).json({error:error.status?error.message:'The speed report could not be read.'});}
});
const pulseTripVerification=registerTripVerification(app,{pool,pulse:pulseMasterSync,requireSession,requireAdministrator,getSiteScope:logBookScope,enabled:false});
const scannerConnectorAuth=registerScannerConnectorAuth(app,{pool,requireSession,requireAdministrator,localEnabled:process.env.LOCAL_SCAN_ENABLED==='true'});
if(scanImageStorage)void scanImageStorage.check().then(()=>{scanBlobReady=true;console.log('Private Hot scan storage ready.')}).catch(error=>{scanBlobReady=false;console.error('Hot scan storage unavailable:',error.message)});
const scanArchiveSettings=scanArchiveConfig();
const scanBackup=registerScanBackup(app,{pool,requireSession,requireAdministrator,imageStorage:scanImageStorage,getSiteScope:logBookScope});
registerClientErrorReports(app,{pool,requireSession,requireAdministrator,serverCommit:()=>deploymentSha});
const bulkScanning=registerBulkCardScanning(app,{alertAdministrators:message=>deliverToTelegramGroup({reportType:'Scan reader',target:'Card reading',message}),trackJob:(name,task)=>withoutRowSecurityRequest(()=>performanceMonitor.trackJob(name,task)),refreshPulseFleet:async actor=>{try{await pulseMasterSync.sync('Equipment master',actor)}catch(error){if(error.status!==403)throw error}},readPulseFleet:(actor,site,options)=>pulseMasterSync.readEquipmentMasters(actor,site,options),readTransferHistory:local=>readEntryTransfers(pool,pulseMasterSync,local,{allowLocalFallback:true}),imageStorage:scanImageStorage,getSiteScope:logBookScope,pool,requireSession,requireAdministrator,getGroqConfig:groqScanSettings.getConfig,readHours:logBooks.readHours,readBreakdownRows:logBooks.readBreakdownRows,localDrafts:process.env.MIS_LOCAL_SCANNER_DATABASE==='true',archiveTarget:scanArchiveSettings?.target||null,archiveSavedBatch:scanArchiveSettings?createLocalCardArchive(scanArchiveSettings.root,{target:scanArchiveSettings.target}):null});
const localScanner=registerLocalDocumentScanning(app,{imageStorage:scanImageStorage,pool,requireSession,requireAdministrator,bulkScanning,enabled:process.env.LOCAL_SCAN_ENABLED==='true',inbox:process.env.LOCAL_SCAN_INBOX,outputRoot:process.env.LOCAL_SCAN_OUTPUT_ROOT});
app.post('/api/master-sync/connections',requireSession,requireAdministrator,async(req,res)=>{req.audit=false;try{
 if(req.body.oracle){const c=req.body.oracle;if(typeof c.user!=='string'||typeof c.password!=='string'||!c.user||!c.password||!/^[-\w.]+:\d+\/[-\w.]+$/.test(c.connectString||''))return res.status(400).json({error:'Enter a valid Oracle user, password and host:port/service.'});const oracle=(await import('oracledb')).default;const connection=await oracle.getConnection({user:c.user,password:c.password,connectString:c.connectString,connectTimeout:15,transportConnectTimeout:10});try{connection.callTimeout=15000;await connection.execute('SELECT 1 FROM DUAL')}finally{await connection.close()}await integrationSecrets.write('oracle',{user:c.user,password:c.password,connectString:c.connectString});}
 if(req.body.pulse)await pulseMasterSync.connect(req.body.pulse);
 res.set('Cache-Control','no-store').json({saved:true,pulseConnected:pulseMasterSync.status().connected,oracleConfigured:Boolean(await savedOracleConfig())});
}catch(e){res.status(400).json({error:e.code?'Connection failed ('+e.code+'). Saved working credentials were retained.':'Connection could not be verified. Check the source account and connectivity.'})}});
const erpMasters=registerErpMasters(app,{pool,config:savedOracleConfig,requireSession,requireAdministrator});
// Employee Master is copied from HR Pulse every minute (owner, 23 Nov 2026; server/services/hr-employee-minute-copy.mjs).
// When it stops, holds a change or cannot copy, the release approvers (the owner's logins and Mr Mohit Chadda) are told on Telegram.
// Working at another site (HR Pulse, owner 8 Dec 2026): the entries in force, read every minute for the card checks and the roster.
const hrDeputationWatch=createHrDeputationWatch({hr:hrEmployeeSync});
scheduleBackgroundStart(()=>hrDeputationWatch.start(),15000);
salaryHrLoans.start();
const hrEmployeeCopyTelegram=telegramOutboxSender(pool,{drain:()=>misTelegram.drain(),inChannel:(channel,person)=>misTelegram.inChannel(channel,person)});
const hrEmployeeCopy=createHrEmployeeMinuteCopy({pool,hr:hrEmployeeSync,live:isLiveSlot(),
 alert:async(message,key)=>{for(const login of await releaseApproverLogins(pool)){try{await hrEmployeeCopyTelegram.send(login,message,`${key}:${login}`);}catch{/* the next person is still told */}}}});
hrSiteMoveOutbox=createHrSiteMoveOutbox({pool,hr:hrEmployeeSync});
hrBatchOutbox=createHrBatchOutbox({pool,hr:hrEmployeeSync});
// HR Pulse's saved trip card days are kept in step with Pulse-II (owner, 28 Nov 2026; server/services/hr-attendance-day-watch.mjs):
// every two minutes the live server tells HR Pulse which site-days changed, and once a night it checks every saved day.
// When the two were not the same, or HR Pulse cannot be told, the release approvers are told on Telegram (A29).
const hrDayWatch=createHrAttendanceDayWatch({pool,hr:hrEmployeeSync,feedDays:range=>logBooks.hrFeedDays(range),ensureBooks:()=>logBooks.initialize(),live:isLiveSlot(),
 alert:async(message,key)=>{for(const login of await releaseApproverLogins(pool)){try{await hrEmployeeCopyTelegram.send(login,message,`${key}:${login}`);}catch{/* the next person is still told */}}}});
const masterSync=registerMasterSync(app,{batchOutbox:hrBatchOutbox,pool,pulse:pulseMasterSync,erp:erpMasters,hr:hrEmployeeSync,copy:hrEmployeeCopy,outbox:hrSiteMoveOutbox,requireSession,requireAdministrator});
app.get('/api/masters',requireSession,async(req,res,next)=>{
  try{
    const requestedMasters=[...new Set(String(req.query?.names||'').split('|').map(value=>value.trim()).filter(Boolean))];
    const superCanView=(master)=>req.session.role==='super'&&(masterAccessAllows(req.session.permissions,master)||masterAccessAllows(req.session.permissions,master,'mobileMasterAccess'));
    const canViewEquipment=superCanView('Equipment master')||req.session.permissions?.viewEquipment===true;
    // The edit and daily-update forms need these lists even when the manager's visible masters omit them.
    const maintenanceManager=maintenanceManagerSession(req.session);
    const canViewRepairTypes=maintenanceManager||superCanView('Repair type master')||req.session.permissions?.viewRepairTypes===true;
    const canViewDelayedReasons=maintenanceManager||superCanView('Delayed Reason')||req.session.permissions?.closeRequests===true||req.session.permissions?.editRequests===true;
    if(!req.session.permissions?.separateMisCredentials&&!['HR User','HR Manager'].includes(req.session.assignedRole)&&!canViewEquipment&&!canViewRepairTypes&&!canViewDelayedReasons)
      return res.status(403).json({error:'Your assigned role is not authorized to view master records.'});
    const managerRecord=(req.session.role==='super'&&req.session.permissions?.adminLevel==='Manager')||req.session.role==='normal'?await currentUserRecord(req.session):null;
    const managerScope=managerRecord?(req.session.role==='normal'?userSiteScope(managerRecord):managerReportScope(managerRecord)):null;
    const revisions=typeof currentDataRevisions==='function'?await currentDataRevisions(['master-data']):{};
    const etag=typeof privateVersionEtag==='function'?privateVersionEtag(`masters:${requestedMasters.slice().sort().join('|')||'all'}`,revisions,{
      managerScope,role:req.session.role,assignedRole:req.session.assignedRole,permissions:req.session.permissions,
    }):'';
    if(etag&&typeof sendPrivateNotModified==='function'&&sendPrivateNotModified(req,res,etag))return;
    const {rows}=requestedMasters.length
      ?await pool.query('SELECT id, master_name, record_data FROM master_records WHERE master_name = ANY($1::text[]) ORDER BY created_at ASC',[requestedMasters])
      :await pool.query('SELECT id, master_name, record_data FROM master_records ORDER BY created_at ASC');
    const grouped={},privilegesByUsername=new Map();
    for(const row of rows){
      if(req.session.role==='super'){
        const maintenanceManagerList=maintenanceManager&&['Repair type master','Delayed Reason'].includes(row.master_name);
        if(!maintenanceManagerList&&!masterAccessAllows(req.session.permissions,row.master_name)&&!masterAccessAllows(req.session.permissions,row.master_name,'mobileMasterAccess'))continue;
      }else{
        if(row.master_name==='Equipment master'&&!canViewEquipment)continue;
        if(row.master_name==='Repair type master'&&!canViewRepairTypes)continue;
        if(row.master_name==='Delayed Reason'&&!canViewDelayedReasons)continue;
        if(['HR User','HR Manager'].includes(req.session.assignedRole)?!isCdirMaster(row.master_name):!['Equipment master','Repair type master','Delayed Reason'].includes(row.master_name))continue;
      }
      const record=row.master_name==='Users & employees'?publicUserRecord(row.record_data):row.record_data;
      if(managerRecord&&row.master_name==='Equipment master'){
        const equipmentSite=canonicalSiteName(record.currentLocation||record.site||record.location||'');
        if(!reportScopeIncludesSite(managerScope,equipmentSite))continue;
      }
      if(row.master_name==='Privilege'){
        const username=String(record.username||'').trim().toLowerCase();
        const existing=username&&privilegesByUsername.get(username);
        if(existing){
          Object.assign(existing,mergePrivilegeRecords(existing,record));
          continue;
        }
        const privilege={id:row.id,...record};
        if(username)privilegesByUsername.set(username,privilege);
        (grouped[row.master_name]??=[]).push(privilege);
        continue;
      }
      (grouped[row.master_name]??=[]).push({id:row.id,...record});
    }
    if(typeof sendPrivateJson==='function')return sendPrivateJson(req,res,`masters:${requestedMasters.slice().sort().join('|')||'all'}`,grouped,{etag});
    res.json(grouped);
  }catch(error){next(error)}
});

app.post('/api/masters/:master',requireSuper,async(req,res,next)=>{
  try{
    const master=decodeURIComponent(req.params.master);
    if(master==='Vehicle transfers')return res.status(409).json({error:'Use the controlled Vehicle transfers workflow so both PM approvals and the Vehicle Master update are recorded.'});
    const cdirError=cdirWriteError(req,master);
    if(cdirError)return res.status(403).json({error:cdirError});
    const records=Array.isArray(req.body)?req.body:[req.body];
    if(!master||!records.length||records.some(record=>!record||typeof record!=='object'||Array.isArray(record)))
      return res.status(400).json({error:'A master name and one or more records are required.'});
    if(master==='Users & employees'&&records.some(record=>isTrueSuperAdmin(record))&&!isTrueSuperAdmin(req.session.permissions))
      return res.status(403).json({error:'Only a Super Admin can create another Super Admin account.'});
    let prepared;
    try{
      prepared=records.map((record,index)=>{
        try{
          if(isCdirMaster(master))return cdirCleanRecord(master,record);
          if(master==='Shift Master')return normalizeOperationalSiteFields(normalizeShiftRecord(record));
          if(master!=='Users & employees')return normalizeOperationalSiteFields(record);
          record.login=String(record.login||'').trim().toUpperCase();
          record.employee=String(record.employee||'').trim().toUpperCase();
          return initializeUserCredentials(normalizeUserSiteFields(normalizeUserAccessLabels(record)));
        }
        catch(error){throw new Error(`CSV row ${index+2}: ${error.message}`)}
      });
    }catch(error){return res.status(400).json({error:error.message})}
    if(master===CDIR_MASTERS.employee){
      const employeeError=await cdirEmployeeValidationError(prepared);
      if(employeeError)return res.status(400).json({error:employeeError});
    }
    const cdirDuplicate=isCdirMaster(master)?await cdirDuplicateError(master,prepared):'';
    if(cdirDuplicate)return res.status(409).json({error:cdirDuplicate});
    let rows;
    if(master==='Users & employees'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        await lockUsernamesForWrite(client);
        const existing=await client.query(
          `SELECT record_data FROM master_records WHERE master_name='Users & employees'`
        );
        const conflict=duplicateUsername(existing.rows.map(row=>row.record_data),prepared);
        if(conflict){
          await client.query('ROLLBACK');
          return res.status(409).json({error:'This username already exists.'});
        }
        ({rows}=await client.query(`INSERT INTO master_records (master_name,record_data)
          SELECT $1,value FROM jsonb_array_elements($2::jsonb) AS value
          RETURNING id,record_data`,[master,JSON.stringify(prepared)]));
        const affectedLogins=[...new Set(prepared.flatMap(record=>userLoginCandidates(record)).filter(Boolean))];
        await revokeAuthorizationSessions(client,affectedLogins);
        await client.query('COMMIT');
      }catch(error){
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{client.release()}
    }else if(master==='Equipment master'||master==='Shift Master'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const existing=await client.query(
          'SELECT id,record_data FROM master_records WHERE master_name=$1 FOR UPDATE',
          [master]
        );
        const identityFor=master==='Equipment master'?equipmentIdentity:shiftIdentity;
        const byIdentity=new Map(existing.rows.map(row=>[identityFor(row.record_data),row]).filter(([identity])=>identity));
        rows=[];
        for(const record of prepared){
          const identity=identityFor(record);
          const match=identity&&byIdentity.get(identity);
          if(match){
            const updated=await client.query(
              'UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 RETURNING id,record_data',
              [JSON.stringify(record),match.id]
            );
            rows.push(updated.rows[0]);
            byIdentity.set(identity,updated.rows[0]);
          }else{
            const inserted=await client.query(
              'INSERT INTO master_records (master_name,record_data) VALUES ($1,$2::jsonb) RETURNING id,record_data',
              [master,JSON.stringify(record)]
            );
            rows.push(inserted.rows[0]);
            if(identity)byIdentity.set(identity,inserted.rows[0]);
          }
        }
        await client.query('COMMIT');
      }catch(error){
        await client.query('ROLLBACK');
        throw error;
      }finally{client.release()}
    }else if(master==='Privilege'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        await client.query('LOCK TABLE master_records IN SHARE ROW EXCLUSIVE MODE');
        const existing=await client.query(
          'SELECT id,record_data FROM master_records WHERE master_name=$1',
          [master]
        );
        const byUsername=new Map(existing.rows.map(row=>[
          String(row.record_data.username||'').trim().toLowerCase(),row
        ]).filter(([username])=>username));
        rows=[];
        for(const record of prepared){
          const username=String(record.username||'').trim().toLowerCase();
          const match=username&&byUsername.get(username);
          if(match){
            const matchingIds=[...new Set([
              match.id,
              ...existing.rows
                .filter(row=>String(row.record_data.username||'').trim().toLowerCase()===username)
                .map(row=>row.id)
            ])];
            const updated=await client.query(
              'UPDATE master_records SET record_data=$1::jsonb WHERE master_name=$2 AND id=ANY($3::bigint[]) RETURNING id,record_data',
              [JSON.stringify(record),master,matchingIds]
            );
            const saved=updated.rows.find(row=>Number(row.id)===Number(match.id))||updated.rows[0];
            rows.push(saved);
            byUsername.set(username,saved);
          }else{
            const inserted=await client.query(
              'INSERT INTO master_records (master_name,record_data) VALUES ($1,$2::jsonb) RETURNING id,record_data',
              [master,JSON.stringify(record)]
            );
            rows.push(inserted.rows[0]);
            if(username)byUsername.set(username,inserted.rows[0]);
          }
        }
        const affectedLogins=[...new Set(prepared.map(record=>String(record.username||'').trim().toLowerCase()).filter(Boolean))];
        await revokeAuthorizationSessions(client,affectedLogins);
        await client.query('COMMIT');
      }catch(error){
        await client.query('ROLLBACK');
        throw error;
      }finally{client.release()}
    }else{
      ({rows}=await pool.query(`INSERT INTO master_records (master_name,record_data)
        SELECT $1,value FROM jsonb_array_elements($2::jsonb) AS value
        RETURNING id,record_data`,[master,JSON.stringify(prepared)]));
    }
    const saved=rows.map(row=>({id:row.id,...(master==='Users & employees'?publicUserRecord(row.record_data):row.record_data)}));
    req.audit={eventType:'Master data',module:master,action:records.length>1?'Import records':'Create record',targetType:master,targetReference:records.length>1?`${saved.length} records`:String(saved[0]?.id||''),reason:`${saved.length} record${saved.length===1?'':'s'} saved`,changedFields:[]};
    res.status(201).json(saved);
  }catch(error){next(error)}
});

app.post('/api/masters/:master/:id/password',requireSuper,async(req,res,next)=>{
  const client=await pool.connect();
  try{
    const master=decodeURIComponent(req.params.master);
    const id=Number(req.params.id);
    if(master!=='Users & employees'||!Number.isInteger(id)||id<=0)
      return res.status(400).json({error:'A valid employee account is required.'});
    const password=String(req.body?.password||'');
    const confirmation=String(req.body?.confirmation||'');
    const requireChange=req.body?.requireChange!==false;
    await client.query('BEGIN');
    const {rows}=await client.query(`SELECT record_data FROM master_records
      WHERE id=$1 AND master_name='Users & employees' FOR UPDATE`,[id]);
    const user=rows[0]?.record_data;
    if(!user){await client.query('ROLLBACK');return res.status(404).json({error:'Employee account not found.'})}
    if(isTrueSuperAdmin(user)&&!isTrueSuperAdmin(req.session.permissions)){
      await client.query('ROLLBACK');
      return res.status(403).json({error:'Only a Super Admin can change a Super Admin password.'});
    }
    const validationError=!password?'A new password is required.':password!==confirmation?'The password confirmation does not match.':'';
    if(validationError){await client.query('ROLLBACK');return res.status(400).json({error:validationError})}
    const login=String(user.login||userLoginCandidates(user)[0]||'').trim();
    const updated={...user,passwordHash:hashPassword(password),mustChangePassword:requireChange};
    await client.query('UPDATE master_records SET record_data=$1::jsonb WHERE id=$2',[JSON.stringify(updated),id]);
    await client.query('UPDATE password_reset_sessions SET used_at=NOW() WHERE master_record_id=$1 AND used_at IS NULL',[id]);
    await client.query('DELETE FROM password_change_sessions WHERE master_record_id=$1',[id]);
    if(login)await client.query('DELETE FROM auth_sessions WHERE lower(login_name)=lower($1)',[login]);
    await client.query('COMMIT');
    req.audit={
      eventType:'Security',module:'Users & employees',action:'Administrator password change',targetType:'User account',
      targetReference:login||String(id),reason:requireChange?'Temporary password set; change required at next login':'Password changed by administrator',
      changedFields:[{field:'password',before:'[protected]',after:'[protected]'},{field:'mustChangePassword',before:String(Boolean(user.mustChangePassword)),after:String(requireChange)}],
    };
    res.json({message:requireChange?'Temporary password saved. The employee must change it at next login.':'Password changed successfully.'});
  }catch(error){await client.query('ROLLBACK').catch(()=>{});next(error)}finally{client.release()}
});

app.put('/api/masters/:master/:id',requireSuper,async(req,res,next)=>{
  try{
    const master=decodeURIComponent(req.params.master);
    if(master==='Vehicle transfers')return res.status(409).json({error:'Vehicle transfer workflow records cannot be edited directly.'});
    const cdirError=cdirWriteError(req,master);
    if(cdirError)return res.status(403).json({error:cdirError});
    const id=Number(req.params.id);
    const record=req.body;
    if(!master||!Number.isInteger(id)||id<=0||!record||typeof record!=='object'||Array.isArray(record))
      return res.status(400).json({error:'A valid master record is required.'});
    const existingSnapshot=await pool.query('SELECT record_data FROM master_records WHERE id=$1 AND master_name=$2',[id,master]);
    if(!existingSnapshot.rows.length)return res.status(404).json({error:'Master record not found.'});
    const previousRecord=existingSnapshot.rows[0].record_data;
    let storedRecord=isCdirMaster(master)?cdirCleanRecord(master,record):master==='Shift Master'
      ?normalizeOperationalSiteFields(normalizeShiftRecord(record))
      :normalizeOperationalSiteFields(record);
    if(master===CDIR_MASTERS.employee){
      const employeeError=await cdirEmployeeValidationError([storedRecord]);
      if(employeeError)return res.status(400).json({error:employeeError});
    }
    const cdirDuplicate=isCdirMaster(master)?await cdirDuplicateError(master,[storedRecord],id):'';
    if(cdirDuplicate)return res.status(409).json({error:cdirDuplicate});
    if(master==='Users & employees'){
      if((isTrueSuperAdmin(record)||isTrueSuperAdmin(previousRecord))&&!isTrueSuperAdmin(req.session.permissions))
        return res.status(403).json({error:'Only a Super Admin can manage Super Admin accounts.'});
      storedRecord={...normalizeUserSiteFields(normalizeUserAccessLabels(record)),
        login:String(record.login||'').trim().toUpperCase(),
        employee:String(record.employee||'').trim().toUpperCase(),
        passwordHash:previousRecord.passwordHash,
        mustChangePassword:previousRecord.mustChangePassword,
        // The Telegram connection is owned by the user, not the edit form.
        telegramChatId:previousRecord.telegramChatId,
        telegramUsername:previousRecord.telegramUsername,
        telegramLinkedAt:previousRecord.telegramLinkedAt,
      };
    }
    if(master==='Privilege'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const existing=await client.query(
          'SELECT id,record_data FROM master_records WHERE master_name=$1 FOR UPDATE',
          [master]
        );
        const target=existing.rows.find(row=>Number(row.id)===id);
        if(!target){
          await client.query('ROLLBACK');
          return res.status(404).json({error:'Master record not found.'});
        }
        const currentUsername=String(target.record_data.username||'').trim().toLowerCase();
        const requestedUsername=String(record.username||'').trim().toLowerCase();
        if(!currentUsername||requestedUsername!==currentUsername){
          await client.query('ROLLBACK');
          return res.status(400).json({error:'Privilege usernames cannot be changed. Select the correct user instead.'});
        }
        const matchingIds=existing.rows
          .filter(row=>{
            if(Number(row.id)===id)return true;
            const username=String(row.record_data.username||'').trim().toLowerCase();
            return Boolean(username&&username===currentUsername);
          })
          .map(row=>row.id);
        const updated=await client.query(
          'UPDATE master_records SET record_data=$1::jsonb WHERE master_name=$2 AND id=ANY($3::bigint[]) RETURNING id,record_data',
          [JSON.stringify(storedRecord),master,matchingIds]
        );
        await revokeAuthorizationSessions(client,[currentUsername]);
        await client.query('COMMIT');
        const saved=updated.rows.find(row=>Number(row.id)===id)||updated.rows[0];
        req.audit={eventType:'Master data',module:master,action:'Edit record',targetType:master,targetReference:currentUsername||String(id),changedFields:auditChangedFields(previousRecord,storedRecord)};
        return res.json({id:saved.id,...saved.record_data});
      }catch(error){
        await client.query('ROLLBACK');
        throw error;
      }finally{client.release()}
    }
    if(master==='Users & employees'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const {rows}=await client.query(
          'UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND master_name=$3 RETURNING id,record_data',
          [JSON.stringify(storedRecord),id,master]
        );
        if(!rows.length){await client.query('ROLLBACK');return res.status(404).json({error:'Master record not found.'})}
        const affectedLogins=[...new Set([...userLoginCandidates(previousRecord),...userLoginCandidates(storedRecord)].filter(Boolean))];
        await client.query('DELETE FROM password_change_sessions WHERE master_record_id=$1',[id]);
        await revokeAuthorizationSessions(client,affectedLogins);
        await client.query('COMMIT');
        req.audit={eventType:'Master data',module:master,action:'Edit record',targetType:master,targetReference:String(storedRecord.login||storedRecord.employee||id),changedFields:auditChangedFields(previousRecord,storedRecord)};
        return res.json({id:rows[0].id,...publicUserRecord(rows[0].record_data)});
      }catch(error){
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{client.release()}
    }
    const {rows}=await pool.query(
      'UPDATE master_records SET record_data=$1::jsonb WHERE id=$2 AND master_name=$3 RETURNING id,record_data',
      [JSON.stringify(storedRecord),id,master]
    );
    if(!rows.length)return res.status(404).json({error:'Master record not found.'});
    const cascaded=isCdirMaster(master)?await cascadeCdirRename(master,previousRecord,storedRecord):0;
    req.audit={eventType:'Master data',module:master,action:'Edit record',targetType:master,targetReference:String(storedRecord.login||storedRecord.employee||storedRecord.door||storedRecord.repairType||storedRecord.shiftCode||storedRecord.name||storedRecord.designation||storedRecord.department||storedRecord.code||id),changedFields:auditChangedFields(previousRecord,storedRecord),
      ...(cascaded?{reason:`Rename also updated ${cascaded} linked C-Dir record${cascaded===1?'':'s'}.`}:{})};
    res.json({id:rows[0].id,...(master==='Users & employees'?publicUserRecord(rows[0].record_data):rows[0].record_data)});
  }catch(error){next(error)}
});

app.delete('/api/masters/:master/all',requireSuper,async(req,res,next)=>{
  try{
    const master=decodeURIComponent(req.params.master);
    if(deletionProtectedMaster(master)&&!cdirDirectAdministrator(req.session))return res.status(403).json({error:'Submit individual employee/contact deletion requests for approval.'});
    const cdirError=cdirWriteError(req,master);
    if(cdirError)return res.status(403).json({error:cdirError});
    if(!master)return res.status(400).json({error:'A master name is required.'});
    if(master==='Users & employees')return res.status(403).json({error:'User accounts cannot be deleted in bulk.'});
    if(master==='Breakdown master'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const manual=await client.query('DELETE FROM master_records WHERE master_name=$1',[master]);
        const requests=await client.query('DELETE FROM maintenance_requests');
        await client.query('COMMIT');
        req.audit={eventType:'Master data',module:master,action:'Delete all records',targetType:master,targetReference:`${manual.rowCount+requests.rowCount} records`,changedFields:[]};
        return res.json({deleted:manual.rowCount+requests.rowCount});
      }catch(error){await client.query('ROLLBACK');throw error}
      finally{client.release()}
    }
    if(master==='Privilege'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const existing=await client.query("SELECT lower(record_data->>'username') AS login FROM master_records WHERE master_name=$1 FOR UPDATE",[master]);
        const affectedLogins=[...new Set(existing.rows.map(row=>String(row.login||'').trim()).filter(Boolean))];
        const result=await client.query('DELETE FROM master_records WHERE master_name=$1',[master]);
        await revokeAuthorizationSessions(client,affectedLogins);
        await client.query('COMMIT');
        req.audit={eventType:'Master data',module:master,action:'Delete all records',targetType:master,targetReference:`${result.rowCount} records`,changedFields:[]};
        return res.json({deleted:result.rowCount});
      }catch(error){
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{client.release()}
    }
    const result=await pool.query('DELETE FROM master_records WHERE master_name=$1',[master]);
    req.audit={eventType:'Master data',module:master,action:'Delete all records',targetType:master,targetReference:`${result.rowCount} records`,changedFields:[]};
    res.json({deleted:result.rowCount});
  }catch(error){next(error)}
});

app.delete('/api/masters/:master/selected',requireSuper,async(req,res,next)=>{
  try{
    const master=decodeURIComponent(req.params.master);
    const cdirError=cdirWriteError(req,master);
    if(cdirError)return res.status(403).json({error:cdirError});
    if(master!=='Equipment master')return res.status(403).json({error:'Selected-record deletion is only available for Equipment master.'});
    const reason=String(req.get(AUDIT_REASON_HEADER)||'').trim();
    if(!reason)return res.status(400).json({error:'A deletion reason is required for the Audit Trail.'});
    if(!Array.isArray(req.body?.ids)||!req.body.ids.length)return res.status(400).json({error:'Select at least one equipment record to delete.'});
    const ids=[...new Set(req.body.ids.map(Number))];
    if(ids.length>10000||ids.some(id=>!Number.isSafeInteger(id)||id<=0))return res.status(400).json({error:'The selected equipment records are invalid.'});
    const result=await pool.query(
      'DELETE FROM master_records WHERE master_name=$1 AND id=ANY($2::bigint[])',
      [master,ids]
    );
    req.audit={eventType:'Master data',module:master,action:'Delete selected records',targetType:master,targetReference:`${result.rowCount} records`,changedFields:[]};
    res.json({deleted:result.rowCount});
  }catch(error){next(error)}
});

app.delete('/api/masters/:master/:id',requireSuper,async(req,res,next)=>{
  try{
    const master=decodeURIComponent(req.params.master);
    const id=Number(req.params.id);
    if(!master||!Number.isInteger(id)||id<=0)return res.status(400).json({error:'A valid master record is required.'});
    if(deletionProtectedMaster(master)&&!cdirDirectAdministrator(req.session))return requestCdirDeletion(req,res,next);
    const existingRecordResult=await pool.query('SELECT record_data FROM master_records WHERE id=$1 AND master_name=$2',[id,master]);
    const deletedRecord=existingRecordResult.rows[0]?.record_data;
    if(!deletedRecord)return res.status(404).json({error:'Master record not found.'});
    const cdirError=cdirWriteError(req,master);
    if(cdirError)return res.status(403).json({error:cdirError});
    const cdirInUse=isCdirMaster(master)?await cdirReferenceCount(master,deletedRecord):0;
    if(cdirInUse)return res.status(409).json({error:`${cdirInUse} C-Dir record${cdirInUse===1?' uses':'s use'} this value. Change or delete them first.`});
    if(master==='Users & employees'){
      if(isTrueSuperAdmin(deletedRecord)&&!isTrueSuperAdmin(req.session.permissions))return res.status(403).json({error:'Only a Super Admin can delete Super Admin accounts.'});
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const result=await client.query('DELETE FROM master_records WHERE id=$1 AND master_name=$2',[id,master]);
        if(!result.rowCount){await client.query('ROLLBACK');return res.status(404).json({error:'Master record not found.'})}
        const affectedLogins=[...new Set(userLoginCandidates(deletedRecord).filter(Boolean))];
        await revokeAuthorizationSessions(client,affectedLogins);
        await client.query('COMMIT');
        req.audit={eventType:'Master data',module:master,action:'Delete record',targetType:master,targetReference:String(deletedRecord.login||deletedRecord.employee||id),changedFields:[]};
        return res.status(204).end();
      }catch(error){
        await client.query('ROLLBACK').catch(()=>{});
        throw error;
      }finally{client.release()}
    }
    if(master==='Privilege'){
      const client=await pool.connect();
      try{
        await client.query('BEGIN');
        const existing=await client.query(
          'SELECT id,record_data FROM master_records WHERE master_name=$1 FOR UPDATE',
          [master]
        );
        const target=existing.rows.find(row=>Number(row.id)===id);
        if(!target){
          await client.query('ROLLBACK');
          return res.status(404).json({error:'Master record not found.'});
        }
        const targetUsername=String(target.record_data.username||'').trim().toLowerCase();
        const matchingIds=existing.rows
          .filter(row=>Number(row.id)===id||(
            targetUsername&&String(row.record_data.username||'').trim().toLowerCase()===targetUsername
          ))
          .map(row=>row.id);
        await client.query(
          'DELETE FROM master_records WHERE master_name=$1 AND id=ANY($2::bigint[])',
          [master,matchingIds]
        );
        await revokeAuthorizationSessions(client,[targetUsername]);
        await client.query('COMMIT');
        req.audit={eventType:'Master data',module:master,action:'Delete record',targetType:master,targetReference:targetUsername||String(id),changedFields:[]};
        return res.status(204).end();
      }catch(error){
        await client.query('ROLLBACK');
        throw error;
      }finally{client.release()}
    }
    const result=await pool.query('DELETE FROM master_records WHERE id=$1 AND master_name=$2',[id,master]);
    if(!result.rowCount)return res.status(404).json({error:'Master record not found.'});
    req.audit={eventType:'Master data',module:master,action:'Delete record',targetType:master,targetReference:String(deletedRecord.login||deletedRecord.employee||deletedRecord.door||deletedRecord.repairType||id),changedFields:[]};
    res.status(204).end();
  }catch(error){next(error)}
});

const AUDIT_EXPORT_COLUMNS=[
  {label:'Date & time',key:'occurredAt'},
  {label:'Event',key:'eventType'},
  {label:'User',key:'actorName'},
  {label:'Login',key:'actorLogin'},
  {label:'Role',key:'actorRole'},
  {label:'Module',key:'module'},
  {label:'Action',key:'action'},
  {label:'Target type',key:'targetType'},
  {label:'Target / record',key:'targetReference'},
  {label:'Source location',key:'sourceLocation'},
  {label:'Destination location',key:'destinationLocation'},
  {label:'Work completed',key:'workCompleted'},
  {label:'Work pending',key:'workPending'},
  {label:'Outcome',key:'outcome'},
  {label:'HTTP status',key:'statusCode'},
  {label:'Reason / details',key:'reason'},
  {label:'Changes',key:'changedFields'},
  {label:'Details',key:'details'},
  {label:'IP address',key:'ipAddress'},
  {label:'Device ID',key:'deviceId'},
  {label:'Session ID',key:'sessionId'},
];
const USER_ACTIVITY_EXPORT_COLUMNS=[
  {label:'User',key:'userName'},
  {label:'Login',key:'login'},
  {label:'Role',key:'role'},
  {label:'Sessions',key:'sessionCount'},
  {label:'Total activity count',key:'totalActivityCount'},
  {label:'Successful activities',key:'successfulCount'},
  {label:'Failed activities',key:'failedCount'},
  {label:'Total worked time (HH:MM:SS)',key:'totalWorkedTime'},
  {label:'Total worked minutes',key:'totalWorkedMinutes'},
  {label:'First activity',key:'firstActivityAt'},
  {label:'Last activity',key:'lastActivityAt'},
  {label:'Modules used',key:'modules'},
  {label:'Processes performed',key:'processes'},
];

function auditExportCell(event,key){
  if(key==='occurredAt')return formatDisplayDateTime(event.occurredAt);
  if(key==='changedFields')return Array.isArray(event.changedFields)&&event.changedFields.length?JSON.stringify(event.changedFields):'';
  if(key==='details')return auditDetailsText(event.details,event.module);
  const transferFields={sourceLocation:'Source location',destinationLocation:'Destination location',workCompleted:'Work completed',workPending:'Work pending'};
  if(transferFields[key])return Array.isArray(event.changedFields)?event.changedFields.find((change)=>change.field===transferFields[key])?.after||'':'';
  return event[key]??'';
}

function userActivityExportCell(row,key){
  if(['firstActivityAt','lastActivityAt'].includes(key))return row[key]?formatDisplayDateTime(row[key]):'';
  return row[key]??'';
}

async function publishAuditWorkbook({shortCode,filename,workbook}){
  await pool.query(`INSERT INTO published_reports (id,short_code,filename,content_type,file_data,expires_at)
    VALUES ($1,$2,$3,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',$4,NOW()+INTERVAL '30 days')`,
    [randomUUID(),shortCode,filename,workbook]);
  return `${publicBaseUrl()}/r/${shortCode}`;
}

let auditLogExportRunning=false;
async function sendScheduledAuditLogExports(now=new Date()){
  if(!databaseReady||auditLogExportRunning)return {skipped:true};
  if(!await automationOn('audit-export'))return {skipped:true,reason:'switched off in the Automation Centre'};
  const slotKey=auditLogExportSlot(now);
  const {rows:currentRows}=await pool.query(`SELECT status,attempts,updated_at FROM audit_log_export_runs WHERE slot_key=$1`,[slotKey]);
  const current=currentRows[0];
  if(current?.status?.startsWith('Sent'))return {skipped:true,reason:'already sent',slotKey};
  if(current?.status==='Sending'&&Date.now()-new Date(current.updated_at).getTime()<10*60*1000)return {skipped:true,reason:'already running',slotKey};
  if(current?.status?.startsWith('Failed')&&Date.now()-new Date(current.updated_at).getTime()<10*60*1000)return {skipped:true,reason:'waiting to retry',slotKey};
  if(!current){
    const {rows:lastRows}=await pool.query(`SELECT updated_at FROM audit_log_export_runs WHERE status LIKE 'Sent%' ORDER BY updated_at DESC LIMIT 1`);
    if(!auditLogExportDue(now,lastRows[0]?.updated_at))return {skipped:true,reason:'outside two-day schedule'};
  }
  const claim=await pool.query(`INSERT INTO audit_log_export_runs (slot_key,status,attempts,updated_at)
    VALUES ($1,'Sending',1,NOW())
    ON CONFLICT (slot_key) DO UPDATE SET status='Sending',attempts=audit_log_export_runs.attempts+1,updated_at=NOW()
      WHERE (audit_log_export_runs.status LIKE 'Failed%' OR audit_log_export_runs.status='Sending') AND audit_log_export_runs.updated_at<NOW()-INTERVAL '10 minutes'
    RETURNING attempts`,[slotKey]);
  if(!claim.rowCount)return {skipped:true,reason:'already claimed',slotKey};
  auditLogExportRunning=true;
  let status='Failed - export did not complete';
  try{
    const exportCutoff=now;
    const [{rows:eventRows},{rows:userRows},{rows:sessionRows}]=await Promise.all([
      pool.query(`SELECT ${AUDIT_EVENT_PROJECTION} FROM audit_events WHERE occurred_at<=$1 AND ${AUDIT_VISIBLE_SCOPE_SQL} ORDER BY occurred_at ASC,id ASC`,[exportCutoff]),
      pool.query(`SELECT record_data FROM master_records WHERE master_name='Users & employees'`),
      pool.query(`SELECT session_id AS "sessionId",actor_login AS "actorLogin",actor_name AS "actorName",actor_role AS "actorRole",
        started_at AS "startedAt",last_seen_at AS "lastSeenAt",active_seconds AS "activeSeconds" FROM user_session_activity WHERE started_at<=$1`,[exportCutoff]),
    ]);
    const recipients=userRows.map(({record_data})=>record_data||{}).map((user)=>({user,profile:resolveMobileAccess({user})}))
      .filter(({profile})=>profile.sessionRole==='super'&&['Admin','Super Admin'].includes(profile.permissions?.adminLevel))
      .map(({user})=>({
        login:String(user.login||'').trim().toLowerCase(),
        name:String(user.employee||user.name||user.login||'Administrator').trim(),
        email:String(user.email||user.mail||user.emailId||'').trim(),
        phone:String(user.phone||user.phoneNo||user.phoneNumber||'').trim(),
      }));
    if(!recipients.length)throw new Error('No Admin or Super Admin recipients are configured.');
    const configuredEmails=[...new Set(recipients.map((recipient)=>recipient.email.toLowerCase()).filter(Boolean))];
    if(!configuredEmails.length)throw new Error('No Admin or Super Admin email address is configured. Audit records were retained.');
    const activityRows=buildUserActivitySummary(eventRows,{sessions:sessionRows});
    const totalWorkedMinutes=totalUserWorkedMinutes(activityRows);
    const auditWorkbook=buildXlsxWorkbookBuffer('Caliber Pulse Audit Trail',AUDIT_EXPORT_COLUMNS,eventRows.map((event)=>AUDIT_EXPORT_COLUMNS.map(({key})=>auditExportCell(event,key))));
    const activityWorkbook=buildXlsxWorkbookBuffer('Caliber Pulse User Activity',USER_ACTIVITY_EXPORT_COLUMNS,activityRows.map((row)=>USER_ACTIVITY_EXPORT_COLUMNS.map(({key})=>userActivityExportCell(row,key))));
    const auditShortCode=randomUUID().replace(/-/g,'').slice(0,16);
    const activityShortCode=randomUUID().replace(/-/g,'').slice(0,16);
    // Expired report contents are retained; access expiry does not authorize deletion.
    const [auditUrl,userActivityUrl]=await Promise.all([
      publishAuditWorkbook({shortCode:auditShortCode,filename:`Caliber Pulse-Audit-Trail-${slotKey}.xlsx`,workbook:auditWorkbook}),
      publishAuditWorkbook({shortCode:activityShortCode,filename:`Caliber Pulse-User-Activity-${slotKey}.xlsx`,workbook:activityWorkbook}),
    ]);
    await pool.query(`UPDATE audit_log_export_runs SET audit_report_short_code=$1,user_activity_report_short_code=$2,
      exported_event_count=$3,updated_at=NOW() WHERE slot_key=$4`,[auditShortCode,activityShortCode,eventRows.length,slotKey]);
    const whatsappEnv=await metaWhatsAppRuntimeEnv();
    let emailSent=0,whatsappSent=0,deliveryFailures=0;
    const deliveredEmails=new Set(),deliveredPhones=new Set();
    for(const recipient of recipients){
      if(recipient.email&&!deliveredEmails.has(recipient.email.toLowerCase())){
        const emailKey=recipient.email.toLowerCase();
        deliveredEmails.add(emailKey);
        const delivery=await pool.query(`INSERT INTO audit_log_export_deliveries (slot_key,recipient_key,channel,status,attempts,updated_at)
          VALUES ($1,$2,'Email','Sending',1,NOW())
          ON CONFLICT (slot_key,recipient_key,channel) DO UPDATE SET status='Sending',attempts=audit_log_export_deliveries.attempts+1,updated_at=NOW()
            WHERE audit_log_export_deliveries.status LIKE 'Failed%' AND audit_log_export_deliveries.updated_at<NOW()-INTERVAL '10 minutes'
          RETURNING attempts`,[slotKey,emailKey]);
        if(delivery.rowCount){
          let deliveryStatus='Sent';
          try{
            const result=await sendAuditLogExportEmail({to:recipient.email,auditUrl,userActivityUrl,generatedAt:now,rowCount:eventRows.length,userCount:activityRows.length,totalWorkedMinutes});
            if(result.sent&&result.confirmed)emailSent++;else throw new Error(result.reason||'The mail server did not confirm delivery.');
          }catch(error){deliveryFailures++;deliveryStatus=`Failed - ${String(error?.message||'Email delivery error').slice(0,160)}`;console.error(`Audit Trail email failed for ${recipient.login||recipient.email}:`,error.message)}
          await pool.query(`UPDATE audit_log_export_deliveries SET status=$1,updated_at=NOW() WHERE slot_key=$2 AND recipient_key=$3 AND channel='Email'`,[deliveryStatus,slotKey,emailKey]);
        }
      }
      const normalizedPhone=recipient.phone.replace(/\D/g,'');
      if(normalizedPhone&&!deliveredPhones.has(normalizedPhone)){
        deliveredPhones.add(normalizedPhone);
        const delivery=await pool.query(`INSERT INTO audit_log_export_deliveries (slot_key,recipient_key,channel,status,attempts,updated_at)
          VALUES ($1,$2,'WhatsApp','Sending',1,NOW())
          ON CONFLICT (slot_key,recipient_key,channel) DO UPDATE SET status='Sending',attempts=audit_log_export_deliveries.attempts+1,updated_at=NOW()
            WHERE audit_log_export_deliveries.status LIKE 'Failed%' AND audit_log_export_deliveries.updated_at<NOW()-INTERVAL '10 minutes'
          RETURNING attempts`,[slotKey,normalizedPhone]);
        if(delivery.rowCount){
          let deliveryStatus='Sent';
          try{
            await sendMetaWhatsAppTemplate({
              to:recipient.phone,templateKey:'consolidatedRequestReport',purpose:'consolidatedRequestReport',
              parameters:[`Caliber Pulse two-day reports. Audit Trail: ${auditUrl} User Activity: ${userActivityUrl} Links expire in 30 days.`],
              context:{report:{site:'All sites — organisation audit',title:'Two-day audit and user activity',period:`Latest two days, generated ${formatDisplayDateTime(now)}`,summary:`${eventRows.length} audit entries | ${activityRows.length} users`,pdfUrl:auditUrl,xlsxUrl:userActivityUrl,notes:'Audit Trail and User Activity downloads. Links expire in 30 days.'}},
            },{env:whatsappEnv});
            whatsappSent++;
          }catch(error){deliveryFailures++;deliveryStatus=`Failed - ${String(error?.message||'WhatsApp delivery error').slice(0,160)}`;console.error(`Audit Trail WhatsApp failed for ${recipient.login||recipient.phone}:`,error.message)}
          await Promise.all([
            pool.query(`UPDATE audit_log_export_deliveries SET status=$1,updated_at=NOW() WHERE slot_key=$2 AND recipient_key=$3 AND channel='WhatsApp'`,[deliveryStatus,slotKey,normalizedPhone]),
            pool.query(`INSERT INTO whatsapp_alert_history
              (report_type,target_name,report_level,recipient_name,recipient_phone,status) VALUES ($1,$2,$3,$4,$5,$6)`,
              ['Audit Trail export','Latest two days',slotKey,recipient.name,recipient.phone,deliveryStatus]),
          ]);
        }
      }
    }
    const {rows:deliveryRows}=await pool.query(`SELECT
      COUNT(*) FILTER (WHERE channel='Email' AND status='Sent')::int AS email_sent,
      COUNT(*) FILTER (WHERE channel='Email' AND status LIKE 'Failed%')::int AS email_failed,
      COUNT(*) FILTER (WHERE channel='WhatsApp' AND status LIKE 'Failed%')::int AS whatsapp_failed
      FROM audit_log_export_deliveries WHERE slot_key=$1`,[slotKey]);
    const confirmedEmails=Number(deliveryRows[0]?.email_sent||0);
    const failedEmails=Number(deliveryRows[0]?.email_failed||0);
    if(confirmedEmails<configuredEmails.length||failedEmails)throw new Error(`Administrator email confirmation incomplete (${confirmedEmails}/${configuredEmails.length}). Audit records were retained.`);
    deliveryFailures=Number(deliveryRows[0]?.whatsapp_failed||0);
    const client=await pool.connect();
    let purgedEventCount=0;
    try{
      await client.query('BEGIN');
      const purged={rowCount:0}; // Export delivery never authorizes content deletion.
      purgedEventCount=Number(purged.rowCount||0);
      // Session activity is retained until exact-item approval and OTP.
      // Preserve original activity history after export.
      status=`Sent - ${confirmedEmails} administrator email(s) confirmed${deliveryFailures?`; ${deliveryFailures} WhatsApp warning(s)`:''}`;
      await client.query(`UPDATE audit_log_export_runs SET status=$1,mail_confirmed_at=NOW(),purged_at=NOW(),purged_event_count=$2,updated_at=NOW() WHERE slot_key=$3`,[status,purgedEventCount,slotKey]);
      await client.query('COMMIT');
    }catch(error){await client.query('ROLLBACK').catch(()=>{});throw error}
    finally{client.release()}
    return {slotKey,status,rowCount:eventRows.length,userCount:activityRows.length,auditUrl,userActivityUrl,emailSent,whatsappSent,deliveryFailures,purgedEventCount};
  }catch(error){
    status=`Failed - ${String(error?.message||'Audit Trail export error').slice(0,180)}`;
    await pool.query(`UPDATE audit_log_export_runs SET status=$1,updated_at=NOW() WHERE slot_key=$2`,[status,slotKey]).catch(()=>{});
    throw error;
  }finally{auditLogExportRunning=false}
}

app.patch('/api/requests/:reference/delayed-reason',requireSession,requireMaintenanceUpdatePermission('editRequests'),async(req,res,next)=>{
  try{
    const reference=String(req.params.reference||'').trim();
    const delayedReason=approvedDelayedReason(req.body?.delayedReason);
    if(!delayedReason)return res.status(400).json({error:'Select one of the approved delayed reasons.'});
    const {rows}=await withMaintenanceArrivalGuard(req,reference,async(client)=>client.query(
      `UPDATE maintenance_requests SET delayed_reason=$1 WHERE reference=$2 RETURNING ${requestProjection}`,
      [delayedReason,reference]));
    res.json(rows[0]);
  }catch(error){maintenanceWriteFailure(error,res,next)}
});

// Vite fingerprints every file under /app-assets, so a deploy changes the URL and
// browsers may keep these for a year. index.html is still revalidated.
registerBreakdownResponsibilityRoute();
registerReopenBreakdownRoute();
// Legacy directory snapshots embed unfiltered phone numbers. Use the protected API.
app.use((req,res,next)=>{
  let directoryPath;
  try{directoryPath=path.posix.normalize(decodeURIComponent(req.path));}catch{return next();}
  if(['/cd/directory-data.json','/cd/caliber-directory.html'].includes(directoryPath))return res.status(404).end();
  next();
});
app.use(protectStaticFiles);
app.use('/app-assets',express.static(path.join(staticRoot,'app-assets'),{immutable:true,maxAge:'1y'}));
app.use(express.static(staticRoot===root?path.join(root,'public'):staticRoot));
app.use('/app-assets',(_req,res)=>res.set('Cache-Control','no-store').status(404).type('text').send('Asset not found'));
app.get(/^(?!\/api).*/,(_req,res)=>res.sendFile(path.join(staticRoot,'index.html')));
app.use((error,req,res,next)=>{
  const auditedError=auditSafeError(error);
  req.auditErrorCode=auditedError.code;
  req.auditResponseError=`${auditedError.code}: ${auditedError.message}`;
  req.audit={...(req.audit||{}),eventType:req.audit?.eventType||'Error'};
  next(error);
});
// Transient database failures become a 503 with Retry-After so the UI retries
// silently; route errors that carry a status keep it; anything else is a 500
// with a message that tells the user what to do next.
app.use(serverErrorHandler({pool}));

// Azure's default warmup accepts any HTTP answer, including an error page.
// Bind only after schema, site security and scan services are ready, so a new
// container cannot take live requests during initialization or a retry.
let httpServer;
function startHttpServer(){
  if(httpServer||shuttingDown)return;
  httpServer=app.listen(port,process.env.LISTEN_HOST||'0.0.0.0',()=>console.log(`CALIBER ERP listening on port ${port}`));
}
// Azure sends SIGTERM before restarting or swapping this app. Stop taking new
// scan cards, let the cards being read finish (up to 45 s), hand back any that
// did not, then exit, so a deploy neither loses nor re-reads a card.
let shuttingDown=false;
process.once('SIGTERM',()=>{
  if(shuttingDown)return;shuttingDown=true;
  console.log(`Stopping: finishing ${bulkScanning.activeReads()} scan card(s) being read.`);
  const force=setTimeout(()=>process.exit(0),Number(process.env.MIS_SHUTDOWN_DRAIN_MS||45000)+10000);force.unref();
  bulkScanning.stop({drainMs:Number(process.env.MIS_SHUTDOWN_DRAIN_MS||45000),releaseLeases:true}).catch(error=>console.error('Scan shutdown failed:',error?.message)).finally(()=>process.exit(0));
});

function backendResultSummary(result){
  if(result===undefined||result===null)return 'Completed';
  if(typeof result!=='object')return auditClean(result,500)||'Completed';
  const safe=Object.fromEntries(Object.entries(result).filter(([key])=>!/(token|secret|password|fileData|content|buffer)/i.test(key)).slice(0,16));
  return auditClean(JSON.stringify(safe),500)||'Completed';
}

async function appendBackendProcessAudit({module='Cloud runtime',action,targetReference='',outcome='Success',reason='',durationMs=0,errorCode=''}){
  const request={method:'SYSTEM',path:'/system/backend-process',headers:{},body:{},params:{},session:{login:'system',name:'Cloud runtime',assignedRole:'System'},socket:{},get:()=>''};
  await appendAuditEvent(request,{eventType:'Backend process',module,action,targetType:'Backend process',targetReference,actorLogin:'system',actorName:'Cloud runtime',actorRole:'System',outcome,reason,changedFields:[],durationMs,errorCode});
}

async function runAuditedBackendProcess({module,action,targetReference=''},task){
  const startedAt=Date.now();
  try{
    const result=await performanceMonitor.trackJob(`${module}: ${action}`,task);
    if(!result?.skipped)await appendBackendProcessAudit({module,action,targetReference,outcome:'Success',reason:backendResultSummary(result),durationMs:Date.now()-startedAt});
    return result;
  }catch(error){
    const safe=auditSafeError(error);
    await appendBackendProcessAudit({module,action,targetReference,outcome:'Failed',reason:safe.message,durationMs:Date.now()-startedAt,errorCode:safe.code});
    throw error;
  }
}

function scheduleBackgroundStart(task,delayMs){
  const timer=setTimeout(task,delayMs);
  timer.unref?.();
  return timer;
}

function setStaggeredInterval(task,intervalMs,offsetMs=0){
  return scheduleBackgroundStart(()=>{
    task();
    const timer=setInterval(task,intervalMs);
    timer.unref?.();
  },intervalMs+offsetMs);
}

async function initializeDatabase(){
  try{
    await migrate();
    await misSharedSignIn.initialize();
    await misCredentialClient.initialize();
    await accountSecurity.initialize();
    await misTelegram.initialize();misTelegram.start();
    await misLoginHandoff.initialize();
    await pulseMasterSync.start();
    // From HR Pulse: Employee Transfer every hour, and every minute a new transfer and the changes of Employee Master.
    if(process.env.HR_SYNC_SCHEDULE!=='0')masterSync.start();
    // To HR Pulse: the trip card days that changed, every two minutes, and the nightly check of its saved days (HR_DAY_WATCH=0 stops both).
    if(process.env.HR_SYNC_SCHEDULE!=='0'&&process.env.HR_DAY_WATCH!=='0')hrDayWatch.startTimer();
    await pulseBreakdownMirror?.start();
    await logBooks.initialize();
    await logBooks.initializeBatchPages().catch(error=>console.warn('Batch page initialization deferred',error.code||error.name));
    await initializeRowSecurity(pool,{enabled:process.env.MIS_RLS_ENABLED==='true'});
    await bulkScanning.start();
    await scanBackup.start();
    await localScanner.start();
    await erpMasters.start();
    await seedCdirMasters()
      .then(result=>result.seeded&&console.log(`C-Dir masters created from the directory file (${result.records} records).`))
      .catch(error=>console.error('Could not create the C-Dir masters from the directory file.',error.message));
    if(process.env.CDIR_ROSTER_IMPORT_BROTLI_BASE64&&scheduledJobsEnabled){
      const imported=await replaceCdirRoster(pool,process.env.CDIR_ROSTER_IMPORT_BROTLI_BASE64);
      cdirRosterRevision=imported.revision;
      if(imported.applied)await appendBackendProcessAudit({module:'C-Dir',action:'Replace approved employee roster',targetReference:imported.revision,
        reason:`${imported.rows} roster rows imported: ${imported.active} active assignments, ${imported.vacant} vacancies. Previous C-Dir masters retained for recovery.`});
    }else{
      const exists=await pool.query("SELECT to_regclass('cdir_roster_imports') AS name");
      if(exists.rows[0]?.name)cdirRosterRevision=(await pool.query('SELECT revision FROM cdir_roster_imports ORDER BY applied_at DESC LIMIT 1')).rows[0]?.revision||null;
    }
    // Users who connected before the profile fields existed get them filled in.
    await pool.query(`UPDATE master_records m SET record_data=m.record_data||jsonb_build_object(
        'telegramChatId',l.chat_id,'telegramUsername',l.telegram_username,'telegramLinkedAt',to_char(l.linked_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'))
      FROM telegram_user_links l
      WHERE m.master_name='Users & employees' AND lower(trim(m.record_data->>'login'))=l.login
        AND (m.record_data->>'telegramChatId') IS DISTINCT FROM l.chat_id`)
      .catch(error=>console.error('Could not copy Telegram connections to user records.',error.message));
    // Only the configured production slot registers, so staging never takes the webhook.
    if(telegramConfiguration().configured)ensureTelegramWebhook(publicBaseUrl())
      .then(result=>result.registered&&console.log(`Telegram webhook ready at ${result.url}.`))
      .catch(error=>console.error('Telegram webhook registration failed.',error.message));
    const expiredSessions=await sessionStore.pruneExpired();
    if(expiredSessions)console.log(`Session cleanup closed ${expiredSessions} session${expiredSessions===1?'':'s'} past their maximum lifetime.`);
    await applyOwnerLogRetention().then(async(result)=>{
      if(result.skipped)return;
      await appendBackendProcessAudit({module:'Audit Trail',action:'Update automatic log clean-up',targetReference:'Audit Trail 2 days · WhatsApp delivery history 10 days · In-app notifications 10 days',
        reason:`Owner request 22-09-2026. Before: Audit Trail ${result.before.auditDays}, WhatsApp ${result.before.whatsappDays}, notifications ${result.before.notificationDays} days (0 = off).`});
    }).catch(error=>console.error('Applying the requested log clean-up settings failed.',error));
    await appendBackendProcessAudit({module:'Cloud deployment',action:'Start application runtime',targetReference:deploymentSha||'Unknown commit',reason:`Database migration completed; scheduled jobs ${scheduledJobsEnabled?'enabled':'disabled'}.`});
    databaseInitialized=true;
    databaseReady=true;
    databaseError='';
    console.log('Database initialization completed.');
    startHttpServer();
    if(scheduledJobsEnabled){
      const startupJobs=[
        ()=>runAuditedBackendProcess({module:'Application performance',action:'Measure request history removed from polling feed'},()=>measureRequestHistoryPayload(pool)).catch(error=>console.error('Request history measurement failed.',error.message)),
        ()=>oracleConfigured&&runAuditedBackendProcess({module:'Oracle synchronization',action:'Synchronize request drivers'},()=>syncTemporaryRequestDrivers()).then(result=>console.log('Oracle request-driver sync completed.',result)).catch(error=>console.error('Oracle request-driver startup sync failed.',error)),
        ()=>runAuditedBackendProcess({module:'Scheduled reports',action:'Generate consolidated fleet report'},()=>sendScheduledConsolidatedWhatsAppReports()).then(result=>console.log('Scheduled consolidated WhatsApp report check completed.',result)).catch(error=>console.error('Scheduled consolidated WhatsApp report check failed.',error)),
        ()=>runAuditedBackendProcess({module:'Scheduled reports',action:'Generate consolidated CRM report'},()=>sendScheduledConsolidatedTicketReports()).then(result=>console.log('Scheduled consolidated CRM WhatsApp report check completed.',result)).catch(error=>console.error('Scheduled consolidated CRM WhatsApp report check failed.',error)),
        ()=>runAuditedBackendProcess({module:'Scheduled reports',action:'Generate Director report bundle'},()=>sendScheduledDirectorReportBundles()).then(result=>console.log('Scheduled Director WhatsApp report check completed.',result)).catch(error=>console.error('Scheduled Director WhatsApp report check failed.',error)),
        ()=>runAuditedBackendProcess({module:'Scheduled reports',action:'Generate hierarchy report bundle'},()=>sendScheduledHierarchyReportBundles()).then(result=>console.log('Scheduled hierarchy WhatsApp report check completed.',result)).catch(error=>console.error('Scheduled hierarchy WhatsApp report check failed.',error)),
        ()=>runAuditedBackendProcess({module:'WhatsApp Integration',action:'Send workflow reminders'},()=>sendScheduledWorkflowWhatsAppReminders()).then(result=>console.log('Scheduled workflow WhatsApp reminder check completed.',result)).catch(error=>console.error('Scheduled workflow WhatsApp reminder check failed.',error)),
        ()=>runAuditedBackendProcess({module:'Audit Trail',action:'Generate two-day audit and user activity reports'},()=>sendScheduledAuditLogExports()).then(result=>console.log('Scheduled Audit Trail export check completed.',result)).catch(error=>console.error('Scheduled Audit Trail export check failed.',error)),
        ()=>auditAdminLockIncidents().catch(error=>console.error('CRM admin-lock audit failed.',error)),
        ()=>metaWhatsAppRuntimeEnv().then((whatsappEnv)=>whatsappEnv.META_WHATSAPP_BUSINESS_ACCOUNT_ID?syncStandardWhatsAppTemplates({submit:true}):null).then(result=>{if(result)console.log('Meta WhatsApp template synchronization completed.',result)}).catch(error=>console.error('Meta WhatsApp template configuration check failed.',error)),
      ];
      startupJobs.forEach((job,index)=>scheduleBackgroundStart(()=>void job(),3_000+(index*6_000)));
    }else{
      console.log('Scheduled background jobs are disabled for this deployment slot.');
    }
  }catch(error){
    databaseReady=false;
    databaseError=error instanceof Error?error.message:'Database initialization failed.';
    console.error('Database initialization failed; retrying in 30 seconds.',error);
    setTimeout(initializeDatabase,30000);
  }
}

async function loadOemEmailData(){
  const [{rows:requests},{rows:masters}]=await Promise.all([
    pool.query(`SELECT ${requestProjection} FROM maintenance_requests WHERE archived_at IS NULL AND oem_responsibility='OEM' AND status NOT IN ('Closed','Idle','Ideal')`),
    pool.query("SELECT master_name,record_data FROM master_records WHERE master_name IN ('OEM master','Equipment master','Shift master')"),
  ]);
  const records=name=>masters.filter(row=>row.master_name===name).map(row=>row.record_data);
  return {requests:await attachDailyRemarks(requestsVisibleGlobally(requests)),equipment:records('Equipment master'),contacts:records('OEM master'),shifts:records('Shift master')};
}
void initializeDatabase();
if(scheduledJobsEnabled){
  setStaggeredInterval(()=>{
    if(!databaseReady)return;
    void automationOn('oem-email').then(on=>on&&runAuditedBackendProcess({module:'Scheduled reports',action:'Send OEM breakdown emails'},()=>sendScheduledOemEmails({pool,loadData:loadOemEmailData}))).catch(error=>console.error('Scheduled OEM email report failed.',error.message));
  },60*1000,29_000);
  const whatsappTemplateStatusTimer=setStaggeredInterval(()=>{
    if(databaseReady)void syncStandardWhatsAppTemplates().catch(error=>console.error('WhatsApp template status refresh failed.',error.message));
  },15*60*1000,5_000);
  whatsappTemplateStatusTimer.unref?.();
  const requestDriverSyncTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'Oracle synchronization',action:'Synchronize request drivers'},()=>syncTemporaryRequestDrivers())
      .then(result=>console.log('Scheduled Oracle request-driver sync completed.',result))
      .catch(error=>console.error('Scheduled Oracle request-driver sync failed.',error));
  },driverSyncIntervalMs,11_000);
  requestDriverSyncTimer.unref?.();
  const consolidatedWhatsAppTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'Scheduled reports',action:'Generate consolidated fleet report'},()=>sendScheduledConsolidatedWhatsAppReports())
      .then(result=>{if(!result?.skipped)console.log('Scheduled consolidated WhatsApp report check completed.',result)})
      .catch(error=>console.error('Scheduled consolidated WhatsApp report check failed.',error));
  },60*1000,5_000);
  consolidatedWhatsAppTimer.unref?.();
  const consolidatedTicketWhatsAppTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'Scheduled reports',action:'Generate consolidated CRM report'},()=>sendScheduledConsolidatedTicketReports())
      .then(result=>{if(!result?.skipped)console.log('Scheduled consolidated CRM WhatsApp report check completed.',result)})
      .catch(error=>console.error('Scheduled consolidated CRM WhatsApp report check failed.',error));
  },60*1000,12_000);
  consolidatedTicketWhatsAppTimer.unref?.();
  const directorWhatsAppTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'Scheduled reports',action:'Generate Director report bundle'},()=>sendScheduledDirectorReportBundles())
      .then(result=>{if(!result?.skipped)console.log('Scheduled Director WhatsApp report check completed.',result)})
      .catch(error=>console.error('Scheduled Director WhatsApp report check failed.',error));
  },60*1000,19_000);
  directorWhatsAppTimer.unref?.();
  const hierarchyWhatsAppTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'Scheduled reports',action:'Generate hierarchy report bundle'},()=>sendScheduledHierarchyReportBundles())
      .then(result=>{if(!result?.skipped)console.log('Scheduled hierarchy WhatsApp report check completed.',result)})
      .catch(error=>console.error('Scheduled hierarchy WhatsApp report check failed.',error));
  },60*1000,26_000);
  hierarchyWhatsAppTimer.unref?.();
  const workflowReminderTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'WhatsApp Integration',action:'Send workflow reminders'},()=>sendScheduledWorkflowWhatsAppReminders())
      .then(result=>{if(!result?.skipped)console.log('Scheduled workflow WhatsApp reminder check completed.',result)})
      .catch(error=>console.error('Scheduled workflow WhatsApp reminder check failed.',error));
  },60*1000,33_000);
  workflowReminderTimer.unref?.();
  const auditLogExportTimer=setStaggeredInterval(()=>{
    void runAuditedBackendProcess({module:'Audit Trail',action:'Generate two-day audit and user activity reports'},()=>sendScheduledAuditLogExports())
      .then(result=>{if(!result?.skipped)console.log('Scheduled Audit Trail export completed.',result)})
      .catch(error=>console.error('Scheduled Audit Trail export failed.',error));
  },60*1000,40_000);
  auditLogExportTimer.unref?.();
  const logRetentionTimer=setStaggeredInterval(()=>{
    if(!databaseReady)return;
    void runAuditedBackendProcess({module:'Audit Trail',action:'Automatic log clean-up'},()=>runLogRetention())
      .then(result=>{if(!result?.skipped)console.log('Automatic log clean-up completed.',result)})
      .catch(error=>console.error('Automatic log clean-up failed.',error));
  },5*60*1000,47_000);
  logRetentionTimer.unref?.();
  const adminLockAuditTimer=setStaggeredInterval(()=>void auditAdminLockIncidents().catch(error=>console.error('Scheduled CRM admin-lock audit failed.',error)),60*1000,54_000);
  adminLockAuditTimer.unref?.();
}
if(scheduledBackupsEnabled){
  const databaseBackupTimer=setStaggeredInterval(()=>{
    void runScheduledBackup()
      .then(result=>{if(!result?.skipped)console.log('Scheduled database backup completed.',result)})
      .catch(error=>console.error('Scheduled database backup failed.',error));
  },60*1000,47_000);
  databaseBackupTimer.unref?.();
}
const backupImportCleanupTimer=setStaggeredInterval(()=>{
  void prunePendingBackupImports().catch(error=>console.error('Backup import cleanup failed.',error));
},10*60*1000,23_000);
backupImportCleanupTimer.unref?.();
const expiredSessionCleanupTimer=setStaggeredInterval(()=>{
  if(databaseReady){
    void sessionStore.pruneExpired().catch(error=>console.error('Session cleanup failed.',error));
    void expireRemoteAssistanceSessions().catch(error=>console.error('Remote assistance cleanup failed.',error));
  }
},60*1000,47_000);
expiredSessionCleanupTimer.unref?.();

import { relations } from "drizzle-orm/relations";
import { brokerages, users, messages, leads, routingRules, crmConnections, smsQueue, leadSequences, followUpSequences, leadNotes, outboundWebhooks, webhookDeliveries, ownershipAuditLog, replyTemplates, notificationLogs, twilioNumberLog, featureFlags, ownerAuditLog, intakeLogs, playbooks, inAppNotifications, userNotificationPreferences, crmAgentMappings, crmTags } from "./schema";

export const usersRelations = relations(users, ({one, many}) => ({
	brokerage: one(brokerages, {
		fields: [users.brokerageId],
		references: [brokerages.id]
	}),
	messages: many(messages),
	routingRules: many(routingRules),
	leadNotes: many(leadNotes),
	ownershipAuditLogs: many(ownershipAuditLog),
	notificationLogs: many(notificationLogs),
	leads_assignedAgentId: many(leads, {
		relationName: "leads_assignedAgentId_users_id"
	}),
	leads_feedbackAgentId: many(leads, {
		relationName: "leads_feedbackAgentId_users_id"
	}),
	leads_ownershipChangedBy: many(leads, {
		relationName: "leads_ownershipChangedBy_users_id"
	}),
	inAppNotifications: many(inAppNotifications),
	userNotificationPreferences: many(userNotificationPreferences),
	crmAgentMappings: many(crmAgentMappings),
}));

export const brokeragesRelations = relations(brokerages, ({many}) => ({
	users: many(users),
	messages: many(messages),
	routingRules: many(routingRules),
	crmConnections: many(crmConnections),
	smsQueues: many(smsQueue),
	followUpSequences: many(followUpSequences),
	leadNotes: many(leadNotes),
	outboundWebhooks: many(outboundWebhooks),
	replyTemplates: many(replyTemplates),
	twilioNumberLogs: many(twilioNumberLog),
	featureFlags: many(featureFlags),
	ownerAuditLogs: many(ownerAuditLog),
	intakeLogs: many(intakeLogs),
	leads: many(leads),
	playbooks: many(playbooks),
	inAppNotifications: many(inAppNotifications),
	crmAgentMappings: many(crmAgentMappings),
	crmTags: many(crmTags),
}));

export const messagesRelations = relations(messages, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [messages.brokerageId],
		references: [brokerages.id]
	}),
	lead: one(leads, {
		fields: [messages.leadId],
		references: [leads.id]
	}),
	user: one(users, {
		fields: [messages.sentByUserId],
		references: [users.id]
	}),
}));

export const leadsRelations = relations(leads, ({one, many}) => ({
	messages: many(messages),
	smsQueues: many(smsQueue),
	leadSequences: many(leadSequences),
	leadNotes: many(leadNotes),
	ownershipAuditLogs: many(ownershipAuditLog),
	notificationLogs: many(notificationLogs),
	user_assignedAgentId: one(users, {
		fields: [leads.assignedAgentId],
		references: [users.id],
		relationName: "leads_assignedAgentId_users_id"
	}),
	brokerage: one(brokerages, {
		fields: [leads.brokerageId],
		references: [brokerages.id]
	}),
	user_feedbackAgentId: one(users, {
		fields: [leads.feedbackAgentId],
		references: [users.id],
		relationName: "leads_feedbackAgentId_users_id"
	}),
	user_ownershipChangedBy: one(users, {
		fields: [leads.ownershipChangedBy],
		references: [users.id],
		relationName: "leads_ownershipChangedBy_users_id"
	}),
	inAppNotifications: many(inAppNotifications),
}));

export const routingRulesRelations = relations(routingRules, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [routingRules.brokerageId],
		references: [brokerages.id]
	}),
	user: one(users, {
		fields: [routingRules.targetAgentId],
		references: [users.id]
	}),
}));

export const crmConnectionsRelations = relations(crmConnections, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [crmConnections.brokerageId],
		references: [brokerages.id]
	}),
}));

export const smsQueueRelations = relations(smsQueue, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [smsQueue.brokerageId],
		references: [brokerages.id]
	}),
	lead: one(leads, {
		fields: [smsQueue.leadId],
		references: [leads.id]
	}),
}));

export const leadSequencesRelations = relations(leadSequences, ({one}) => ({
	lead: one(leads, {
		fields: [leadSequences.leadId],
		references: [leads.id]
	}),
	followUpSequence: one(followUpSequences, {
		fields: [leadSequences.sequenceId],
		references: [followUpSequences.id]
	}),
}));

export const followUpSequencesRelations = relations(followUpSequences, ({one, many}) => ({
	leadSequences: many(leadSequences),
	brokerage: one(brokerages, {
		fields: [followUpSequences.brokerageId],
		references: [brokerages.id]
	}),
}));

export const leadNotesRelations = relations(leadNotes, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [leadNotes.brokerageId],
		references: [brokerages.id]
	}),
	lead: one(leads, {
		fields: [leadNotes.leadId],
		references: [leads.id]
	}),
	user: one(users, {
		fields: [leadNotes.userId],
		references: [users.id]
	}),
}));

export const outboundWebhooksRelations = relations(outboundWebhooks, ({one, many}) => ({
	brokerage: one(brokerages, {
		fields: [outboundWebhooks.brokerageId],
		references: [brokerages.id]
	}),
	webhookDeliveries: many(webhookDeliveries),
}));

export const webhookDeliveriesRelations = relations(webhookDeliveries, ({one}) => ({
	outboundWebhook: one(outboundWebhooks, {
		fields: [webhookDeliveries.webhookId],
		references: [outboundWebhooks.id]
	}),
}));

export const ownershipAuditLogRelations = relations(ownershipAuditLog, ({one}) => ({
	user: one(users, {
		fields: [ownershipAuditLog.changedBy],
		references: [users.id]
	}),
	lead: one(leads, {
		fields: [ownershipAuditLog.leadId],
		references: [leads.id]
	}),
}));

export const replyTemplatesRelations = relations(replyTemplates, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [replyTemplates.brokerageId],
		references: [brokerages.id]
	}),
}));

export const notificationLogsRelations = relations(notificationLogs, ({one}) => ({
	lead: one(leads, {
		fields: [notificationLogs.leadId],
		references: [leads.id]
	}),
	user: one(users, {
		fields: [notificationLogs.recipientUserId],
		references: [users.id]
	}),
}));

export const twilioNumberLogRelations = relations(twilioNumberLog, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [twilioNumberLog.brokerageId],
		references: [brokerages.id]
	}),
}));

export const featureFlagsRelations = relations(featureFlags, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [featureFlags.brokerageId],
		references: [brokerages.id]
	}),
}));

export const ownerAuditLogRelations = relations(ownerAuditLog, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [ownerAuditLog.brokerageId],
		references: [brokerages.id]
	}),
}));

export const intakeLogsRelations = relations(intakeLogs, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [intakeLogs.brokerageId],
		references: [brokerages.id]
	}),
}));

export const playbooksRelations = relations(playbooks, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [playbooks.brokerageId],
		references: [brokerages.id]
	}),
}));

export const inAppNotificationsRelations = relations(inAppNotifications, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [inAppNotifications.brokerageId],
		references: [brokerages.id]
	}),
	lead: one(leads, {
		fields: [inAppNotifications.leadId],
		references: [leads.id]
	}),
	user: one(users, {
		fields: [inAppNotifications.userId],
		references: [users.id]
	}),
}));

export const userNotificationPreferencesRelations = relations(userNotificationPreferences, ({one}) => ({
	user: one(users, {
		fields: [userNotificationPreferences.userId],
		references: [users.id]
	}),
}));

export const crmAgentMappingsRelations = relations(crmAgentMappings, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [crmAgentMappings.brokerageId],
		references: [brokerages.id]
	}),
	user: one(users, {
		fields: [crmAgentMappings.userId],
		references: [users.id]
	}),
}));

export const crmTagsRelations = relations(crmTags, ({one}) => ({
	brokerage: one(brokerages, {
		fields: [crmTags.brokerageId],
		references: [brokerages.id]
	}),
}));
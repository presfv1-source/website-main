import {
  getPendingSequenceSteps,
  advanceLeadSequence,
  cancelLeadSequences,
  getSequenceById,
  insertMessage,
  updateLead,
} from "@/lib/db/queries";
import { sendSms } from "@/lib/twilio";
import { canSendOutbound } from "@/lib/sms/can-send-outbound";

export interface SequenceStepResult {
  leadSequenceId: string;
  leadId: string;
  step: number;
  sent: boolean;
  error?: string;
}

export async function processPendingSequences(): Promise<SequenceStepResult[]> {
  const pending = await getPendingSequenceSteps();
  const results: SequenceStepResult[] = [];

  for (const row of pending) {
    const { leadSequence, sequence, lead } = row;
    const steps = (sequence.steps ?? []) as { delayMinutes: number; messageTemplate: string }[];
    const currentStep = leadSequence.currentStep;

    if (currentStep >= steps.length) {
      await advanceLeadSequence(leadSequence.id, currentStep, steps.length);
      results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: false, error: "No more steps" });
      continue;
    }

    if (lead.optedOut) {
      await cancelLeadSequences(lead.id);
      results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: false, error: "Lead opted out" });
      continue;
    }

    if (!lead.consentedAt) {
      results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: false, error: "No consent for automated messages" });
      continue;
    }

    const stepDef = steps[currentStep];
    const messageBody = interpolateTemplate(stepDef.messageTemplate, {
      leadName: lead.name ?? "",
      leadPhone: lead.phone,
    });

    try {
      const brokerage = await import("../db/queries").then(q => q.getBrokerageById(lead.brokerageId));
      const fromNumber = brokerage?.twilioFromNumber ?? undefined;

      if (brokerage?.messagingPaused) {
        results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: false, error: "Brokerage messaging paused" });
        continue;
      }

      const gate = await canSendOutbound({
        leadId: lead.id,
        brokerageId: lead.brokerageId,
        sendingNumber: brokerage?.twilioFromNumber ?? null,
      });
      if (!gate.allowed) {
        console.warn(`[sequences] gate_drop reason=${gate.reason} brokerageId=${lead.brokerageId} leadId=${lead.id}`);
        results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: false, error: `blocked: ${gate.reason}` });
        continue;
      }

      const smsResult = await sendSms({
        to: lead.phone,
        body: messageBody,
        from: fromNumber,
        messagingServiceSid: brokerage?.twilioMessagingServiceSid ?? null,
        leadId: lead.id,
      });

      await insertMessage({
        leadId: lead.id,
        brokerageId: lead.brokerageId,
        direction: "outbound",
        body: smsResult.body ?? messageBody,
        fromNumber: fromNumber,
        toNumber: lead.phone,
        twilioSid: smsResult.sid,
        isAiGenerated: false,
      });

      await updateLead(lead.id, { lastContactAt: new Date(), status: "contacted" });

      const nextStep = currentStep + 1;
      const nextDelayMinutes = nextStep < steps.length ? steps[nextStep].delayMinutes : undefined;
      await advanceLeadSequence(leadSequence.id, nextStep, steps.length, nextDelayMinutes);

      results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: true });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error(`[sequences] Failed to process step ${currentStep} for lead ${lead.id}:`, errorMsg);
      results.push({ leadSequenceId: leadSequence.id, leadId: lead.id, step: currentStep, sent: false, error: errorMsg });
    }
  }

  return results;
}

export async function pauseSequencesOnReply(leadId: string): Promise<void> {
  await cancelLeadSequences(leadId);
}

function interpolateTemplate(template: string, vars: Record<string, string>): string {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] ?? "");
}

export const DEFAULT_SEQUENCES = [
  {
    name: "New Lead Follow-Up",
    steps: [
      { delayMinutes: 1440, messageTemplate: "Hi {{leadName}}, just checking in! We'd love to help you with your real estate needs. What questions can we answer for you?" },
      { delayMinutes: 4320, messageTemplate: "Hi {{leadName}}, we haven't heard back from you. Are you still interested in buying or selling? We're here to help!" },
      { delayMinutes: 10080, messageTemplate: "Hi {{leadName}}, this is our final follow-up. If you're still looking for real estate help, don't hesitate to reach out. We'd love to assist!" },
    ],
  },
  {
    name: "Re-Engagement",
    steps: [
      { delayMinutes: 20160, messageTemplate: "Hi {{leadName}}, it's been a while! Are you still thinking about your real estate goals? We'd love to reconnect." },
      { delayMinutes: 43200, messageTemplate: "Hi {{leadName}}, just wanted to check in one last time. The market has been moving — let us know if we can help!" },
    ],
  },
];

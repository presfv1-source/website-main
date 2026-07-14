import Link from "next/link";
import type { Metadata } from "next";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "Privacy policy for LeadHandler.ai — how we collect, use, and protect your data.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />

      <section className="py-16 md:py-20 bg-[var(--off)]">
        <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
          <SectionLabel className="mb-3">Legal</SectionLabel>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-[-0.5px] text-[var(--ink)]">
            Privacy Policy
          </h1>
          <p className="mt-4 text-[var(--muted)] text-base sm:text-lg leading-relaxed">
            Last updated: June 30, 2026
          </p>
        </div>
      </section>

      <main className={cn(CONTAINER, PAGE_PADDING, "flex-1 py-16 md:py-24 max-w-3xl mx-auto")}>
        <article className="space-y-8 text-[15px] text-[var(--muted)] leading-relaxed">
          <p>
            <strong className="text-[var(--ink)]">LeadHandler.ai</strong> (&ldquo;LeadHandler,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;) is operated by LeadHandler LLC. This Privacy Policy describes how we collect, use, disclose, and protect your information when you visit our website at https://leadhandler.ai, use our platform, or interact with our SMS messaging services.
          </p>
          <p>By using our services, you consent to the practices described in this Privacy Policy.</p>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">1. Information We Collect</h2>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Information You Provide Directly</h3>
            <p>When you create an account, subscribe to our services, or contact us, we may collect:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Account information:</strong> name, email address, phone number, brokerage name, and business address</li>
              <li><strong className="text-[var(--ink)]">Payment information:</strong> credit card details and billing address (processed securely through Stripe; we do not store full card numbers)</li>
              <li><strong className="text-[var(--ink)]">Team information:</strong> names, email addresses, and phone numbers of agents you add to your brokerage account</li>
              <li><strong className="text-[var(--ink)]">Business information:</strong> brokerage market area, specialties, and CRM integration details</li>
            </ul>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Information Collected Through Our Voice and SMS Services</h3>
            <p>LeadHandler provides AI-powered lead qualification services via voice calls and SMS on behalf of real estate brokerages. When a lead (prospective buyer or seller) communicates with our platform, we collect:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Phone number</strong> of the lead</li>
              <li><strong className="text-[var(--ink)]">Voice call recordings and transcripts</strong> of conversations between the lead and our AI voice assistant</li>
              <li><strong className="text-[var(--ink)]">SMS message content</strong> exchanged between the lead and our AI assistant</li>
              <li><strong className="text-[var(--ink)]">Lead qualification data</strong> extracted during voice and text conversations, including: stated budget, location preferences, buying or selling timeline, financing status, and intent level</li>
              <li><strong className="text-[var(--ink)]">Consent records:</strong> timestamps and method of opt-in for communications</li>
              <li><strong className="text-[var(--ink)]">Opt-out records:</strong> if a lead requests to stop receiving messages or calls</li>
            </ul>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Information Collected Automatically</h3>
            <p>When you use our website or platform, we automatically collect:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Device and browser information:</strong> IP address, browser type, operating system</li>
              <li><strong className="text-[var(--ink)]">Usage data:</strong> pages visited, features used, time spent on the platform</li>
              <li><strong className="text-[var(--ink)]">Cookies and similar technologies:</strong> to maintain sessions and improve user experience</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">2. How We Use Your Information</h2>
            <p>We use the information we collect to:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Provide, maintain, and improve our services</li>
              <li>Process transactions and manage your subscription</li>
              <li>Send AI-powered SMS messages to leads on behalf of your brokerage</li>
              <li>Qualify and score leads based on their responses</li>
              <li>Route qualified leads to appropriate agents</li>
              <li>Generate performance analytics and reports for your brokerage</li>
              <li>Send you service-related communications (billing confirmations, product updates, support responses)</li>
              <li>Comply with legal obligations</li>
            </ul>
            <p className="mt-3">We use AI to analyze voice calls and SMS conversations solely to qualify leads (budget, timeline, area, intent, readiness) and secure a next step (consult/callback) on behalf of the brokerage.</p>
            <p className="mt-3">We process voice call transcripts and SMS conversations solely to provide lead handling services on behalf of subscribed brokerages. We do not use voice or SMS content for advertising, marketing to leads on our own behalf, or any purpose unrelated to the lead qualification and routing services described herein.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">3. SMS Messaging Terms</h2>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Consent for SMS Communications</h3>
            <p>LeadHandler sends SMS messages to leads on behalf of subscribed real estate brokerages. Leads provide consent to receive SMS messages through one or more of the following methods:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Web form opt-in:</strong> By submitting their phone number through a brokerage&apos;s website, landing page, or lead capture form that includes SMS consent language</li>
              <li><strong className="text-[var(--ink)]">CRM-originated leads:</strong> When a lead&apos;s information is sent to LeadHandler from a connected CRM (such as Follow Up Boss) where the lead previously provided consent to be contacted</li>
              <li><strong className="text-[var(--ink)]">Inbound SMS:</strong> By texting the brokerage&apos;s LeadHandler phone number first, thereby initiating the conversation</li>
              <li><strong className="text-[var(--ink)]">Third-party lead providers:</strong> Through lead sources such as Zillow, Realtor.com, or Facebook Lead Ads where leads have consented to be contacted by real estate professionals</li>
            </ul>
            <p className="mt-3">All voice calls and SMS conversations are processed by AI to provide instant qualification and next-step commitment services.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Message Frequency</h3>
            <p>Message frequency varies based on the nature of the conversation. Leads can expect to receive automated SMS messages during the qualification process, which typically involves 3 to 10 messages per conversation. Follow-up messages may be sent if a lead does not respond, up to a maximum of 4 follow-up attempts over a 14-day period. Leads will not receive more than 5 messages per day from our system.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Message and Data Rates</h3>
            <p>Message and data rates may apply. Carriers are not liable for delayed or undelivered messages.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Opt-Out</h3>
            <p>Leads may opt out of receiving SMS messages at any time by replying <strong className="text-[var(--ink)]">STOP</strong> to any message received from a LeadHandler number. Upon receiving a STOP request, we will send one final confirmation message and immediately cease all automated messaging to that phone number. Leads may also text <strong className="text-[var(--ink)]">UNSUBSCRIBE</strong>, <strong className="text-[var(--ink)]">CANCEL</strong>, <strong className="text-[var(--ink)]">END</strong>, or <strong className="text-[var(--ink)]">QUIT</strong> to opt out.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Help</h3>
            <p>For help with our SMS services, leads may reply <strong className="text-[var(--ink)]">HELP</strong> to any message, or contact us at <a href="mailto:support@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">support@leadhandler.ai</a>.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Opting Back In</h3>
            <p>Leads who have previously opted out may opt back in by texting <strong className="text-[var(--ink)]">START</strong> to the same number.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">No Sharing of Mobile Information</h3>
            <p><strong className="text-[var(--ink)]">We will never share, sell, rent, or disclose mobile phone numbers or SMS opt-in data with any third parties or affiliates for marketing or promotional purposes.</strong> This applies to all mobile information collected through our SMS messaging services. Mobile opt-in consent data will not be shared with any third parties at any time.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">4. How We Share Your Information</h2>
            <p>We do not sell your personal information. We may share information in the following limited circumstances:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">With your brokerage:</strong> Lead conversation data, qualification results, and scores are shared with the brokerage account that the lead is associated with, and with agents assigned to that lead</li>
              <li><strong className="text-[var(--ink)]">Service providers:</strong> We use third-party services to operate our platform, including:
                <ul className="list-disc pl-6 mt-1 space-y-1">
                  <li><strong className="text-[var(--ink)]">Twilio</strong> for SMS messaging</li>
                  <li><strong className="text-[var(--ink)]">OpenAI</strong> for AI-powered conversation processing</li>
                  <li><strong className="text-[var(--ink)]">Retell</strong> for voice AI and call processing</li>
                  <li><strong className="text-[var(--ink)]">Google Workspace APIs</strong> for optional calendar connection and scheduling workflows</li>
                  <li><strong className="text-[var(--ink)]">Stripe</strong> for payment processing</li>
                  <li><strong className="text-[var(--ink)]">Clerk</strong> for authentication</li>
                </ul>
                These providers only receive the information necessary to perform their services and are contractually required to protect it
              </li>
              <li><strong className="text-[var(--ink)]">Legal requirements:</strong> We may disclose information if required by law, regulation, or legal process</li>
              <li><strong className="text-[var(--ink)]">Business transfers:</strong> In connection with a merger, acquisition, or sale of assets, your information may be transferred as part of that transaction</li>
            </ul>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Google Workspace API Data and Limited Use</h3>
            <p>
              If you connect Google Calendar or another Google Workspace integration, LeadHandler uses Google Workspace API data only to provide the connected scheduling and workflow features you authorize. LeadHandler does not sell Google Workspace API data, use it for advertising, or use it to develop, improve, or train generalized AI or machine learning models.
            </p>
            <p>
              LeadHandler&apos;s use and transfer of information received from Google Workspace APIs will adhere to the{" "}
              <a href="https://developers.google.com/terms/api-services-user-data-policy" className="font-medium text-[var(--ink)] hover:underline" target="_blank" rel="noreferrer">
                Google API Services User Data Policy
              </a>
              , including the Limited Use requirements.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">5. Data Retention</h2>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Account data:</strong> Retained for the duration of your active subscription and for 30 days after cancellation</li>
              <li><strong className="text-[var(--ink)]">Lead conversation data:</strong> Retained for the duration of the brokerage&apos;s active subscription. Brokerages may request deletion of specific lead data at any time</li>
              <li><strong className="text-[var(--ink)]">SMS opt-out records:</strong> Retained indefinitely to ensure we never message an opted-out lead</li>
              <li><strong className="text-[var(--ink)]">Payment records:</strong> Retained as required for tax and accounting purposes</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">6. Data Security</h2>
            <p>We implement appropriate technical and organizational measures to protect your information, including:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Encrypted data transmission (TLS/SSL)</li>
              <li>Encrypted storage of sensitive credentials (API keys, payment tokens)</li>
              <li>Role-based access controls ensuring agents only access their assigned leads</li>
              <li>Brokerage-level data isolation preventing cross-brokerage data access</li>
              <li>Regular security reviews</li>
            </ul>
            <p>While we strive to protect your information, no method of electronic storage or transmission is completely secure, and we cannot guarantee absolute security.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">7. Your Rights</h2>
            <p>Depending on your location, you may have the right to:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Access</strong> the personal information we hold about you</li>
              <li><strong className="text-[var(--ink)]">Correct</strong> inaccurate personal information</li>
              <li><strong className="text-[var(--ink)]">Delete</strong> your personal information (subject to legal retention requirements)</li>
              <li><strong className="text-[var(--ink)]">Opt out</strong> of SMS communications at any time by texting STOP</li>
              <li><strong className="text-[var(--ink)]">Export</strong> your data in a portable format</li>
            </ul>
            <p>
              To exercise these rights, contact us at{" "}
              <a href="mailto:support@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">support@leadhandler.ai</a>.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">8. Children&apos;s Privacy</h2>
            <p>Our services are not directed to individuals under the age of 18. We do not knowingly collect personal information from children. If we learn that we have collected information from a child under 18, we will delete it promptly.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">9. Third-Party Links</h2>
            <p>Our website may contain links to third-party websites or services. We are not responsible for the privacy practices of these third parties. We encourage you to review their privacy policies before providing any personal information.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">10. Changes to This Privacy Policy</h2>
            <p>We may update this Privacy Policy from time to time. We will notify you of material changes by posting the updated policy on our website with a revised &ldquo;Last Updated&rdquo; date. Your continued use of our services after changes are posted constitutes acceptance of the revised policy.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">11. Contact Us</h2>
            <p>If you have questions about this Privacy Policy or our data practices, contact us at:</p>
            <p>
              <strong className="text-[var(--ink)]">LeadHandler LLC</strong><br />
              Email: <a href="mailto:support@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">support@leadhandler.ai</a><br />
              Legal inquiries: <a href="mailto:legal@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">legal@leadhandler.ai</a><br />
              Website: <Link href="/" className="font-medium text-[var(--ink)] hover:underline">https://leadhandler.ai</Link>
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">12. California Residents</h2>
            <p>If you are a California resident, you have additional rights under the California Consumer Privacy Act (CCPA), including the right to know what personal information we collect, the right to request deletion, and the right to opt out of the sale of personal information. We do not sell personal information. To exercise your CCPA rights, contact us at <a href="mailto:support@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">support@leadhandler.ai</a>.</p>
          </section>

          <section className="space-y-3 pt-4 border-t border-[var(--border)]">
            <h2 className="text-lg font-semibold text-[var(--ink)]">13. Consumer Inquiry Data &amp; SMS Consent</h2>
            <p>
              LeadHandler LLC collects contact information and real estate inquiry details (such as name, phone number, email, preferred area, timeline, and interest type) to respond to consumer real estate inquiries and coordinate follow-up, including appointment scheduling, on behalf of licensed real estate professionals.
            </p>
            <p>
              <strong className="text-[var(--ink)]">Mobile phone numbers and SMS opt-in data collected through our inquiry forms will not be sold, rented, or shared with third parties or affiliates for marketing or promotional purposes.</strong>
            </p>
            <p>
              Users who have opted in to receive SMS messages may opt out at any time by replying <strong className="text-[var(--ink)]">STOP</strong> to any message. For assistance, reply <strong className="text-[var(--ink)]">HELP</strong> or contact us at <a href="mailto:support@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">support@leadhandler.ai</a>.
            </p>
          </section>

          <section className="space-y-3 pt-4 border-t border-[var(--border)]">
            <h2 className="text-lg font-semibold text-[var(--ink)]">14. SMS Program Summary</h2>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Program name:</strong> LeadHandler AI SMS Lead Qualification</li>
              <li><strong className="text-[var(--ink)]">Purpose:</strong> Automated AI-powered SMS lead qualification and routing for real estate brokerages</li>
              <li><strong className="text-[var(--ink)]">Message frequency:</strong> Varies; typically 3-10 messages per qualification conversation, with up to 4 follow-up messages over 14 days. No more than 5 messages per day.</li>
              <li><strong className="text-[var(--ink)]">Message and data rates may apply</strong></li>
              <li><strong className="text-[var(--ink)]">Opt-out:</strong> Reply STOP to any message to unsubscribe</li>
              <li><strong className="text-[var(--ink)]">Help:</strong> Reply HELP or email <a href="mailto:support@leadhandler.ai" className="font-medium text-[var(--ink)] hover:underline">support@leadhandler.ai</a></li>
              <li><strong className="text-[var(--ink)]">No mobile opt-in data will be shared with third parties or affiliates for marketing or promotional purposes at any time</strong></li>
            </ul>
          </section>
        </article>
      </main>

      <Footer />
    </div>
  );
}

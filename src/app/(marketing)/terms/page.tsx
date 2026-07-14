import Link from "next/link";
import type { Metadata } from "next";
import { Navbar } from "@/components/marketing/Navbar";
import { Footer } from "@/components/marketing/Footer";
import { SectionLabel } from "@/components/marketing/SectionLabel";
import { CONTAINER, PAGE_PADDING } from "@/lib/ui";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "Terms of service for LeadHandler.ai — read our usage policies and agreements.",
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-transparent">
      <Navbar />

      <section className="py-16 md:py-20 bg-[var(--off)]">
        <div className={cn(CONTAINER, PAGE_PADDING, "text-center max-w-2xl mx-auto")}>
          <SectionLabel className="mb-3">Legal</SectionLabel>
          <h1 className="text-3xl md:text-4xl font-extrabold tracking-[-0.5px] text-[var(--ink)]">
            Terms of Service
          </h1>
          <p className="mt-4 text-[var(--muted)] text-base sm:text-lg leading-relaxed">
            Last updated: March 6, 2026
          </p>
        </div>
      </section>

      <main className={cn(CONTAINER, PAGE_PADDING, "flex-1 py-16 md:py-24 max-w-3xl mx-auto")}>
        <article className="space-y-8 text-[15px] text-[var(--muted)] leading-relaxed">
          <p>
            These Terms of Service (&ldquo;Terms&rdquo;) govern your access to and use of the LeadHandler.ai platform, website, and services (collectively, &ldquo;Services&rdquo;) provided by LeadHandler LLC (&ldquo;LeadHandler,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;). By accessing or using our Services, you agree to be bound by these Terms.
          </p>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">1. Acceptance of Terms</h2>
            <p>
              By creating an account, subscribing to a plan, or otherwise using our Services, you acknowledge that you have read, understood, and agree to be bound by these Terms and our{" "}
              <Link href="/privacy" className="font-medium text-blue-400 hover:underline">Privacy Policy</Link>.
              If you are using our Services on behalf of a business or organization, you represent that you have authority to bind that entity to these Terms.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">2. Description of Services</h2>
            <p>LeadHandler.ai provides an AI-powered SMS lead qualification and routing platform for real estate brokerages. Our Services include:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">AI SMS lead qualification:</strong> Automated text message conversations with inbound leads to determine their intent, budget, timeline, location preferences, and readiness</li>
              <li><strong className="text-[var(--ink)]">Lead scoring:</strong> Deterministic scoring of leads on a 0-100 scale based on qualification data</li>
              <li><strong className="text-[var(--ink)]">Lead routing:</strong> Automated or manual assignment of qualified leads to agents within your brokerage</li>
              <li><strong className="text-[var(--ink)]">Conversation management:</strong> A shared inbox for viewing and managing AI and agent conversations with leads</li>
              <li><strong className="text-[var(--ink)]">Performance analytics:</strong> Dashboards and reports showing lead volume, qualification rates, agent performance, and source effectiveness</li>
              <li><strong className="text-[var(--ink)]">Integrations:</strong> Connections with CRMs and lead sources via webhooks, API, or native integrations</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">3. Account Registration</h2>
            <p>To use our Services, you must create an account and provide accurate, complete information. You are responsible for:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Maintaining the confidentiality of your account credentials</li>
              <li>All activity that occurs under your account</li>
              <li>Ensuring that all agents and users added to your account comply with these Terms</li>
              <li>Promptly notifying us of any unauthorized access to your account</li>
            </ul>
            <p>You must be at least 18 years old to create an account.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">4. Subscription Plans and Billing</h2>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Plans</h3>
            <p>We offer the following subscription plan:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Pro ($2,000/month base):</strong> AI lead qualification (24/7 SMS), automatic lead routing (round-robin, broker-only, rules-based), human takeover, stale lead rescue, full performance analytics, lead scoring, CRM sync (Follow Up Boss, kvCORE, Sierra Interactive), 1 dedicated SMS number, and 5 included agent seats. Additional agents are $397/month each unless otherwise agreed in writing.</li>
            </ul>
            <p>Plan features and pricing are subject to change. We will provide at least 30 days notice before any price changes take effect for existing subscribers.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Free Trial</h3>
            <p>New subscribers may be eligible for a 14-day free trial with full Pro features. A valid payment method is required to start a trial. If you do not cancel or select a different plan before the trial ends, your payment method will be automatically charged for the plan you selected.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Billing</h3>
            <p>Subscriptions are billed monthly in advance. All fees are non-refundable except as required by law. If your payment fails, we will attempt to retry and notify you. If payment remains unsuccessful for 7 or more days, we may suspend your access to the Services.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Cancellation</h3>
            <p>You may cancel your subscription at any time from your account settings. Upon cancellation:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>You will retain access to the Services until the end of your current billing period</li>
              <li>No further charges will be made after the current period ends</li>
              <li>Your data will be retained for 30 days after cancellation, after which it may be permanently deleted</li>
              <li>Your dedicated SMS phone number will be released</li>
            </ul>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Refunds</h3>
            <p>We do not offer refunds for partial months of service. If you believe you were charged in error, contact us at <a href="mailto:support@leadhandler.ai" className="font-medium text-blue-400 hover:underline">support@leadhandler.ai</a> within 30 days of the charge.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">5. SMS Messaging Terms</h2>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Overview</h3>
            <p>LeadHandler sends SMS messages to leads on behalf of your brokerage using AI-powered conversations. By using our Services, you authorize us to send SMS messages from your dedicated LeadHandler phone number to leads associated with your brokerage.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Your Responsibilities</h3>
            <p>As a subscriber, you are responsible for:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Ensuring that leads have provided appropriate consent to receive SMS messages before their information is submitted to LeadHandler</li>
              <li>Complying with all applicable laws and regulations regarding SMS communications, including the Telephone Consumer Protection Act (TCPA) and regulations enforced by the Federal Communications Commission (FCC)</li>
              <li>Not submitting phone numbers of individuals who have not consented to receive text messages</li>
              <li>Honoring opt-out requests from leads promptly</li>
            </ul>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Our Compliance Measures</h3>
            <p>LeadHandler implements the following compliance measures:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li><strong className="text-[var(--ink)]">Opt-out handling:</strong> We automatically process STOP, UNSUBSCRIBE, CANCEL, END, and QUIT keywords and immediately cease messaging</li>
              <li><strong className="text-[var(--ink)]">Consent tracking:</strong> We record when and how each lead opted in to receive messages</li>
              <li><strong className="text-[var(--ink)]">Time-of-day restrictions:</strong> We do not send automated first messages outside of 8:00 AM to 8:00 PM in the applicable timezone</li>
              <li><strong className="text-[var(--ink)]">Message frequency limits:</strong> We limit automated messages to no more than 5 per day per lead</li>
              <li><strong className="text-[var(--ink)]">Opt-in confirmation:</strong> First messages identify the brokerage name and provide context for the conversation</li>
            </ul>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Message and Data Rates</h3>
            <p>Standard message and data rates may apply to leads who receive SMS messages. LeadHandler is not responsible for any charges incurred by leads from their mobile carrier.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">No Sharing of Mobile Data</h3>
            <p><strong className="text-[var(--ink)]">We will never share, sell, rent, or disclose mobile phone numbers or SMS opt-in data with third parties or affiliates for marketing or promotional purposes.</strong> Mobile opt-in consent data will not be shared with any third parties at any time.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">6. Acceptable Use</h2>
            <p>You agree not to use our Services to:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Send unsolicited messages (spam) or messages to individuals who have not provided consent</li>
              <li>Submit false, misleading, or inaccurate lead information</li>
              <li>Violate any applicable law, regulation, or industry standard</li>
              <li>Attempt to gain unauthorized access to our systems, other users&apos; accounts, or other brokerages&apos; data</li>
              <li>Interfere with or disrupt the integrity or performance of our Services</li>
              <li>Reverse engineer, decompile, or disassemble any aspect of our Services</li>
              <li>Use our Services for any purpose other than real estate lead qualification and management</li>
              <li>Resell or redistribute our Services without our written permission</li>
            </ul>
            <p>We reserve the right to suspend or terminate your account for violation of these Terms.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">7. Intellectual Property</h2>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Our Property</h3>
            <p>The LeadHandler platform, including its software, design, content, AI models, and documentation, is owned by LeadHandler LLC and protected by intellectual property laws. You are granted a limited, non-exclusive, non-transferable license to use our Services for the duration of your subscription.</p>

            <h3 className="text-[15px] font-semibold text-[var(--ink)] mt-4">Your Data</h3>
            <p>You retain ownership of all data you submit to our platform, including brokerage information, agent details, and lead data. You grant us a limited license to use this data solely to provide and improve our Services.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">8. AI-Generated Content</h2>
            <p>Our Services use artificial intelligence to generate SMS responses to leads. While we strive for accuracy and quality:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>AI-generated messages may occasionally contain errors or inaccuracies</li>
              <li>AI responses do not constitute professional real estate advice</li>
              <li>You are responsible for reviewing AI conversations and intervening when necessary</li>
              <li>We do not guarantee specific outcomes from AI-generated conversations</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">9. Data Security and Privacy</h2>
            <p>
              We implement commercially reasonable security measures to protect your data, including encryption, access controls, and brokerage-level data isolation. For full details on how we collect, use, and protect your information, please review our{" "}
              <Link href="/privacy" className="font-medium text-blue-400 hover:underline">Privacy Policy</Link>.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">10. Service Availability</h2>
            <p>We strive to maintain high availability of our Services but do not guarantee uninterrupted access. We are not liable for:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Temporary service interruptions due to maintenance, updates, or circumstances beyond our control</li>
              <li>Delays or failures in SMS delivery caused by carriers, Twilio, or network issues</li>
              <li>Third-party service outages (including Twilio, OpenAI, or Stripe)</li>
            </ul>
            <p>We will make reasonable efforts to notify you of planned maintenance in advance.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">11. Limitation of Liability</h2>
            <p className="uppercase text-xs tracking-wide">
              To the maximum extent permitted by law, LeadHandler LLC shall not be liable for any indirect, incidental, special, consequential, or punitive damages, including but not limited to loss of profits, data, business opportunities, or goodwill, arising out of or in connection with your use of our Services.
            </p>
            <p className="uppercase text-xs tracking-wide">
              Our total liability for any claims arising from these Terms or your use of our Services shall not exceed the amount you paid to us in the 12 months preceding the claim.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">12. Indemnification</h2>
            <p>You agree to indemnify and hold harmless LeadHandler LLC, its officers, employees, and agents from any claims, damages, losses, or expenses (including reasonable attorneys&apos; fees) arising from:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Your use of our Services</li>
              <li>Your violation of these Terms</li>
              <li>Your violation of any applicable law or regulation</li>
              <li>Any SMS messages sent through your account</li>
              <li>Any claims by leads or third parties related to messages sent on your behalf</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">13. Termination</h2>
            <p>We may suspend or terminate your access to our Services if:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>You violate these Terms</li>
              <li>Your payment is overdue for more than 7 days</li>
              <li>You use our Services for illegal or unauthorized purposes</li>
              <li>Required to do so by law</li>
            </ul>
            <p>Upon termination:</p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Your access to the Services will cease immediately (or at the end of the billing period, in the case of voluntary cancellation)</li>
              <li>Your dedicated SMS number will be released</li>
              <li>Your data will be retained for 30 days, then permanently deleted</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">14. Dispute Resolution</h2>
            <p>Any disputes arising from these Terms or your use of our Services shall be resolved through binding arbitration in accordance with the rules of the American Arbitration Association. The arbitration shall take place in Harris County, Texas. You agree to waive your right to a jury trial and to participate in class action lawsuits.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">15. Changes to Terms</h2>
            <p>We may update these Terms from time to time. We will notify you of material changes by email or through the platform. Your continued use of our Services after changes take effect constitutes acceptance of the revised Terms.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">16. Governing Law</h2>
            <p>These Terms are governed by the laws of the State of Texas, without regard to conflict of law principles.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">17. Severability</h2>
            <p>If any provision of these Terms is found to be unenforceable, the remaining provisions shall continue in full force and effect.</p>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-[var(--ink)]">18. Entire Agreement</h2>
            <p>
              These Terms, together with our{" "}
              <Link href="/privacy" className="font-medium text-blue-400 hover:underline">Privacy Policy</Link>,
              constitute the entire agreement between you and LeadHandler LLC regarding your use of our Services.
            </p>
          </section>

          <section className="space-y-3 pt-4 border-t border-[var(--border)]">
            <h2 className="text-lg font-semibold text-[var(--ink)]">19. LeadHandler Real Estate Inquiry Updates</h2>
            <p>
              <strong className="text-[var(--ink)]">Program Name:</strong> LeadHandler Real Estate Inquiry Updates
            </p>
            <p>
              By opting in, you agree to receive conversational SMS messages from LeadHandler LLC related to your real estate inquiry, follow-up questions, appointment coordination, and customer support.
            </p>
            <ul className="list-disc pl-6 space-y-1.5">
              <li>Message frequency varies</li>
              <li>Message and data rates may apply</li>
              <li>Reply <strong className="text-[var(--ink)]">STOP</strong> to unsubscribe from messages at any time</li>
              <li>Reply <strong className="text-[var(--ink)]">HELP</strong> for help</li>
              <li>Contact: <a href="mailto:support@leadhandler.ai" className="font-medium text-blue-400 hover:underline">support@leadhandler.ai</a></li>
            </ul>
          </section>

          <section className="space-y-3 pt-4 border-t border-[var(--border)]">
            <h2 className="text-lg font-semibold text-[var(--ink)]">20. Contact Us</h2>
            <p>If you have questions about these Terms, contact us at:</p>
            <p>
              <strong className="text-[var(--ink)]">LeadHandler LLC</strong><br />
              Email: <a href="mailto:support@leadhandler.ai" className="font-medium text-blue-400 hover:underline">support@leadhandler.ai</a><br />
              Legal inquiries: <a href="mailto:legal@leadhandler.ai" className="font-medium text-blue-400 hover:underline">legal@leadhandler.ai</a><br />
              Website: <Link href="/" className="font-medium text-blue-400 hover:underline">https://leadhandler.ai</Link>
            </p>
          </section>
        </article>
      </main>

      <Footer />
    </div>
  );
}

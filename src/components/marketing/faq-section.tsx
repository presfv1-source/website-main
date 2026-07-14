"use client";

import { useState } from "react";

const FAQ_ITEMS = [
  {
    q: "Does this replace my agents?",
    a: "No. Your agents handle the relationships. LeadHandler handles the first reply, qualification, and handoff so they only talk to leads that are ready to move.",
  },
  {
    q: "Can we use it per listing?",
    a: "Yes. You can connect lead sources per listing. All inbound leads route through your shared brokerage number.",
  },
  {
    q: "How fast is setup?",
    a: "Most brokerages are live in under an hour. One number, your routing rules, done. No technical skills required.",
  },
  {
    q: "Where is this available?",
    a: "LeadHandler works with brokerages nationwide. Sign up and your team can be live in minutes.",
  },
  {
    q: "What does it cost?",
    a: "LeadHandler Pro is $2,000/mo base for 5 agents, plus $397/mo for each additional agent. See /pricing for details.",
  },
  {
    q: "Does the lead know it's automated?",
    a: "Yes. LeadHandler identifies the AI assistant in the first message and includes opt-out language for compliant business texting.",
  },
];

export function FaqSection() {
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  return (
    <section id="faq" className="py-12 md:py-20 px-4 sm:px-8 bg-[var(--white)]" aria-labelledby="faq-heading">
      <div className="mx-auto max-w-[1100px]">
        <div className="text-center mb-12">
          <div className="mb-3.5 inline-block text-[11px] font-bold uppercase tracking-widest text-[var(--subtle)]">
            FAQ
          </div>
          <h2
            id="faq-heading"
            className="text-3xl md:text-4xl font-bold leading-[1.08] text-[var(--ink)]"
            style={{ letterSpacing: "-1.2px" }}
          >
            In case you missed anything.
          </h2>
        </div>
        <div className="max-w-[660px] mx-auto">
          {FAQ_ITEMS.map((item, i) => {
            const isOpen = openIndex === i;
            return (
              <div
                key={item.q}
                className="border-b border-[var(--border)] first:border-t first:border-t-[var(--border)]"
              >
                <button
                  type="button"
                  onClick={() => setOpenIndex(isOpen ? null : i)}
                  className="flex w-full items-center justify-between gap-4 py-5 text-left"
                >
                  <span className="text-base font-semibold text-[var(--ink)]">{item.q}</span>
                  <span className="text-xl text-[var(--subtle)]">{isOpen ? "-" : "+"}</span>
                </button>
                {isOpen && (
                  <p className="pb-5 text-sm leading-6 text-[var(--muted)]">{item.a}</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

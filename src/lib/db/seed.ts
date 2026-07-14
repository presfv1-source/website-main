import { db } from "./index";
import { brokerages, users, leads, messages, routingRules, replyTemplates, leadNotes } from "./schema";
import { eq } from "drizzle-orm";

function randomInt(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomFrom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function genPhone(index: number) {
  const area = [512, 737, 210, 830, 361, 956, 915, 432, 806, 940];
  const a = area[index % area.length];
  return `+1${a}${300 + (index * 13) % 700}${1000 + (index * 37) % 9000}`;
}

function minutesAgo(m: number): Date {
  return new Date(Date.now() - m * 60_000);
}

function hoursAgo(h: number, extraMin = 0): Date {
  return new Date(Date.now() - h * 3_600_000 - extraMin * 60_000);
}

function daysAgo(d: number, h = 0, m = 0): Date {
  return new Date(Date.now() - d * 86_400_000 - h * 3_600_000 - m * 60_000);
}

const TWILIO_FROM = "+15128650000";

const AREAS = [
  "Austin", "Round Rock", "Cedar Park", "Georgetown", "Pflugerville",
  "Leander", "Dripping Springs", "Lakeway", "Buda", "Kyle",
  "San Marcos", "New Braunfels", "Bastrop", "Hutto", "Liberty Hill",
];

const BUDGETS = [
  "$250k-$350k", "$300k-$400k", "$400k-$500k", "$500k-$650k",
  "$650k-$800k", "$800k-$1M", "$1M+", "$350k-$500k", "$200k-$300k",
];

const TIMELINES = [
  "ASAP", "1-2 months", "2-3 months", "3-6 months",
  "Within 30 days", "Flexible", "60 days", "Next quarter",
];

const SOURCES = ["zillow", "realtor", "direct", "facebook", "google", "referral", "website", "sms"];

interface LeadSpec {
  firstName: string;
  lastName: string;
  status: "new" | "contacted" | "qualified" | "assigned" | "needs_action" | "dead";
  source: string;
  area: string;
  budget: string;
  timeline: string;
  aiScore: number;
  aiSummary: string | null;
  needsActionReason?: string;
  createdAt: Date;
  msgs: { dir: "inbound" | "outbound"; body: string; isAi: boolean; offsetSec: number; agentId?: boolean }[];
  needsHuman?: boolean;
  assignedAgentIndex?: number;
}

function buildNewLeads(): LeadSpec[] {
  return [
    {
      firstName: "Rachel", lastName: "Thompson", status: "new", source: "zillow", area: "Austin", budget: "$400k-$500k", timeline: "", aiScore: 35,
      aiSummary: null, createdAt: minutesAgo(8),
      msgs: [
        { dir: "inbound", body: "Hi, I saw a listing on Zillow for a 3-bed in Austin. Is it still available?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey rachel. are you looking to buy?", isAi: true, offsetSec: 22 },
      ],
    },
    {
      firstName: "Marcus", lastName: "Garcia", status: "new", source: "realtor", area: "Round Rock", budget: "$300k-$400k", timeline: "", aiScore: 30,
      aiSummary: null, createdAt: minutesAgo(35),
      msgs: [
        { dir: "inbound", body: "Looking at homes in Round Rock area", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey marcus. are you looking to buy or rent?", isAi: true, offsetSec: 18 },
      ],
    },
    {
      firstName: "Sofia", lastName: "Martinez", status: "new", source: "facebook", area: "Cedar Park", budget: "", timeline: "", aiScore: 25,
      aiSummary: null, createdAt: hoursAgo(1, 45),
      msgs: [
        { dir: "inbound", body: "interested in the Cedar Park listing you posted", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey sofia. are you looking to buy?", isAi: true, offsetSec: 31 },
      ],
    },
    {
      firstName: "James", lastName: "Johnson", status: "new", source: "google", area: "Georgetown", budget: "$500k-$650k", timeline: "", aiScore: 40,
      aiSummary: null, createdAt: hoursAgo(3, 20),
      msgs: [
        { dir: "inbound", body: "pre-approved for $600k and interested in Georgetown", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey james. nice — what's your timeline looking like?", isAi: true, offsetSec: 15 },
      ],
    },
    {
      firstName: "Emily", lastName: "Williams", status: "new", source: "website", area: "Pflugerville", budget: "", timeline: "", aiScore: 28,
      aiSummary: null, createdAt: hoursAgo(5, 10),
      msgs: [
        { dir: "inbound", body: "can you send more info on Pflugerville homes?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey emily. are you looking to buy or just browsing?", isAi: true, offsetSec: 28 },
      ],
    },
    {
      firstName: "David", lastName: "Brown", status: "new", source: "sms", area: "Leander", budget: "$350k-$500k", timeline: "", aiScore: 32,
      aiSummary: null, createdAt: hoursAgo(7, 30),
      msgs: [
        { dir: "inbound", body: "got your number from a friend. looking in Leander under $500k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey david. are you pre-approved or still early in the process?", isAi: true, offsetSec: 42 },
      ],
    },
    {
      firstName: "Vanessa", lastName: "Cruz", status: "new", source: "direct", area: "Dripping Springs", budget: "$650k-$800k", timeline: "", aiScore: 37,
      aiSummary: null, createdAt: hoursAgo(9),
      msgs: [
        { dir: "inbound", body: "looking for acreage in Dripping Springs, hill country views", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey vanessa. are you looking to buy?", isAi: true, offsetSec: 19 },
      ],
    },
    {
      firstName: "Omar", lastName: "Hassan", status: "new", source: "referral", area: "Lakeway", budget: "$800k-$1M", timeline: "", aiScore: 38,
      aiSummary: null, createdAt: hoursAgo(11, 15),
      msgs: [
        { dir: "inbound", body: "my neighbor said you helped them buy. interested in Lakeway", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey omar. are you looking to buy?", isAi: true, offsetSec: 24 },
      ],
    },
    {
      firstName: "Tanya", lastName: "Pham", status: "new", source: "zillow", area: "Buda", budget: "$250k-$350k", timeline: "", aiScore: 26,
      aiSummary: null, createdAt: hoursAgo(14),
      msgs: [
        { dir: "inbound", body: "saw a few listings in Buda. looking for something affordable", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tanya. are you looking to buy or rent?", isAi: true, offsetSec: 20 },
      ],
    },
    {
      firstName: "Malik", lastName: "Jefferson", status: "new", source: "google", area: "Kyle", budget: "$300k-$400k", timeline: "", aiScore: 29,
      aiSummary: null, createdAt: hoursAgo(18, 30),
      msgs: [
        { dir: "inbound", body: "searching for homes in Kyle. first time buyer", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey malik. are you pre-approved yet?", isAi: true, offsetSec: 33 },
      ],
    },
    {
      firstName: "Ingrid", lastName: "Larson", status: "new", source: "facebook", area: "San Marcos", budget: "", timeline: "", aiScore: 22,
      aiSummary: null, createdAt: hoursAgo(22),
      msgs: [
        { dir: "inbound", body: "interested in San Marcos area. is it a good time to buy?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey ingrid. are you looking to buy?", isAi: true, offsetSec: 27 },
      ],
    },
    {
      firstName: "Carlos", lastName: "Reyes", status: "new", source: "website", area: "New Braunfels", budget: "$400k-$500k", timeline: "", aiScore: 33,
      aiSummary: null, createdAt: daysAgo(1, 2),
      msgs: [
        { dir: "inbound", body: "looking at New Braunfels. love the river area", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey carlos. are you looking to buy?", isAi: true, offsetSec: 16 },
      ],
    },
    {
      firstName: "Destiny", lastName: "Brooks", status: "new", source: "realtor", area: "Bastrop", budget: "$200k-$300k", timeline: "", aiScore: 24,
      aiSummary: null, createdAt: daysAgo(1, 6),
      msgs: [
        { dir: "inbound", body: "saw a cute place in Bastrop on Realtor. still available?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey destiny. are you looking to buy?", isAi: true, offsetSec: 21 },
      ],
    },
    {
      firstName: "Wesley", lastName: "Dunn", status: "new", source: "sms", area: "Hutto", budget: "$250k-$350k", timeline: "", aiScore: 31,
      aiSummary: null, createdAt: daysAgo(1, 10),
      msgs: [
        { dir: "inbound", body: "friend gave me this number. looking in Hutto", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey wesley. are you looking to buy or rent?", isAi: true, offsetSec: 25 },
      ],
    },
    {
      firstName: "Alicia", lastName: "Fernandez", status: "new", source: "direct", area: "Liberty Hill", budget: "$350k-$500k", timeline: "", aiScore: 34,
      aiSummary: null, createdAt: daysAgo(1, 14),
      msgs: [
        { dir: "inbound", body: "we're interested in Liberty Hill. just starting to look around", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey alicia. are you looking to buy?", isAi: true, offsetSec: 30 },
      ],
    },
  ];
}

function buildContactedLeads(): LeadSpec[] {
  return [
    {
      firstName: "Olivia", lastName: "Davis", status: "contacted", source: "zillow", area: "Austin", budget: "$500k-$650k", timeline: "2-3 months", aiScore: 52,
      aiSummary: null, createdAt: hoursAgo(10),
      msgs: [
        { dir: "inbound", body: "saw a 4-bed in South Austin on Zillow", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey olivia. are you looking to buy?", isAi: true, offsetSec: 19 },
        { dir: "inbound", body: "yes, probably 2-3 months out. need to sell our place first", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. what's your budget looking like?", isAi: true, offsetSec: 325 },
      ],
    },
    {
      firstName: "Michael", lastName: "Wilson", status: "contacted", source: "referral", area: "Lakeway", budget: "$800k-$1M", timeline: "", aiScore: 58,
      aiSummary: null, createdAt: hoursAgo(14),
      msgs: [
        { dir: "inbound", body: "a colleague recommended you. looking at lake properties near Lakeway", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey michael. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yeah, primary residence. family of 4", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "nice. what's your budget?", isAi: true, offsetSec: 638 },
        { dir: "inbound", body: "ideally under $1M", isAi: false, offsetSec: 1200 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 1240 },
      ],
    },
    {
      firstName: "Sarah", lastName: "Anderson", status: "contacted", source: "realtor", area: "Round Rock", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 48,
      aiSummary: null, createdAt: daysAgo(1, 3),
      msgs: [
        { dir: "inbound", body: "interested in homes around Round Rock", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey sarah. are you looking to buy or rent?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "buy. relocating for work, need something in 1-2 months", isAi: false, offsetSec: 450 },
        { dir: "outbound", body: "got it. are you pre-approved?", isAi: true, offsetSec: 478 },
      ],
    },
    {
      firstName: "Chris", lastName: "Taylor", status: "contacted", source: "google", area: "Georgetown", budget: "", timeline: "3-6 months", aiScore: 42,
      aiSummary: null, createdAt: daysAgo(1, 8),
      msgs: [
        { dir: "inbound", body: "looking at Georgetown. family with 2 kids", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey chris. are you looking to buy?", isAi: true, offsetSec: 35 },
        { dir: "inbound", body: "yeah, probably in the next 3-6 months", isAi: false, offsetSec: 800 },
        { dir: "outbound", body: "nice. what's your budget looking like?", isAi: true, offsetSec: 848 },
      ],
    },
    {
      firstName: "Amanda", lastName: "Thomas", status: "contacted", source: "facebook", area: "Dripping Springs", budget: "$650k-$800k", timeline: "", aiScore: 55,
      aiSummary: null, createdAt: daysAgo(2, 5),
      msgs: [
        { dir: "inbound", body: "love the hill country vibe. looking in Dripping Springs", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey amanda. are you looking to buy?", isAi: true, offsetSec: 21 },
        { dir: "inbound", body: "yeah, acreage ideally. at least 1 acre", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. what's your budget?", isAi: true, offsetSec: 572 },
        { dir: "inbound", body: "up to about $800k", isAi: false, offsetSec: 1100 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 1132 },
      ],
    },
    {
      firstName: "Tyler", lastName: "Moore", status: "contacted", source: "direct", area: "Buda", budget: "$250k-$350k", timeline: "Within 30 days", aiScore: 60,
      aiSummary: null, createdAt: daysAgo(2, 12),
      msgs: [
        { dir: "inbound", body: "need to find something quick in Buda. lease ends in 30 days", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tyler. are you looking to buy?", isAi: true, offsetSec: 14 },
        { dir: "inbound", body: "yes. under $350k, 3 bedroom minimum", isAi: false, offsetSec: 180 },
        { dir: "outbound", body: "got it. are you pre-approved?", isAi: true, offsetSec: 208 },
        { dir: "inbound", body: "yeah, pre-approved for $340k", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "nice. are you working with an agent already?", isAi: true, offsetSec: 635 },
      ],
    },
    {
      firstName: "Jessica", lastName: "Jackson", status: "contacted", source: "zillow", area: "Kyle", budget: "$300k-$400k", timeline: "", aiScore: 45,
      aiSummary: null, createdAt: daysAgo(3, 2),
      msgs: [
        { dir: "inbound", body: "looking at Kyle. good schools and under $400k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey jessica. are you looking to buy?", isAi: true, offsetSec: 27 },
        { dir: "inbound", body: "yes buying", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 754 },
      ],
    },
    {
      firstName: "Brandon", lastName: "Martin", status: "contacted", source: "website", area: "Hutto", budget: "$200k-$300k", timeline: "Flexible", aiScore: 38,
      aiSummary: null, createdAt: daysAgo(3, 9),
      msgs: [
        { dir: "inbound", body: "first-time buyer looking at Hutto", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey brandon. are you pre-approved yet?", isAi: true, offsetSec: 33 },
        { dir: "inbound", body: "not yet. still figuring that part out", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "no worries. what's your budget looking like?", isAi: true, offsetSec: 512 },
      ],
    },
    {
      firstName: "Ashley", lastName: "Lee", status: "contacted", source: "referral", area: "San Marcos", budget: "", timeline: "3-6 months", aiScore: 40,
      aiSummary: null, createdAt: daysAgo(4, 6),
      msgs: [
        { dir: "inbound", body: "my sister works with you guys. looking at San Marcos for investment", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey ashley. are you looking to buy an investment property?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes, single family that cash flows", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. what's your budget?", isAi: true, offsetSec: 395 },
      ],
    },
    {
      firstName: "Kevin", lastName: "Harris", status: "contacted", source: "google", area: "Bastrop", budget: "$400k-$500k", timeline: "", aiScore: 50,
      aiSummary: null, createdAt: daysAgo(5, 4),
      msgs: [
        { dir: "inbound", body: "looking for something with land near Bastrop. 2+ acres", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey kevin. are you looking to buy?", isAi: true, offsetSec: 29 },
        { dir: "inbound", body: "yeah, existing home if possible", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "got it. what's your budget?", isAi: true, offsetSec: 941 },
        { dir: "inbound", body: "around $450-500k", isAi: false, offsetSec: 1500 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 1538 },
      ],
    },
    {
      firstName: "Megan", lastName: "Clark", status: "contacted", source: "sms", area: "Liberty Hill", budget: "$350k-$500k", timeline: "2-3 months", aiScore: 47,
      aiSummary: null, createdAt: daysAgo(5, 10),
      msgs: [
        { dir: "inbound", body: "my husband and I are looking at Liberty Hill", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey megan. are you looking to buy?", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "yes. 4 beds, under $500k", isAi: false, offsetSec: 420 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 457 },
      ],
    },
    {
      firstName: "Andrew", lastName: "Lewis", status: "contacted", source: "facebook", area: "Pflugerville", budget: "$300k-$400k", timeline: "", aiScore: 44,
      aiSummary: null, createdAt: daysAgo(6, 3),
      msgs: [
        { dir: "inbound", body: "saw your ad. looking in Pflugerville, budget around $300k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey andrew. are you looking to buy?", isAi: true, offsetSec: 17 },
        { dir: "inbound", body: "yes, we have two young kids so need move-in ready", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "makes sense. how soon are you looking to move?", isAi: true, offsetSec: 332 },
      ],
    },
    {
      firstName: "Lauren", lastName: "Robinson", status: "contacted", source: "direct", area: "New Braunfels", budget: "$400k-$500k", timeline: "Flexible", aiScore: 46,
      aiSummary: null, createdAt: daysAgo(7, 7),
      msgs: [
        { dir: "inbound", body: "we visit New Braunfels every summer and want to buy there", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey lauren. are you looking to buy a primary home or vacation place?", isAi: true, offsetSec: 38 },
        { dir: "inbound", body: "primary. ready to leave the big city. flexible on timeline", isAi: false, offsetSec: 660 },
        { dir: "outbound", body: "nice. what's your budget?", isAi: true, offsetSec: 698 },
      ],
    },
    {
      firstName: "Ryan", lastName: "Walker", status: "contacted", source: "realtor", area: "Leander", budget: "$500k-$650k", timeline: "1-2 months", aiScore: 56,
      aiSummary: null, createdAt: daysAgo(8, 2),
      msgs: [
        { dir: "inbound", body: "need a 5-bedroom in Leander. bigger family", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey ryan. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes, $550-650k range. good schools are a must", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 515 },
        { dir: "inbound", body: "within the next month or two", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "are you pre-approved?", isAi: true, offsetSec: 944 },
      ],
    },
    {
      firstName: "Terrence", lastName: "Boyd", status: "contacted", source: "zillow", area: "Cedar Park", budget: "$400k-$500k", timeline: "60 days", aiScore: 49,
      aiSummary: null, createdAt: daysAgo(3, 5),
      msgs: [
        { dir: "inbound", body: "looking at Cedar Park. need a good school district", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey terrence. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. about 60 days out", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "got it. what's your budget?", isAi: true, offsetSec: 570 },
      ],
    },
    {
      firstName: "Natalie", lastName: "Morales", status: "contacted", source: "google", area: "Austin", budget: "$1M+", timeline: "", aiScore: 53,
      aiSummary: null, createdAt: daysAgo(4, 2),
      msgs: [
        { dir: "inbound", body: "relocating from NYC. looking at Austin. luxury homes preferred", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey natalie. are you looking to buy?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "yes. budget over $1M. need at least 4 beds", isAi: false, offsetSec: 400 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 432 },
      ],
    },
    {
      firstName: "Darius", lastName: "Washington", status: "contacted", source: "sms", area: "Georgetown", budget: "$350k-$500k", timeline: "Next quarter", aiScore: 41,
      aiSummary: null, createdAt: daysAgo(5, 8),
      msgs: [
        { dir: "inbound", body: "interested in Georgetown. mid-range budget", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey darius. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yeah, probably next quarter. no rush", isAi: false, offsetSec: 660 },
        { dir: "outbound", body: "got it. what's your budget looking like?", isAi: true, offsetSec: 688 },
        { dir: "inbound", body: "around $400-450k", isAi: false, offsetSec: 1200 },
        { dir: "outbound", body: "nice. are you pre-approved?", isAi: true, offsetSec: 1235 },
      ],
    },
    {
      firstName: "Monica", lastName: "Gutierrez", status: "contacted", source: "referral", area: "Dripping Springs", budget: "$500k-$650k", timeline: "2-3 months", aiScore: 51,
      aiSummary: null, createdAt: daysAgo(6, 1),
      msgs: [
        { dir: "inbound", body: "our friends just moved to Dripping Springs and love it. we want in", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey monica. are you looking to buy?", isAi: true, offsetSec: 26 },
        { dir: "inbound", body: "yes. 3 kids so need space. 2-3 months", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. what's your budget?", isAi: true, offsetSec: 510 },
      ],
    },
    {
      firstName: "Russell", lastName: "Kim", status: "contacted", source: "website", area: "Pflugerville", budget: "$200k-$300k", timeline: "", aiScore: 36,
      aiSummary: null, createdAt: daysAgo(6, 9),
      msgs: [
        { dir: "inbound", body: "looking at condos in Pflugerville. something affordable", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey russell. are you looking to buy?", isAi: true, offsetSec: 30 },
        { dir: "inbound", body: "yeah, renting feels like a waste", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "makes sense. what's your budget?", isAi: true, offsetSec: 630 },
      ],
    },
    {
      firstName: "Brianna", lastName: "Patel", status: "contacted", source: "facebook", area: "Lakeway", budget: "$650k-$800k", timeline: "3-6 months", aiScore: 54,
      aiSummary: null, createdAt: daysAgo(7, 4),
      msgs: [
        { dir: "inbound", body: "interested in Lakeway. want something with a lake view", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey brianna. are you looking to buy?", isAi: true, offsetSec: 23 },
        { dir: "inbound", body: "yes. 3-6 months out. budget around $700-800k", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. are you pre-approved?", isAi: true, offsetSec: 388 },
      ],
    },
    {
      firstName: "Grant", lastName: "Foster", status: "contacted", source: "direct", area: "Buda", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 43,
      aiSummary: null, createdAt: daysAgo(8, 3),
      msgs: [
        { dir: "inbound", body: "looking to buy in Buda. have a dog so need a yard", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey grant. what's your budget looking like?", isAi: true, offsetSec: 19 },
        { dir: "inbound", body: "about $350k. pre-approved", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 502 },
        { dir: "inbound", body: "next month or two", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 930 },
      ],
    },
    {
      firstName: "Erica", lastName: "Jennings", status: "contacted", source: "realtor", area: "San Marcos", budget: "$250k-$350k", timeline: "", aiScore: 39,
      aiSummary: null, createdAt: daysAgo(8, 10),
      msgs: [
        { dir: "inbound", body: "looking at San Marcos. something near the university area", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey erica. are you looking to buy?", isAi: true, offsetSec: 28 },
        { dir: "inbound", body: "yes, investment property for student renters", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "got it. what's your budget?", isAi: true, offsetSec: 568 },
      ],
    },
    {
      firstName: "Dominic", lastName: "Owens", status: "contacted", source: "zillow", area: "Bastrop", budget: "$300k-$400k", timeline: "Flexible", aiScore: 37,
      aiSummary: null, createdAt: daysAgo(9, 5),
      msgs: [
        { dir: "inbound", body: "saw some places in Bastrop on Zillow. looks nice out there", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey dominic. are you looking to buy?", isAi: true, offsetSec: 32 },
        { dir: "inbound", body: "yeah, probably. flexible on when. just want land", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "nice. what's your budget?", isAi: true, offsetSec: 752 },
      ],
    },
    {
      firstName: "Kendra", lastName: "Webb", status: "contacted", source: "google", area: "Hutto", budget: "$250k-$350k", timeline: "ASAP", aiScore: 57,
      aiSummary: null, createdAt: daysAgo(4, 8),
      msgs: [
        { dir: "inbound", body: "need a place ASAP in Hutto. relocating for a new job", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey kendra. are you looking to buy?", isAi: true, offsetSec: 15 },
        { dir: "inbound", body: "yes. under $300k. 3 beds", isAi: false, offsetSec: 240 },
        { dir: "outbound", body: "got it. are you pre-approved?", isAi: true, offsetSec: 266 },
        { dir: "inbound", body: "yes, $285k", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "nice. are you working with an agent already?", isAi: true, offsetSec: 628 },
      ],
    },
    {
      firstName: "Noah", lastName: "Duncan", status: "contacted", source: "sms", area: "Liberty Hill", budget: "$400k-$500k", timeline: "", aiScore: 44,
      aiSummary: null, createdAt: daysAgo(9, 12),
      msgs: [
        { dir: "inbound", body: "someone texted me about Liberty Hill homes. interested", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey noah. are you looking to buy?", isAi: true, offsetSec: 21 },
        { dir: "inbound", body: "yes. want something newer with a big lot", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. what's your budget?", isAi: true, offsetSec: 508 },
      ],
    },
    {
      firstName: "Jasmine", lastName: "Caldwell", status: "contacted", source: "facebook", area: "Round Rock", budget: "$350k-$500k", timeline: "60 days", aiScore: 46,
      aiSummary: null, createdAt: daysAgo(7, 11),
      msgs: [
        { dir: "inbound", body: "moving from Dallas. Round Rock looks great for families", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey jasmine. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yes. around 60 days. 4 bedrooms", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. what's your budget?", isAi: true, offsetSec: 390 },
        { dir: "inbound", body: "about $400-450k", isAi: false, offsetSec: 840 },
        { dir: "outbound", body: "are you pre-approved?", isAi: true, offsetSec: 870 },
      ],
    },
    {
      firstName: "Hugo", lastName: "Rios", status: "contacted", source: "website", area: "Leander", budget: "$300k-$400k", timeline: "3-6 months", aiScore: 35,
      aiSummary: null, createdAt: daysAgo(10, 3),
      msgs: [
        { dir: "inbound", body: "just browsing Leander. want to buy eventually", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey hugo. are you looking to buy?", isAi: true, offsetSec: 28 },
        { dir: "inbound", body: "yes, 3-6 months probably. need to save a bit more", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "no worries. what's your budget looking like?", isAi: true, offsetSec: 755 },
      ],
    },
    {
      firstName: "Shelby", lastName: "Barrett", status: "contacted", source: "direct", area: "New Braunfels", budget: "$500k-$650k", timeline: "", aiScore: 48,
      aiSummary: null, createdAt: daysAgo(10, 8),
      msgs: [
        { dir: "inbound", body: "we're selling in San Antonio and moving to New Braunfels", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey shelby. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. selling first, then buying. budget around $550-600k", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 510 },
      ],
    },
    {
      firstName: "Landon", lastName: "Nash", status: "contacted", source: "google", area: "Dripping Springs", budget: "$650k-$800k", timeline: "3-6 months", aiScore: 51,
      aiSummary: null, createdAt: daysAgo(6, 4),
      msgs: [
        { dir: "inbound", body: "interested in Dripping Springs. looking for acreage", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey landon. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $750k. want at least 2 acres", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "3-6 months", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 925 },
      ],
    },
    {
      firstName: "Monique", lastName: "Hale", status: "contacted", source: "facebook", area: "Kyle", budget: "$250k-$350k", timeline: "", aiScore: 41,
      aiSummary: null, createdAt: daysAgo(5, 9),
      msgs: [
        { dir: "inbound", body: "saw your ad on Facebook. looking at Kyle", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey monique. are you looking to buy or rent?", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "buy. first time buyer", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. what's your budget?", isAi: true, offsetSec: 505 },
      ],
    },
  ];
}

function buildQualifiedLeads(): LeadSpec[] {
  return [
    {
      firstName: "Brittany", lastName: "Hall", status: "qualified", source: "zillow", area: "Austin", budget: "$500k-$650k", timeline: "Within 30 days", aiScore: 88,
      aiSummary: "Pre-approved buyer, South Austin, $500-650k, 30-day timeline.",
      createdAt: daysAgo(1, 6),
      msgs: [
        { dir: "inbound", body: "pre-approved for $625k. looking for 4-bed in South Austin ASAP", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey brittany. how soon are you looking to move?", isAi: true, offsetSec: 14 },
        { dir: "inbound", body: "within 30 days. our lease is ending", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent already?", isAi: true, offsetSec: 330 },
        { dir: "inbound", body: "no not yet", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 758 },
      ],
    },
    {
      firstName: "Daniel", lastName: "Young", status: "qualified", source: "google", area: "Round Rock", budget: "$400k-$500k", timeline: "1-2 months", aiScore: 82,
      aiSummary: "Relocating from Dallas, pre-approved $475k, Round Rock, 1-2 months.",
      createdAt: daysAgo(2, 4),
      msgs: [
        { dir: "inbound", body: "relocating from Dallas to Round Rock for work", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey daniel. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $475k, need 4 beds. starting in about 6 weeks", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. are you working with an agent already?", isAi: true, offsetSec: 512 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 940 },
      ],
    },
    {
      firstName: "Samantha", lastName: "King", status: "qualified", source: "referral", area: "Cedar Park", budget: "$650k-$800k", timeline: "2-3 months", aiScore: 85,
      aiSummary: "Upgrading from starter home, Cedar Park, $650-800k, pre-approved, 2-3 months.",
      createdAt: daysAgo(2, 10),
      msgs: [
        { dir: "inbound", body: "friend recommended you. upgrading from our starter home. looking at Cedar Park", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey samantha. are you looking to buy?", isAi: true, offsetSec: 26 },
        { dir: "inbound", body: "yes. 4+ bedrooms, pool. budget around $700k", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 392 },
        { dir: "inbound", body: "2-3 months. pre-approved for $780k. need to sell our current place", isAi: false, offsetSec: 840 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 878 },
      ],
    },
    {
      firstName: "Kyle", lastName: "Wright", status: "qualified", source: "website", area: "Georgetown", budget: "$800k-$1M", timeline: "ASAP", aiScore: 92,
      aiSummary: "Cash buyer from California, Georgetown, up to $1M, ready immediately.",
      createdAt: daysAgo(3, 3),
      msgs: [
        { dir: "inbound", body: "moving from California. cash buyer, looking in Georgetown with land", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey kyle. are you looking to buy?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "yes. at least 2 acres, up to $1M. need to move ASAP", isAi: false, offsetSec: 240 },
        { dir: "outbound", body: "got it. are you working with an agent already?", isAi: true, offsetSec: 272 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 632 },
      ],
    },
    {
      firstName: "Nicole", lastName: "Scott", status: "qualified", source: "facebook", area: "Lakeway", budget: "$1M+", timeline: "2-3 months", aiScore: 90,
      aiSummary: "Lakeway buyer, $1M-1.5M, pre-approved, 2-3 months.",
      createdAt: daysAgo(3, 8),
      msgs: [
        { dir: "inbound", body: "looking for a home in Lakeway. budget above $1M", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey nicole. are you looking to buy?", isAi: true, offsetSec: 30 },
        { dir: "inbound", body: "yes, up to $1.5M. 5 beds", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 518 },
        { dir: "inbound", body: "2-3 months. pre-approved", isAi: false, offsetSec: 1020 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 1058 },
      ],
    },
    {
      firstName: "Justin", lastName: "Green", status: "qualified", source: "direct", area: "Dripping Springs", budget: "$650k-$800k", timeline: "Within 30 days", aiScore: 86,
      aiSummary: "Sold Austin home, needs Dripping Springs in 30 days, pre-approved $750k.",
      createdAt: daysAgo(4, 2),
      msgs: [
        { dir: "inbound", body: "we sold our Austin home and need something in Dripping Springs fast", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey justin. how soon do you need to move?", isAi: true, offsetSec: 15 },
        { dir: "inbound", body: "30 days. pre-approved for $750k, need 4 beds with some land", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 320 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 340 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 358 },
      ],
    },
    {
      firstName: "Stephanie", lastName: "Baker", status: "qualified", source: "realtor", area: "Pflugerville", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 78,
      aiSummary: "First-time buyer, Pflugerville, pre-approved $380k, 1-2 months.",
      createdAt: daysAgo(4, 9),
      msgs: [
        { dir: "inbound", body: "first time buyer. pre-approved at $380k. looking in Pflugerville", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey stephanie. how soon are you looking to move?", isAi: true, offsetSec: 23 },
        { dir: "inbound", body: "about a month. 3 bedrooms", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. are you working with an agent already?", isAi: true, offsetSec: 560 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 580 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 598 },
      ],
    },
    {
      firstName: "Brian", lastName: "Adams", status: "qualified", source: "sms", area: "Buda", budget: "$350k-$500k", timeline: "ASAP", aiScore: 84,
      aiSummary: "Military relo to Buda, VA loan $475k, 4-bed, ASAP.",
      createdAt: daysAgo(5, 5),
      msgs: [
        { dir: "inbound", body: "military relo to Austin area. VA loan approved. looking in Buda", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey brian. how many beds do you need and how soon?", isAi: true, offsetSec: 19 },
        { dir: "inbound", body: "4 beds. starting new post in 3 weeks. approved for $475k", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. are you working with an agent already?", isAi: true, offsetSec: 380 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 400 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 418 },
      ],
    },
    {
      firstName: "Heather", lastName: "Nelson", status: "qualified", source: "google", area: "Kyle", budget: "$250k-$350k", timeline: "1-2 months", aiScore: 76,
      aiSummary: "Pre-approved $320k, Kyle, 3-bed, 1-2 months.",
      createdAt: daysAgo(6, 4),
      msgs: [
        { dir: "inbound", body: "pre-approved for $320k. looking in Kyle", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey heather. how soon are you looking to move?", isAi: true, offsetSec: 28 },
        { dir: "inbound", body: "1-2 months. need at least 3 beds and a garage", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 500 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 520 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 538 },
      ],
    },
    {
      firstName: "Patrick", lastName: "Hill", status: "qualified", source: "referral", area: "Leander", budget: "$500k-$650k", timeline: "2-3 months", aiScore: 80,
      aiSummary: "Referred by past client, 5-bed Leander, pre-approved $620k, 2-3 months.",
      createdAt: daysAgo(7, 3),
      msgs: [
        { dir: "inbound", body: "John Davis referred me. growing family, need 5 bedrooms in Leander", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey patrick. are you looking to buy?", isAi: true, offsetSec: 21 },
        { dir: "inbound", body: "yes. pre-approved for $620k. 2-3 months", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "got it. are you working with an agent already?", isAi: true, offsetSec: 620 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 640 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 658 },
      ],
    },
    {
      firstName: "Chelsea", lastName: "Ramirez", status: "qualified", source: "zillow", area: "Austin", budget: "$400k-$500k", timeline: "Within 30 days", aiScore: 83,
      aiSummary: "Downtown Austin condo buyer, pre-approved $485k, 30-day timeline.",
      createdAt: daysAgo(8, 6),
      msgs: [
        { dir: "inbound", body: "looking for a condo in downtown Austin. walkable area. under $500k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey chelsea. are you pre-approved?", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "yes, $485k", isAi: false, offsetSec: 420 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 455 },
        { dir: "inbound", body: "within the next month", isAi: false, offsetSec: 840 },
        { dir: "outbound", body: "are you working with an agent?", isAi: true, offsetSec: 855 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 880 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 898 },
      ],
    },
    {
      firstName: "Nathan", lastName: "Campbell", status: "qualified", source: "website", area: "Bastrop", budget: "$300k-$400k", timeline: "Flexible", aiScore: 75,
      aiSummary: "Remote worker, Bastrop, pre-approved $375k, flexible timeline.",
      createdAt: daysAgo(9, 5),
      msgs: [
        { dir: "inbound", body: "remote worker looking for a place near Bastrop. 3+ acres", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey nathan. are you looking to buy?", isAi: true, offsetSec: 32 },
        { dir: "inbound", body: "yes. pre-approved for $375k. flexible on timing", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 620 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 640 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 658 },
      ],
    },
    {
      firstName: "Veronica", lastName: "Soto", status: "qualified", source: "facebook", area: "San Marcos", budget: "$250k-$350k", timeline: "1-2 months", aiScore: 77,
      aiSummary: "Investment buyer, San Marcos, pre-approved $325k, 1-2 months.",
      createdAt: daysAgo(3, 11),
      msgs: [
        { dir: "inbound", body: "looking for an investment property in San Marcos", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey veronica. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes, rental property. pre-approved for $325k", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. how soon are you looking to close?", isAi: true, offsetSec: 388 },
        { dir: "inbound", body: "1-2 months. no agent yet", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 748 },
      ],
    },
    {
      firstName: "Troy", lastName: "Coleman", status: "qualified", source: "direct", area: "New Braunfels", budget: "$400k-$500k", timeline: "2-3 months", aiScore: 79,
      aiSummary: "Relocating from Houston, New Braunfels, pre-approved $475k, 2-3 months.",
      createdAt: daysAgo(5, 8),
      msgs: [
        { dir: "inbound", body: "moving from Houston. looking at New Braunfels", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey troy. are you looking to buy?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "yes. pre-approved for $475k. 4 beds", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 510 },
        { dir: "inbound", body: "2-3 months. wife starts her new job in october", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 930 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 950 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 968 },
      ],
    },
    {
      firstName: "Lillian", lastName: "Hoffman", status: "qualified", source: "google", area: "Hutto", budget: "$200k-$300k", timeline: "ASAP", aiScore: 73,
      aiSummary: "First-time buyer, Hutto, FHA approved $265k, ASAP.",
      createdAt: daysAgo(6, 2),
      msgs: [
        { dir: "inbound", body: "FHA approved for $265k. looking in Hutto ASAP", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey lillian. how many beds do you need?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "3 bedrooms. just me and my daughter", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 325 },
        { dir: "inbound", body: "nope", isAi: false, offsetSec: 345 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 362 },
      ],
    },
    {
      firstName: "Elliott", lastName: "Mendez", status: "qualified", source: "sms", area: "Liberty Hill", budget: "$350k-$500k", timeline: "60 days", aiScore: 81,
      aiSummary: "Buyer, Liberty Hill, pre-approved $460k, 60 days.",
      createdAt: daysAgo(7, 6),
      msgs: [
        { dir: "inbound", body: "looking in Liberty Hill. pre-approved for $460k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey elliott. how soon are you looking to move?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "about 60 days. need a 4-bed with a workshop or garage", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 385 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 405 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 422 },
      ],
    },
    {
      firstName: "Cassandra", lastName: "Lloyd", status: "qualified", source: "referral", area: "Austin", budget: "$800k-$1M", timeline: "3-6 months", aiScore: 87,
      aiSummary: "Luxury buyer, Austin, pre-approved $950k, 3-6 months.",
      createdAt: daysAgo(4, 5),
      msgs: [
        { dir: "inbound", body: "our realtor in Denver recommended you. relocating to Austin", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey cassandra. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yes. budget around $900k. pre-approved for $950k", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 510 },
        { dir: "inbound", body: "3-6 months. want to take our time finding the right place", isAi: false, offsetSec: 960 },
        { dir: "outbound", body: "got it. are you working with an agent here?", isAi: true, offsetSec: 990 },
        { dir: "inbound", body: "no, that's why we reached out", isAi: false, offsetSec: 1020 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 1040 },
      ],
    },
    {
      firstName: "Andre", lastName: "Byrd", status: "qualified", source: "zillow", area: "Round Rock", budget: "$300k-$400k", timeline: "Within 30 days", aiScore: 79,
      aiSummary: "Buyer, Round Rock, pre-approved $385k, 30 days.",
      createdAt: daysAgo(5, 2),
      msgs: [
        { dir: "inbound", body: "need a place in Round Rock within 30 days. current lease is up", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey andre. are you looking to buy?", isAi: true, offsetSec: 19 },
        { dir: "inbound", body: "yes. pre-approved for $385k. 3 beds", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 322 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 340 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 358 },
      ],
    },
    {
      firstName: "Meredith", lastName: "Vaughn", status: "qualified", source: "website", area: "Cedar Park", budget: "$500k-$650k", timeline: "1-2 months", aiScore: 83,
      aiSummary: "Upsizing family, Cedar Park, pre-approved $610k, 1-2 months.",
      createdAt: daysAgo(6, 7),
      msgs: [
        { dir: "inbound", body: "family of 5 looking to upsize in Cedar Park", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey meredith. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. need 5 beds. pre-approved for $610k", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "1-2 months. selling our current place now", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 928 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 950 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 970 },
      ],
    },
    {
      firstName: "Gavin", lastName: "Salazar", status: "qualified", source: "google", area: "Pflugerville", budget: "$250k-$350k", timeline: "Flexible", aiScore: 74,
      aiSummary: "First-time buyer, Pflugerville, pre-approved $310k, flexible.",
      createdAt: daysAgo(8, 3),
      msgs: [
        { dir: "inbound", body: "first time buyer. just got pre-approved for $310k. looking in Pflugerville", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey gavin. how soon are you looking to move?", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "flexible. just want to stop paying rent", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "makes sense. are you working with an agent?", isAi: true, offsetSec: 508 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 530 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 548 },
      ],
    },
    {
      firstName: "Priscilla", lastName: "Duarte", status: "qualified", source: "facebook", area: "Georgetown", budget: "$400k-$500k", timeline: "2-3 months", aiScore: 80,
      aiSummary: "Buyer, Georgetown, pre-approved $480k, 2-3 months.",
      createdAt: daysAgo(9, 2),
      msgs: [
        { dir: "inbound", body: "saw your ad. looking for a home in Georgetown. 4 beds", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey priscilla. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved $480k. 2-3 months out", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 590 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 610 },
      ],
    },
    {
      firstName: "Isaiah", lastName: "Powers", status: "qualified", source: "realtor", area: "Lakeway", budget: "$650k-$800k", timeline: "ASAP", aiScore: 89,
      aiSummary: "Cash buyer, Lakeway, $700k, ASAP.",
      createdAt: daysAgo(2, 8),
      msgs: [
        { dir: "inbound", body: "cash buyer. looking at Lakeway. need to move fast", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey isaiah. what's your budget?", isAi: true, offsetSec: 14 },
        { dir: "inbound", body: "about $700k. 4 beds minimum", isAi: false, offsetSec: 240 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 265 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 285 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 302 },
      ],
    },
    {
      firstName: "Danielle", lastName: "Summers", status: "qualified", source: "sms", area: "Dripping Springs", budget: "$500k-$650k", timeline: "Next quarter", aiScore: 78,
      aiSummary: "Buyer, Dripping Springs, pre-approved $600k, next quarter.",
      createdAt: daysAgo(7, 9),
      msgs: [
        { dir: "inbound", body: "interested in Dripping Springs. looking for acreage", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey danielle. are you looking to buy?", isAi: true, offsetSec: 26 },
        { dir: "inbound", body: "yes. pre-approved for $600k. probably next quarter", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 650 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 670 },
      ],
    },
    {
      firstName: "Wade", lastName: "Chambers", status: "qualified", source: "direct", area: "Buda", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 76,
      aiSummary: "Buyer, Buda, pre-approved $360k, 1-2 months.",
      createdAt: daysAgo(8, 10),
      msgs: [
        { dir: "inbound", body: "looking in Buda. pre-approved for $360k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey wade. how soon are you looking to move?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "1-2 months. 3 beds, yard", isAi: false, offsetSec: 420 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 445 },
        { dir: "inbound", body: "not yet", isAi: false, offsetSec: 465 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 482 },
      ],
    },
    {
      firstName: "Alisha", lastName: "Estrada", status: "qualified", source: "zillow", area: "Leander", budget: "$350k-$500k", timeline: "Within 30 days", aiScore: 82,
      aiSummary: "Buyer, Leander, pre-approved $450k, 30 days.",
      createdAt: daysAgo(4, 11),
      msgs: [
        { dir: "inbound", body: "need something in Leander within a month. saw some places on Zillow", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey alisha. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. pre-approved for $450k. 4 beds", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 325 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 350 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 370 },
      ],
    },
    {
      firstName: "Jerome", lastName: "Whitfield", status: "qualified", source: "referral", area: "Bastrop", budget: "$200k-$300k", timeline: "Flexible", aiScore: 71,
      aiSummary: "Investment buyer, Bastrop, cash $250k, flexible.",
      createdAt: daysAgo(10, 4),
      msgs: [
        { dir: "inbound", body: "my cousin bought through you. looking for an investment in Bastrop", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey jerome. are you looking to buy?", isAi: true, offsetSec: 28 },
        { dir: "inbound", body: "yes. cash buyer around $250k. flexible on timing", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 650 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 668 },
      ],
    },
    {
      firstName: "Cynthia", lastName: "Harmon", status: "qualified", source: "google", area: "Kyle", budget: "$300k-$400k", timeline: "60 days", aiScore: 78,
      aiSummary: "Seller-then-buyer, Kyle, pre-approved $390k, 60 days.",
      createdAt: daysAgo(6, 10),
      msgs: [
        { dir: "inbound", body: "selling our current home and buying in Kyle", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey cynthia. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $390k. about 60 days out", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 505 },
        { dir: "inbound", body: "not yet", isAi: false, offsetSec: 530 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 548 },
      ],
    },
    {
      firstName: "Marco", lastName: "Vega", status: "qualified", source: "website", area: "San Marcos", budget: "$250k-$350k", timeline: "ASAP", aiScore: 75,
      aiSummary: "Investor, San Marcos, cash $300k, ASAP.",
      createdAt: daysAgo(10, 8),
      msgs: [
        { dir: "inbound", body: "investor here. looking at San Marcos. cash buyer", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey marco. what's your budget?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "about $300k. want to close quickly", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 385 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 410 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 428 },
      ],
    },
    {
      firstName: "Renee", lastName: "Chang", status: "qualified", source: "facebook", area: "New Braunfels", budget: "$500k-$650k", timeline: "2-3 months", aiScore: 81,
      aiSummary: "Buyer, New Braunfels, pre-approved $580k, 2-3 months.",
      createdAt: daysAgo(11, 3),
      msgs: [
        { dir: "inbound", body: "moving from San Antonio to New Braunfels. want more space", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey renee. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yes. pre-approved for $580k. 4 beds with a big yard", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 510 },
        { dir: "inbound", body: "2-3 months. no agent yet", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 930 },
      ],
    },
    {
      firstName: "Darren", lastName: "Hurst", status: "qualified", source: "direct", area: "Hutto", budget: "$200k-$300k", timeline: "1-2 months", aiScore: 72,
      aiSummary: "Buyer, Hutto, pre-approved $275k, 1-2 months.",
      createdAt: daysAgo(12, 2),
      msgs: [
        { dir: "inbound", body: "pre-approved for $275k. looking in Hutto or nearby", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey darren. how soon are you looking to move?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "about a month or two. 3 beds", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 590 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 610 },
      ],
    },
    {
      firstName: "Lydia", lastName: "Franco", status: "qualified", source: "realtor", area: "Liberty Hill", budget: "$400k-$500k", timeline: "3-6 months", aiScore: 77,
      aiSummary: "Buyer, Liberty Hill, pre-approved $470k, 3-6 months.",
      createdAt: daysAgo(11, 7),
      msgs: [
        { dir: "inbound", body: "looking at Liberty Hill. want newer construction with a big lot", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey lydia. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. pre-approved for $470k. 3-6 months", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 650 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 670 },
      ],
    },
    {
      firstName: "Simone", lastName: "Padilla", status: "qualified", source: "facebook", area: "Pflugerville", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 80,
      aiSummary: "Buyer, Pflugerville, pre-approved $375k, 1-2 months.",
      createdAt: daysAgo(5, 8),
      msgs: [
        { dir: "inbound", body: "looking in Pflugerville. 3-bed, good schools", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey simone. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $375k", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 500 },
        { dir: "inbound", body: "1-2 months. our lease is ending", isAi: false, offsetSec: 840 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 860 },
        { dir: "inbound", body: "not yet", isAi: false, offsetSec: 885 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 905 },
      ],
    },
    {
      firstName: "Vincent", lastName: "Salinas", status: "qualified", source: "sms", area: "Lakeway", budget: "$800k-$1M", timeline: "Flexible", aiScore: 82,
      aiSummary: "Luxury buyer, Lakeway, cash, flexible timeline.",
      createdAt: daysAgo(6, 11),
      msgs: [
        { dir: "inbound", body: "retiring soon, looking at Lakeway. cash buyer", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey vincent. what's your budget looking like?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "around $900k. flexible on timing", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "no, not yet", isAi: false, offsetSec: 660 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 680 },
      ],
    },
    {
      firstName: "Camille", lastName: "Huerta", status: "qualified", source: "google", area: "Buda", budget: "$250k-$350k", timeline: "Within 30 days", aiScore: 85,
      aiSummary: "Buyer, Buda, pre-approved $320k, 30 days.",
      createdAt: daysAgo(3, 6),
      msgs: [
        { dir: "inbound", body: "need to find a place in Buda ASAP. pre-approved for $320k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey camille. are you working with an agent?", isAi: true, offsetSec: 15 },
        { dir: "inbound", body: "no. my current lease ends in 3 weeks", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 318 },
      ],
    },
    {
      firstName: "Warren", lastName: "Dunn", status: "qualified", source: "referral", area: "San Marcos", budget: "$200k-$300k", timeline: "3-6 months", aiScore: 76,
      aiSummary: "Investor, San Marcos, $200-300k, 3-6 months.",
      createdAt: daysAgo(8, 3),
      msgs: [
        { dir: "inbound", body: "friend told me about you. looking to buy a rental in San Marcos", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey warren. what's your budget?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "$200-300k range. cash", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "got it. how soon are you looking to close?", isAi: true, offsetSec: 560 },
        { dir: "inbound", body: "3-6 months. no rush", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "are you working with an agent?", isAi: true, offsetSec: 920 },
        { dir: "inbound", body: "nope", isAi: false, offsetSec: 945 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 965 },
      ],
    },
  ];
}

function buildAssignedLeads(agentIds: string[]): LeadSpec[] {
  return [
    {
      firstName: "Rebecca", lastName: "Mitchell", status: "assigned", source: "zillow", area: "Austin", budget: "$500k-$650k", timeline: "1-2 months", aiScore: 85,
      aiSummary: "Relocating from Houston, pre-approved $600k, Austin, 1-2 months.",
      assignedAgentIndex: 0, createdAt: daysAgo(1, 5),
      msgs: [
        { dir: "inbound", body: "relocating from Houston. need a 4-bed in Austin around $600k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey rebecca. how soon are you looking to move?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "1-2 months. pre-approved already", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "great, let me pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 392 },
        { dir: "outbound", body: "hey Rebecca, this is Maria. i'll be helping you find a place. when's a good time to chat?", isAi: false, offsetSec: 1200, agentId: true },
      ],
    },
    {
      firstName: "Cody", lastName: "Roberts", status: "assigned", source: "realtor", area: "Round Rock", budget: "$350k-$500k", timeline: "Within 30 days", aiScore: 80,
      aiSummary: "Lease ending, pre-approved $450k, Round Rock, 30 days.",
      assignedAgentIndex: 1, createdAt: daysAgo(2, 3),
      msgs: [
        { dir: "inbound", body: "lease ends in 25 days. need something in Round Rock", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey cody. are you looking to buy?", isAi: true, offsetSec: 12 },
        { dir: "inbound", body: "yes. pre-approved for $450k. 3-4 beds", isAi: false, offsetSec: 240 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 270 },
        { dir: "outbound", body: "hey Cody, Jake here. let me know when you're free this week and we can go look at some places.", isAi: false, offsetSec: 900, agentId: true },
      ],
    },
    {
      firstName: "Tiffany", lastName: "Carter", status: "assigned", source: "google", area: "Cedar Park", budget: "$400k-$500k", timeline: "2-3 months", aiScore: 78,
      aiSummary: "Young family upgrading, Cedar Park, $400-500k, pre-approved, 2-3 months.",
      assignedAgentIndex: 2, createdAt: daysAgo(3, 6),
      msgs: [
        { dir: "inbound", body: "looking to upgrade from our apartment. family of 3 in Cedar Park", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tiffany. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. around $450k. 2-3 months. pre-approved", isAi: false, offsetSec: 420 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 450 },
        { dir: "outbound", body: "hi Tiffany! this is Priya. i'd love to help you find a place. what's your schedule like this week?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Sean", lastName: "Phillips", status: "assigned", source: "referral", area: "Georgetown", budget: "$650k-$800k", timeline: "1-2 months", aiScore: 87,
      aiSummary: "Referred by past client, Georgetown, pre-approved $750k, 1-2 months.",
      assignedAgentIndex: 3, createdAt: daysAgo(4, 4),
      msgs: [
        { dir: "inbound", body: "Tom Murphy referred me. looking for a large home in Georgetown", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey sean. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yes. pre-approved for $750k. 5 beds, big yard", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 555 },
        { dir: "inbound", body: "1-2 months", isAi: false, offsetSec: 575 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 592 },
        { dir: "outbound", body: "hey Sean, this is Cody. Tom's a great guy. let's get something on the calendar — when works for you?", isAi: false, offsetSec: 1500, agentId: true },
      ],
    },
    {
      firstName: "Alexis", lastName: "Evans", status: "assigned", source: "facebook", area: "Lakeway", budget: "$800k-$1M", timeline: "2-3 months", aiScore: 89,
      aiSummary: "Lakeway waterfront, pre-approved $950k, 2-3 months.",
      assignedAgentIndex: 4, createdAt: daysAgo(4, 10),
      msgs: [
        { dir: "inbound", body: "interested in waterfront homes near Lake Travis. budget around $900k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey alexis. are you looking to buy?", isAi: true, offsetSec: 27 },
        { dir: "inbound", body: "yes. pre-approved for $950k. 2-3 months", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 515 },
        { dir: "outbound", body: "hey Alexis, this is Tanya. i'd love to help you find something on the lake. when are you free?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Derek", lastName: "Turner", status: "assigned", source: "direct", area: "Dripping Springs", budget: "$500k-$650k", timeline: "ASAP", aiScore: 82,
      aiSummary: "Relocating from Colorado, Dripping Springs, pre-approved $600k, ASAP.",
      assignedAgentIndex: 5, createdAt: daysAgo(5, 3),
      msgs: [
        { dir: "inbound", body: "moving to Texas from Colorado. looking in Dripping Springs", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey derek. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $600k. need to move ASAP", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 388 },
        { dir: "outbound", body: "hey Derek, this is Rachel. let me know when you're coming to town and i'll line up some time.", isAi: false, offsetSec: 1200, agentId: true },
      ],
    },
    {
      firstName: "Courtney", lastName: "Torres", status: "assigned", source: "website", area: "Pflugerville", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 76,
      aiSummary: "First-time buyer, Pflugerville, pre-approved $365k, 1-2 months.",
      assignedAgentIndex: 6, createdAt: daysAgo(6, 8),
      msgs: [
        { dir: "inbound", body: "first-time buyer, just got pre-approved. looking in Pflugerville", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey courtney. what's your budget?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "$365k. 3 beds with a yard", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 495 },
        { dir: "inbound", body: "1-2 months", isAi: false, offsetSec: 515 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 530 },
        { dir: "outbound", body: "hi Courtney! this is Diana. congrats on the pre-approval. when's a good time to connect?", isAi: false, offsetSec: 2100, agentId: true },
      ],
    },
    {
      firstName: "Travis", lastName: "Parker", status: "assigned", source: "sms", area: "Buda", budget: "$250k-$350k", timeline: "Within 30 days", aiScore: 79,
      aiSummary: "Investor, cash buyer, Buda rental, $250-350k.",
      assignedAgentIndex: 7, createdAt: daysAgo(7, 2),
      msgs: [
        { dir: "inbound", body: "looking to buy a rental property in Buda. cash buyer", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey travis. what's your budget?", isAi: true, offsetSec: 14 },
        { dir: "inbound", body: "$250-350k range", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. how soon are you looking to close?", isAi: true, offsetSec: 315 },
        { dir: "inbound", body: "within a month", isAi: false, offsetSec: 335 },
        { dir: "outbound", body: "great, let me pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 352 },
        { dir: "outbound", body: "hey Travis, this is Marcus. i work with a lot of investors in Buda. when can we chat?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Amber", lastName: "Collins", status: "assigned", source: "zillow", area: "Kyle", budget: "$200k-$300k", timeline: "Flexible", aiScore: 74,
      aiSummary: "Downsizing, Kyle, pre-approved $280k, flexible timeline.",
      assignedAgentIndex: 8, createdAt: daysAgo(8, 5),
      msgs: [
        { dir: "inbound", body: "kids are grown, looking to downsize. something in Kyle under $300k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey amber. are you looking to buy?", isAi: true, offsetSec: 30 },
        { dir: "inbound", body: "yes. pre-approved for $280k. single story, low maintenance", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 635 },
        { dir: "outbound", body: "hi Amber, this is Lena. i'd love to help you find the right place. what does your week look like?", isAi: false, offsetSec: 3600, agentId: true },
      ],
    },
    {
      firstName: "Jared", lastName: "Edwards", status: "assigned", source: "google", area: "Hutto", budget: "$200k-$300k", timeline: "1-2 months", aiScore: 73,
      aiSummary: "FHA buyer, Hutto, $275k, 1-2 months.",
      assignedAgentIndex: 9, createdAt: daysAgo(9, 4),
      msgs: [
        { dir: "inbound", body: "FHA approved for $275k. looking at Hutto", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey jared. how soon are you looking to move?", isAi: true, offsetSec: 19 },
        { dir: "inbound", body: "1-2 months", isAi: false, offsetSec: 420 },
        { dir: "outbound", body: "are you working with an agent?", isAi: true, offsetSec: 435 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 455 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 472 },
        { dir: "outbound", body: "hey Jared, this is Kevin. let me know when you're free and we can start looking.", isAi: false, offsetSec: 1500, agentId: true },
      ],
    },
    {
      firstName: "Miranda", lastName: "Frost", status: "assigned", source: "referral", area: "San Marcos", budget: "$300k-$400k", timeline: "2-3 months", aiScore: 77,
      aiSummary: "Referred buyer, San Marcos, pre-approved $370k, 2-3 months.",
      assignedAgentIndex: 0, createdAt: daysAgo(3, 9),
      msgs: [
        { dir: "inbound", body: "my coworker just bought through you. looking in San Marcos", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey miranda. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. pre-approved for $370k. 3 beds, 2-3 months", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 510 },
        { dir: "outbound", body: "hey Miranda, this is Maria. would love to help. what's your schedule like?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Gilbert", lastName: "Navarro", status: "assigned", source: "facebook", area: "New Braunfels", budget: "$400k-$500k", timeline: "ASAP", aiScore: 81,
      aiSummary: "Buyer, New Braunfels, pre-approved $480k, ASAP.",
      assignedAgentIndex: 1, createdAt: daysAgo(5, 7),
      msgs: [
        { dir: "inbound", body: "need a home in New Braunfels fast. family of 5", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey gilbert. are you looking to buy?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "yes. pre-approved for $480k. need to move right away", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 325 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 350 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 368 },
        { dir: "outbound", body: "hey Gilbert, Jake here. i've got some availability this week. when works for you?", isAi: false, offsetSec: 1200, agentId: true },
      ],
    },
    {
      firstName: "Candice", lastName: "Brennan", status: "assigned", source: "zillow", area: "Bastrop", budget: "$250k-$350k", timeline: "1-2 months", aiScore: 75,
      aiSummary: "Buyer, Bastrop, pre-approved $320k, 1-2 months.",
      assignedAgentIndex: 2, createdAt: daysAgo(6, 3),
      msgs: [
        { dir: "inbound", body: "looking at Bastrop. want something with land and quiet", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey candice. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $320k. 1-2 months", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 510 },
        { dir: "outbound", body: "hi Candice, Priya here. Bastrop has some great options. when can we connect?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Dwight", lastName: "Sandoval", status: "assigned", source: "google", area: "Liberty Hill", budget: "$350k-$500k", timeline: "Flexible", aiScore: 76,
      aiSummary: "Buyer, Liberty Hill, pre-approved $420k, flexible.",
      assignedAgentIndex: 3, createdAt: daysAgo(7, 8),
      msgs: [
        { dir: "inbound", body: "interested in Liberty Hill. want a newer build with acreage", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey dwight. are you looking to buy?", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "yes. pre-approved for $420k. no rush on timing", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 650 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 668 },
        { dir: "outbound", body: "hey Dwight, Cody here. let me know when you want to start looking around Liberty Hill.", isAi: false, offsetSec: 3000, agentId: true },
      ],
    },
    {
      firstName: "Rochelle", lastName: "Curry", status: "assigned", source: "direct", area: "Leander", budget: "$500k-$650k", timeline: "Within 30 days", aiScore: 84,
      aiSummary: "Relocating buyer, Leander, pre-approved $590k, 30 days.",
      assignedAgentIndex: 4, createdAt: daysAgo(3, 2),
      msgs: [
        { dir: "inbound", body: "transferring to Austin for work. need a place in Leander fast", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey rochelle. are you looking to buy?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "yes. pre-approved for $590k. need to be in by end of month", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 385 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 410 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 428 },
        { dir: "outbound", body: "hey Rochelle, this is Tanya. let's get you set up. what days work best for you?", isAi: false, offsetSec: 1500, agentId: true },
      ],
    },
    {
      firstName: "Cedric", lastName: "Malone", status: "assigned", source: "website", area: "Dripping Springs", budget: "$650k-$800k", timeline: "2-3 months", aiScore: 83,
      aiSummary: "Buyer, Dripping Springs, pre-approved $720k, 2-3 months.",
      assignedAgentIndex: 5, createdAt: daysAgo(5, 11),
      msgs: [
        { dir: "inbound", body: "looking for a home with some land in Dripping Springs", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey cedric. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. pre-approved for $720k. 2-3 months", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 590 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 610 },
        { dir: "outbound", body: "hey Cedric, this is Rachel. Dripping Springs is a great area. when can we chat?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Tabitha", lastName: "Lang", status: "assigned", source: "sms", area: "Austin", budget: "$400k-$500k", timeline: "60 days", aiScore: 80,
      aiSummary: "Buyer, Austin, pre-approved $470k, 60 days.",
      assignedAgentIndex: 6, createdAt: daysAgo(4, 7),
      msgs: [
        { dir: "inbound", body: "looking in Austin. 4 beds. around $470k", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tabitha. how soon are you looking to move?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "about 60 days. pre-approved", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 382 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 400 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 418 },
        { dir: "outbound", body: "hi Tabitha, Diana here. i'd love to help you out. when's a good time to talk?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Roland", lastName: "Huerta", status: "assigned", source: "realtor", area: "Round Rock", budget: "$300k-$400k", timeline: "ASAP", aiScore: 78,
      aiSummary: "Buyer, Round Rock, pre-approved $380k, ASAP.",
      assignedAgentIndex: 7, createdAt: daysAgo(6, 5),
      msgs: [
        { dir: "inbound", body: "need a place in Round Rock ASAP. just got a new job there", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey roland. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $380k", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 322 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 345 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 362 },
        { dir: "outbound", body: "hey Roland, this is Marcus. welcome to the area. when can we connect?", isAi: false, offsetSec: 1500, agentId: true },
      ],
    },
    {
      firstName: "Sonia", lastName: "Cross", status: "assigned", source: "referral", area: "Cedar Park", budget: "$500k-$650k", timeline: "1-2 months", aiScore: 82,
      aiSummary: "Referred buyer, Cedar Park, pre-approved $600k, 1-2 months.",
      assignedAgentIndex: 8, createdAt: daysAgo(7, 4),
      msgs: [
        { dir: "inbound", body: "a friend recommended you. looking in Cedar Park", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey sonia. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yes. pre-approved for $600k. 5 beds, pool would be nice", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "about a month", isAi: false, offsetSec: 900 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 920 },
        { dir: "outbound", body: "hi Sonia, this is Lena. let me know when you'd like to start looking.", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Nolan", lastName: "Shields", status: "assigned", source: "facebook", area: "Georgetown", budget: "$650k-$800k", timeline: "3-6 months", aiScore: 80,
      aiSummary: "Buyer, Georgetown, pre-approved $740k, 3-6 months.",
      assignedAgentIndex: 9, createdAt: daysAgo(8, 2),
      msgs: [
        { dir: "inbound", body: "looking at Georgetown. want a newer home with a big lot", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey nolan. are you looking to buy?", isAi: true, offsetSec: 26 },
        { dir: "inbound", body: "yes. pre-approved for $740k. 3-6 months", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "not yet", isAi: false, offsetSec: 650 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 668 },
        { dir: "outbound", body: "hey Nolan, Kevin here. Georgetown has some great options. when are you available?", isAi: false, offsetSec: 3600, agentId: true },
      ],
    },
    {
      firstName: "Felicia", lastName: "Garza", status: "assigned", source: "google", area: "Lakeway", budget: "$1M+", timeline: "2-3 months", aiScore: 91,
      aiSummary: "Luxury buyer, Lakeway, cash $1.2M, 2-3 months.",
      assignedAgentIndex: 0, createdAt: daysAgo(2, 8),
      msgs: [
        { dir: "inbound", body: "interested in luxury homes in Lakeway. cash buyer", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey felicia. what's your budget?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "up to $1.2M. waterfront preferred", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 385 },
        { dir: "inbound", body: "2-3 months. no agent yet", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 748 },
        { dir: "outbound", body: "hey Felicia, this is Maria. i'd love to help you find something on the lake. when works?", isAi: false, offsetSec: 2100, agentId: true },
      ],
    },
    {
      firstName: "Quinton", lastName: "Aguilar", status: "assigned", source: "website", area: "Pflugerville", budget: "$250k-$350k", timeline: "Within 30 days", aiScore: 75,
      aiSummary: "First-time buyer, Pflugerville, pre-approved $310k, 30 days.",
      assignedAgentIndex: 1, createdAt: daysAgo(8, 9),
      msgs: [
        { dir: "inbound", body: "first time buyer. lease ending. Pflugerville preferred", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey quinton. are you pre-approved?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes, $310k. need to move within 30 days", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 325 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 350 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 368 },
        { dir: "outbound", body: "hey Quinton, Jake here. congrats on the pre-approval. let's find you a place — when are you free?", isAi: false, offsetSec: 1500, agentId: true },
      ],
    },
    {
      firstName: "Leah", lastName: "Dominguez", status: "assigned", source: "direct", area: "Buda", budget: "$300k-$400k", timeline: "Flexible", aiScore: 74,
      aiSummary: "Buyer, Buda, pre-approved $350k, flexible.",
      assignedAgentIndex: 2, createdAt: daysAgo(9, 6),
      msgs: [
        { dir: "inbound", body: "looking to buy in Buda eventually. no rush", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey leah. are you looking to buy?", isAi: true, offsetSec: 28 },
        { dir: "inbound", body: "yes. pre-approved for $350k. just want to start looking around", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 625 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 650 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 668 },
        { dir: "outbound", body: "hi Leah, Priya here. no rush at all — let me know when you want to start exploring.", isAi: false, offsetSec: 3600, agentId: true },
      ],
    },
    {
      firstName: "Bryant", lastName: "Serrano", status: "assigned", source: "sms", area: "Kyle", budget: "$250k-$350k", timeline: "1-2 months", aiScore: 73,
      aiSummary: "Buyer, Kyle, pre-approved $290k, 1-2 months.",
      assignedAgentIndex: 3, createdAt: daysAgo(10, 3),
      msgs: [
        { dir: "inbound", body: "pre-approved for $290k. looking at Kyle. 3 beds", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey bryant. how soon are you looking to move?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "1-2 months", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 322 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 345 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 362 },
        { dir: "outbound", body: "hey Bryant, Cody here. Kyle's a great area. when can we set up a time to look around?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Elise", lastName: "Harding", status: "assigned", source: "zillow", area: "Hutto", budget: "$200k-$300k", timeline: "ASAP", aiScore: 72,
      aiSummary: "Buyer, Hutto, FHA $260k, ASAP.",
      assignedAgentIndex: 4, createdAt: daysAgo(10, 9),
      msgs: [
        { dir: "inbound", body: "FHA approved for $260k. Hutto looks like a good fit", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey elise. how soon are you looking to move?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "ASAP. current situation isn't great", isAi: false, offsetSec: 240 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 262 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 285 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 302 },
        { dir: "outbound", body: "hey Elise, this is Tanya. let's get you set up. i've got some time this week.", isAi: false, offsetSec: 1200, agentId: true },
      ],
    },
    {
      firstName: "Clint", lastName: "Kemp", status: "assigned", source: "referral", area: "Bastrop", budget: "$300k-$400k", timeline: "2-3 months", aiScore: 76,
      aiSummary: "Buyer, Bastrop, pre-approved $375k, 2-3 months.",
      assignedAgentIndex: 5, createdAt: daysAgo(11, 4),
      msgs: [
        { dir: "inbound", body: "coworker recommended you. want some land near Bastrop", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey clint. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "inbound", body: "yes. pre-approved for $375k. 2-3 months out", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 505 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 530 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 548 },
        { dir: "outbound", body: "hey Clint, Rachel here. Bastrop is beautiful. when's a good time to connect?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Valerie", lastName: "Poole", status: "assigned", source: "google", area: "San Marcos", budget: "$250k-$350k", timeline: "60 days", aiScore: 75,
      aiSummary: "Investment buyer, San Marcos, pre-approved $330k, 60 days.",
      assignedAgentIndex: 6, createdAt: daysAgo(11, 10),
      msgs: [
        { dir: "inbound", body: "looking for an investment property near San Marcos", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey valerie. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $330k. about 60 days", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 385 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 410 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 428 },
        { dir: "outbound", body: "hi Valerie, Diana here. i know the San Marcos market well. when can we chat?", isAi: false, offsetSec: 2100, agentId: true },
      ],
    },
    {
      firstName: "Howard", lastName: "Pruitt", status: "assigned", source: "facebook", area: "New Braunfels", budget: "$400k-$500k", timeline: "1-2 months", aiScore: 79,
      aiSummary: "Buyer, New Braunfels, pre-approved $460k, 1-2 months.",
      assignedAgentIndex: 7, createdAt: daysAgo(12, 2),
      msgs: [
        { dir: "inbound", body: "saw your ad. interested in New Braunfels. family of 4", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey howard. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. pre-approved for $460k. 4 beds", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 505 },
        { dir: "inbound", body: "1-2 months. no agent", isAi: false, offsetSec: 840 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 865 },
        { dir: "outbound", body: "hey Howard, Marcus here. New Braunfels is a great spot. when can we get together?", isAi: false, offsetSec: 3000, agentId: true },
      ],
    },
    {
      firstName: "Adriana", lastName: "Pace", status: "assigned", source: "website", area: "Liberty Hill", budget: "$350k-$500k", timeline: "Next quarter", aiScore: 77,
      aiSummary: "Buyer, Liberty Hill, pre-approved $430k, next quarter.",
      assignedAgentIndex: 8, createdAt: daysAgo(12, 8),
      msgs: [
        { dir: "inbound", body: "interested in Liberty Hill. want new construction with land", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey adriana. are you looking to buy?", isAi: true, offsetSec: 26 },
        { dir: "inbound", body: "yes. pre-approved for $430k. probably next quarter", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 565 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 590 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 610 },
        { dir: "outbound", body: "hi Adriana, Lena here. Liberty Hill has some great new builds. when's a good time to chat?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Winston", lastName: "Bates", status: "assigned", source: "realtor", area: "Austin", budget: "$800k-$1M", timeline: "3-6 months", aiScore: 86,
      aiSummary: "Upsizing buyer, Austin, pre-approved $900k, 3-6 months.",
      assignedAgentIndex: 9, createdAt: daysAgo(13, 3),
      msgs: [
        { dir: "inbound", body: "looking to upsize in Austin. family is growing", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey winston. are you looking to buy?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "yes. pre-approved for $900k. 5+ beds. 3-6 months", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 505 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 530 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 548 },
        { dir: "outbound", body: "hey Winston, Kevin here. let me know when you want to start looking. no rush.", isAi: false, offsetSec: 3600, agentId: true },
      ],
    },
    {
      firstName: "Gina", lastName: "Ibarra", status: "assigned", source: "direct", area: "Lakeway", budget: "$650k-$800k", timeline: "ASAP", aiScore: 85,
      aiSummary: "Cash buyer, Lakeway, $750k, ASAP.",
      assignedAgentIndex: 0, createdAt: daysAgo(1, 10),
      msgs: [
        { dir: "inbound", body: "selling our home in Dallas and buying in Lakeway. cash", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey gina. what's your budget?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "about $750k. need to move ASAP", isAi: false, offsetSec: 240 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 262 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 285 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 302 },
        { dir: "outbound", body: "hey Gina, Maria here. Lakeway is lovely. when can we set up a time?", isAi: false, offsetSec: 1200, agentId: true },
      ],
    },
    {
      firstName: "Damon", lastName: "Rivas", status: "assigned", source: "sms", area: "Round Rock", budget: "$400k-$500k", timeline: "1-2 months", aiScore: 78,
      aiSummary: "Buyer, Round Rock, pre-approved $465k, 1-2 months.",
      assignedAgentIndex: 1, createdAt: daysAgo(9, 11),
      msgs: [
        { dir: "inbound", body: "got your text. looking for a 4-bed in Round Rock", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey damon. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $465k. 1-2 months", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 385 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 410 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 428 },
        { dir: "outbound", body: "hey Damon, Jake here. Round Rock's my area. when's a good time to connect?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Tara", lastName: "Hensley", status: "assigned", source: "zillow", area: "Georgetown", budget: "$500k-$650k", timeline: "Within 30 days", aiScore: 84,
      aiSummary: "Buyer, Georgetown, pre-approved $620k, 30 days.",
      assignedAgentIndex: 2, createdAt: daysAgo(2, 11),
      msgs: [
        { dir: "inbound", body: "saw a few places in Georgetown on Zillow. need to move fast", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tara. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "yes. pre-approved for $620k. 30 days or less", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 322 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 345 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 362 },
        { dir: "outbound", body: "hi Tara, Priya here. let me know when you're available and we can hit the ground running.", isAi: false, offsetSec: 1200, agentId: true },
      ],
    },
    {
      firstName: "Nina", lastName: "Aguilar", status: "assigned", source: "website", area: "Leander", budget: "$300k-$400k", timeline: "1-2 months", aiScore: 80,
      aiSummary: "Buyer, Leander, pre-approved $380k, 1-2 months.",
      assignedAgentIndex: 3, createdAt: daysAgo(3, 7),
      msgs: [
        { dir: "inbound", body: "looking to buy in Leander. need 3 beds and a yard", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey nina. what's your budget?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "pre-approved for $380k", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 380 },
        { dir: "inbound", body: "1-2 months", isAi: false, offsetSec: 600 },
        { dir: "outbound", body: "are you working with an agent?", isAi: true, offsetSec: 618 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 640 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 658 },
        { dir: "outbound", body: "hey Nina, Cody here. when's a good time to chat about what you're looking for?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Corey", lastName: "Blackwell", status: "assigned", source: "realtor", area: "New Braunfels", budget: "$400k-$500k", timeline: "3-6 months", aiScore: 76,
      aiSummary: "Buyer, New Braunfels, pre-approved $450k, 3-6 months.",
      assignedAgentIndex: 4, createdAt: daysAgo(5, 4),
      msgs: [
        { dir: "inbound", body: "relocating to New Braunfels from Houston. looking to buy", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey corey. what's your budget looking like?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "pre-approved for $450k", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "got it. how soon are you looking to move?", isAi: true, offsetSec: 500 },
        { dir: "inbound", body: "3-6 months. need to sell first", isAi: false, offsetSec: 840 },
        { dir: "outbound", body: "are you working with an agent here?", isAi: true, offsetSec: 862 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 885 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 905 },
        { dir: "outbound", body: "hey Corey, this is Tanya. when works best to chat?", isAi: false, offsetSec: 3600, agentId: true },
      ],
    },
    {
      firstName: "Sienna", lastName: "Roth", status: "assigned", source: "google", area: "Dripping Springs", budget: "$650k-$800k", timeline: "Flexible", aiScore: 81,
      aiSummary: "Buyer, Dripping Springs, pre-approved $720k, flexible.",
      assignedAgentIndex: 5, createdAt: daysAgo(6, 2),
      msgs: [
        { dir: "inbound", body: "want acreage in Dripping Springs. flexible on timing", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey sienna. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "yes. pre-approved for $720k", isAi: false, offsetSec: 540 },
        { dir: "outbound", body: "nice. are you working with an agent?", isAi: true, offsetSec: 560 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 580 },
        { dir: "outbound", body: "sounds good, let me get you over to one of our agents. they'll text you shortly.", isAi: true, offsetSec: 598 },
        { dir: "outbound", body: "hey Jasmine, Rachel here. i'd love to help. when can we connect?", isAi: false, offsetSec: 1800, agentId: true },
      ],
    },
    {
      firstName: "Ruben", lastName: "Kemp", status: "assigned", source: "facebook", area: "Hutto", budget: "$200k-$300k", timeline: "Within 30 days", aiScore: 77,
      aiSummary: "Buyer, Hutto, FHA $270k, 30 days.",
      assignedAgentIndex: 6, createdAt: daysAgo(4, 3),
      msgs: [
        { dir: "inbound", body: "FHA approved for $270k. looking at Hutto", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey ruben. how soon are you looking to move?", isAi: true, offsetSec: 16 },
        { dir: "inbound", body: "30 days or less. current lease is up", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 318 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 340 },
        { dir: "outbound", body: "great, i'll pass this over to my colleague and they'll reach out to you shortly.", isAi: true, offsetSec: 358 },
        { dir: "outbound", body: "hey Ruben, this is Diana. let me know when you're free to chat.", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
    {
      firstName: "Tamara", lastName: "York", status: "assigned", source: "direct", area: "Cedar Park", budget: "$500k-$650k", timeline: "1-2 months", aiScore: 83,
      aiSummary: "Buyer, Cedar Park, pre-approved $580k, 1-2 months.",
      assignedAgentIndex: 7, createdAt: daysAgo(5, 10),
      msgs: [
        { dir: "inbound", body: "looking in Cedar Park. need a 4-bed for our growing family", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tamara. what's your budget?", isAi: true, offsetSec: 19 },
        { dir: "inbound", body: "pre-approved for $580k", isAi: false, offsetSec: 480 },
        { dir: "outbound", body: "nice. how soon are you looking to move?", isAi: true, offsetSec: 500 },
        { dir: "inbound", body: "1-2 months", isAi: false, offsetSec: 720 },
        { dir: "outbound", body: "are you working with an agent?", isAi: true, offsetSec: 740 },
        { dir: "inbound", body: "not yet", isAi: false, offsetSec: 765 },
        { dir: "outbound", body: "awesome, i've got everything i need. i'll have one of our agents reach out to you.", isAi: true, offsetSec: 785 },
        { dir: "outbound", body: "hey Tamara, Marcus here. when's a good time to talk?", isAi: false, offsetSec: 3000, agentId: true },
      ],
    },
    {
      firstName: "Wesley", lastName: "Reese", status: "assigned", source: "zillow", area: "Bastrop", budget: "$300k-$400k", timeline: "Flexible", aiScore: 75,
      aiSummary: "Investor, Bastrop, cash $350k, flexible.",
      assignedAgentIndex: 8, createdAt: daysAgo(7, 6),
      msgs: [
        { dir: "inbound", body: "looking for investment properties in Bastrop", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey wesley. what's your budget?", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "around $350k. cash", isAi: false, offsetSec: 420 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 440 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 460 },
        { dir: "outbound", body: "great, let me send this over to my colleague and they'll be in touch shortly.", isAi: true, offsetSec: 478 },
        { dir: "outbound", body: "hey Malik, Lena here. love working with investors. when can we chat?", isAi: false, offsetSec: 1500, agentId: true },
      ],
    },
    {
      firstName: "Denise", lastName: "Fuentes", status: "assigned", source: "referral", area: "Kyle", budget: "$250k-$350k", timeline: "ASAP", aiScore: 79,
      aiSummary: "Buyer, Kyle, pre-approved $310k, ASAP.",
      assignedAgentIndex: 9, createdAt: daysAgo(4, 8),
      msgs: [
        { dir: "inbound", body: "my sister bought through you all. looking in Kyle", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey denise. are you looking to buy?", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "yes. pre-approved for $310k. need to move soon", isAi: false, offsetSec: 360 },
        { dir: "outbound", body: "got it. are you working with an agent?", isAi: true, offsetSec: 380 },
        { dir: "inbound", body: "no", isAi: false, offsetSec: 400 },
        { dir: "outbound", body: "perfect, let me pass this along to the team. someone will reach out to you soon.", isAi: true, offsetSec: 418 },
        { dir: "outbound", body: "hi Denise, Kevin here. your sister had great things to say. when can we connect?", isAi: false, offsetSec: 2400, agentId: true },
      ],
    },
  ];
}

function buildNeedsActionLeads(): LeadSpec[] {
  return [
    {
      firstName: "Kayla", lastName: "Stewart", status: "needs_action", source: "zillow", area: "Austin", budget: "$400k-$500k", timeline: "ASAP", aiScore: 72,
      aiSummary: "Wants to see a property today. Needs agent.", needsActionReason: "schedule_request",
      createdAt: hoursAgo(3), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "can I see the house on Barton Springs today?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "let me have someone from the team help you with that. they'll reach out shortly.", isAi: true, offsetSec: 22 },
        { dir: "inbound", body: "please hurry, I'm very interested", isAi: false, offsetSec: 120 },
      ],
    },
    {
      firstName: "Adam", lastName: "Flores", status: "needs_action", source: "direct", area: "Round Rock", budget: "$500k-$650k", timeline: "ASAP", aiScore: 70,
      aiSummary: "Wants to submit an offer. Needs agent.", needsActionReason: "asked_for_call",
      createdAt: hoursAgo(5), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "I want to submit an offer on the Round Rock property", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "good question — let me get one of our agents on this. they'll text you.", isAi: true, offsetSec: 18 },
        { dir: "inbound", body: "I have everything ready. can someone call me?", isAi: false, offsetSec: 180 },
      ],
    },
    {
      firstName: "Lindsey", lastName: "Morris", status: "needs_action", source: "referral", area: "Georgetown", budget: "$650k-$800k", timeline: "Within 30 days", aiScore: 68,
      aiSummary: "Asking about showing availability. Needs agent.", needsActionReason: "schedule_request",
      createdAt: daysAgo(1, 2), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "is the Georgetown property available for showing this weekend?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "let me have someone from the team help you with that. they'll reach out shortly.", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "Saturday morning works best", isAi: false, offsetSec: 300 },
      ],
    },
    {
      firstName: "Jake", lastName: "Nguyen", status: "needs_action", source: "website", area: "Cedar Park", budget: "$400k-$500k", timeline: "1-2 months", aiScore: 65,
      aiSummary: "Asking about HOA details. Needs agent.", needsActionReason: "other",
      createdAt: daysAgo(2, 7), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "what are the HOA fees for the Ranch at Brushy Creek?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "good question — let me get one of our agents on this. they'll text you.", isAi: true, offsetSec: 30 },
        { dir: "inbound", body: "also are there any special assessments planned?", isAi: false, offsetSec: 240 },
      ],
    },
    {
      firstName: "Paige", lastName: "Murphy", status: "needs_action", source: "facebook", area: "Lakeway", budget: "$800k-$1M", timeline: "2-3 months", aiScore: 74,
      aiSummary: "Wants a private tour. Needs agent.", needsActionReason: "schedule_request",
      createdAt: daysAgo(3, 4), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "can someone show me the waterfront properties?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "i'll get one of our agents to help with that. they'll be in touch soon.", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "I'm available weekdays only", isAi: false, offsetSec: 480 },
      ],
    },
    {
      firstName: "Dennis", lastName: "Vaughan", status: "needs_action", source: "google", area: "Dripping Springs", budget: "$650k-$800k", timeline: "1-2 months", aiScore: 71,
      aiSummary: "Asking about septic vs sewer. Needs agent.", needsActionReason: "other",
      createdAt: daysAgo(1, 8), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "does that Dripping Springs property have septic or city sewer?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "good question — let me get one of our agents on this. they'll text you.", isAi: true, offsetSec: 24 },
      ],
    },
    {
      firstName: "Fiona", lastName: "Hartley", status: "needs_action", source: "realtor", area: "Pflugerville", budget: "$300k-$400k", timeline: "ASAP", aiScore: 66,
      aiSummary: "Wants to tour a specific home. Needs agent.", needsActionReason: "schedule_request",
      createdAt: daysAgo(2, 4), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "I want to tour the 3-bed on Pecan Street this week", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "let me have someone from the team help you with that. they'll reach out shortly.", isAi: true, offsetSec: 28 },
        { dir: "inbound", body: "Wednesday afternoon or Thursday morning please", isAi: false, offsetSec: 360 },
      ],
    },
    {
      firstName: "Anton", lastName: "Pierce", status: "needs_action", source: "sms", area: "Buda", budget: "$350k-$500k", timeline: "Within 30 days", aiScore: 69,
      aiSummary: "Asking about lot size and flood zone. Needs agent.", needsActionReason: "no_response",
      createdAt: daysAgo(3, 9), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "is the Buda property in a flood zone? what's the lot size?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "i'll get one of our agents to help with that. they'll be in touch soon.", isAi: true, offsetSec: 22 },
      ],
    },
    {
      firstName: "Holly", lastName: "Mercer", status: "needs_action", source: "zillow", area: "Kyle", budget: "$250k-$350k", timeline: "1-2 months", aiScore: 64,
      aiSummary: "Asking for a showing. Needs agent.", needsActionReason: "schedule_request",
      createdAt: daysAgo(4, 3), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "can I schedule a showing for the Kyle home this weekend?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "let me have someone from the team help you with that. they'll reach out shortly.", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "I can do Sunday afternoon", isAi: false, offsetSec: 240 },
      ],
    },
    {
      firstName: "Reginald", lastName: "Blackwell", status: "needs_action", source: "direct", area: "Hutto", budget: "$200k-$300k", timeline: "ASAP", aiScore: 62,
      aiSummary: "Asking about multiple offers and price. Needs agent.", needsActionReason: "no_response",
      createdAt: daysAgo(5, 2), needsHuman: true,
      msgs: [
        { dir: "inbound", body: "has anyone else put in an offer on the Hutto property? is the price negotiable?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "good question — let me get one of our agents on this. they'll text you.", isAi: true, offsetSec: 26 },
      ],
    },
  ];
}

function buildDeadLeads(): LeadSpec[] {
  return [
    {
      firstName: "Ethan", lastName: "Rivera", status: "dead", source: "sms", area: "", budget: "", timeline: "", aiScore: 12,
      aiSummary: "Wrong number.", createdAt: daysAgo(10, 3),
      msgs: [
        { dir: "inbound", body: "wrong number", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "no worries.", isAi: true, offsetSec: 15 },
      ],
    },
    {
      firstName: "Taylor", lastName: "Cook", status: "dead", source: "facebook", area: "Austin", budget: "", timeline: "", aiScore: 18,
      aiSummary: "Spam.", createdAt: daysAgo(12, 6),
      msgs: [
        { dir: "inbound", body: "Hey do you want to buy Instagram followers?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "wrong number.", isAi: true, offsetSec: 20 },
      ],
    },
    {
      firstName: "Logan", lastName: "Rogers", status: "dead", source: "zillow", area: "Austin", budget: "$300k-$400k", timeline: "", aiScore: 22,
      aiSummary: "Unresponsive after follow-ups.", createdAt: daysAgo(14, 8),
      msgs: [
        { dir: "inbound", body: "interested in Austin homes", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey logan. are you looking to buy?", isAi: true, offsetSec: 25 },
        { dir: "outbound", body: "hey logan, still interested? feel free to text back whenever.", isAi: true, offsetSec: 172800 },
        { dir: "outbound", body: "last check — let me know if you're still looking.", isAi: true, offsetSec: 432000 },
      ],
    },
    {
      firstName: "Bianca", lastName: "Watts", status: "dead", source: "google", area: "Round Rock", budget: "", timeline: "", aiScore: 10,
      aiSummary: "Opt-out.", createdAt: daysAgo(8, 5),
      msgs: [
        { dir: "inbound", body: "stop texting me please", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "got it, you've been removed. have a good one.", isAi: true, offsetSec: 12 },
      ],
    },
    {
      firstName: "Keith", lastName: "Dawson", status: "dead", source: "direct", area: "", budget: "", timeline: "", aiScore: 8,
      aiSummary: "Wrong number.", createdAt: daysAgo(11, 2),
      msgs: [
        { dir: "inbound", body: "who is this?", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey, this is Texas Premier Realty. were you looking into buying a home?", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "no wrong number", isAi: false, offsetSec: 180 },
        { dir: "outbound", body: "no worries.", isAi: true, offsetSec: 200 },
      ],
    },
    {
      firstName: "Savannah", lastName: "Weaver", status: "dead", source: "zillow", area: "Cedar Park", budget: "$400k-$500k", timeline: "", aiScore: 20,
      aiSummary: "Unresponsive after follow-ups.", createdAt: daysAgo(13, 4),
      msgs: [
        { dir: "inbound", body: "saw a Cedar Park listing. interested", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey savannah. are you looking to buy?", isAi: true, offsetSec: 28 },
        { dir: "outbound", body: "hey savannah, just checking in. still interested?", isAi: true, offsetSec: 172800 },
        { dir: "outbound", body: "last follow-up — let me know if you'd like to chat.", isAi: true, offsetSec: 432000 },
      ],
    },
    {
      firstName: "Dustin", lastName: "Floyd", status: "dead", source: "facebook", area: "", budget: "", timeline: "", aiScore: 14,
      aiSummary: "Spam / not interested.", createdAt: daysAgo(9, 7),
      msgs: [
        { dir: "inbound", body: "FREE SOLAR PANELS limited time offer!!", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "wrong number.", isAi: true, offsetSec: 18 },
      ],
    },
    {
      firstName: "Marissa", lastName: "Cantu", status: "dead", source: "website", area: "Georgetown", budget: "", timeline: "", aiScore: 16,
      aiSummary: "Opt-out.", createdAt: daysAgo(7, 9),
      msgs: [
        { dir: "inbound", body: "STOP", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "got it, you've been removed. have a good one.", isAi: true, offsetSec: 10 },
      ],
    },
    {
      firstName: "Gregory", lastName: "Cannon", status: "dead", source: "realtor", area: "Pflugerville", budget: "$300k-$400k", timeline: "", aiScore: 24,
      aiSummary: "Unresponsive after initial contact.", createdAt: daysAgo(12, 10),
      msgs: [
        { dir: "inbound", body: "looking at Pflugerville homes", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey gregory. are you looking to buy?", isAi: true, offsetSec: 22 },
        { dir: "outbound", body: "hey gregory, still interested? let me know.", isAi: true, offsetSec: 172800 },
      ],
    },
    {
      firstName: "Pamela", lastName: "Lyons", status: "dead", source: "referral", area: "Lakeway", budget: "$800k-$1M", timeline: "", aiScore: 19,
      aiSummary: "Not ready, asked to be removed.", createdAt: daysAgo(10, 6),
      msgs: [
        { dir: "inbound", body: "my friend gave you my number but I'm not ready to buy yet", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "no worries at all. feel free to reach out whenever you're ready.", isAi: true, offsetSec: 25 },
        { dir: "inbound", body: "actually just take me off the list please", isAi: false, offsetSec: 300 },
        { dir: "outbound", body: "got it, you've been removed. have a good one.", isAi: true, offsetSec: 322 },
      ],
    },
    {
      firstName: "Ronnie", lastName: "Sweeney", status: "dead", source: "sms", area: "", budget: "", timeline: "", aiScore: 9,
      aiSummary: "Wrong number.", createdAt: daysAgo(13, 8),
      msgs: [
        { dir: "inbound", body: "this is a business line not personal", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "no worries.", isAi: true, offsetSec: 14 },
      ],
    },
    {
      firstName: "Yolanda", lastName: "Barker", status: "dead", source: "google", area: "Dripping Springs", budget: "$500k-$650k", timeline: "", aiScore: 21,
      aiSummary: "Decided to stay in current home.", createdAt: daysAgo(11, 5),
      msgs: [
        { dir: "inbound", body: "we were looking at Dripping Springs but decided to stay put", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "no worries at all. feel free to reach out if anything changes.", isAi: true, offsetSec: 30 },
      ],
    },
    {
      firstName: "Franklin", lastName: "Odom", status: "dead", source: "website", area: "Buda", budget: "$250k-$350k", timeline: "", aiScore: 23,
      aiSummary: "Unresponsive after follow-ups.", createdAt: daysAgo(14, 3),
      msgs: [
        { dir: "inbound", body: "checking out Buda area homes", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey franklin. are you looking to buy?", isAi: true, offsetSec: 20 },
        { dir: "outbound", body: "hey franklin, still interested? just checking in.", isAi: true, offsetSec: 172800 },
        { dir: "outbound", body: "last check — let me know if you're still looking.", isAi: true, offsetSec: 432000 },
      ],
    },
    {
      firstName: "Crystal", lastName: "Lamb", status: "dead", source: "facebook", area: "", budget: "", timeline: "", aiScore: 11,
      aiSummary: "Opt-out.", createdAt: daysAgo(9, 11),
      msgs: [
        { dir: "inbound", body: "unsubscribe", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "got it, you've been removed. have a good one.", isAi: true, offsetSec: 15 },
      ],
    },
    {
      firstName: "Vernon", lastName: "Petty", status: "dead", source: "direct", area: "Kyle", budget: "", timeline: "", aiScore: 13,
      aiSummary: "Wrong number.", createdAt: daysAgo(12, 4),
      msgs: [
        { dir: "inbound", body: "I think you have the wrong person", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "no worries.", isAi: true, offsetSec: 18 },
      ],
    },
    {
      firstName: "Iris", lastName: "Melton", status: "dead", source: "zillow", area: "San Marcos", budget: "$300k-$400k", timeline: "", aiScore: 25,
      aiSummary: "Decided to rent instead.", createdAt: daysAgo(10, 10),
      msgs: [
        { dir: "inbound", body: "actually we decided to rent for now. maybe next year", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "totally understand. feel free to reach out when you're ready.", isAi: true, offsetSec: 22 },
      ],
    },
    {
      firstName: "Lance", lastName: "Coffey", status: "dead", source: "referral", area: "Hutto", budget: "$200k-$300k", timeline: "", aiScore: 17,
      aiSummary: "Not in market, asked to stop.", createdAt: daysAgo(8, 8),
      msgs: [
        { dir: "inbound", body: "not interested in buying right now", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "no worries at all. feel free to reach out whenever you're ready.", isAi: true, offsetSec: 20 },
        { dir: "inbound", body: "please don't text me again", isAi: false, offsetSec: 180 },
        { dir: "outbound", body: "got it, you've been removed. have a good one.", isAi: true, offsetSec: 200 },
      ],
    },
    {
      firstName: "Tammy", lastName: "Buckley", status: "dead", source: "google", area: "Leander", budget: "$350k-$500k", timeline: "", aiScore: 20,
      aiSummary: "Unresponsive.", createdAt: daysAgo(13, 6),
      msgs: [
        { dir: "inbound", body: "looking at Leander", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey tammy. are you looking to buy?", isAi: true, offsetSec: 24 },
        { dir: "outbound", body: "hey tammy, just following up. still interested?", isAi: true, offsetSec: 172800 },
      ],
    },
    {
      firstName: "Mario", lastName: "Stokes", status: "dead", source: "sms", area: "New Braunfels", budget: "", timeline: "", aiScore: 15,
      aiSummary: "Opt-out.", createdAt: daysAgo(7, 5),
      msgs: [
        { dir: "inbound", body: "remove me from your list", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "got it, you've been removed. have a good one.", isAi: true, offsetSec: 12 },
      ],
    },
    {
      firstName: "Celeste", lastName: "Villarreal", status: "dead", source: "website", area: "Bastrop", budget: "$300k-$400k", timeline: "", aiScore: 22,
      aiSummary: "Unresponsive after initial reply.", createdAt: daysAgo(14, 5),
      msgs: [
        { dir: "inbound", body: "interested in Bastrop land", isAi: false, offsetSec: 0 },
        { dir: "outbound", body: "hey celeste. are you looking to buy?", isAi: true, offsetSec: 26 },
        { dir: "outbound", body: "hey celeste, still interested? let me know.", isAi: true, offsetSec: 172800 },
        { dir: "outbound", body: "last follow-up — reach out anytime if you want to chat.", isAi: true, offsetSec: 432000 },
      ],
    },
  ];
}

export async function seedDatabase(clerkId: string, email: string, name: string) {
  const existingBrokerage = await db.query.brokerages.findFirst({
    where: (b, { eq: e }) => e(b.name, "Texas Premier Realty"),
  });

  let brokerageId: string;

  if (existingBrokerage) {
    brokerageId = existingBrokerage.id;

    const existingLeads = await db
      .select({ id: leads.id })
      .from(leads)
      .where(eq(leads.brokerageId, brokerageId));
    for (const lead of existingLeads) {
      await db.delete(leadNotes).where(eq(leadNotes.leadId, lead.id));
    }

    await db.delete(messages).where(eq(messages.brokerageId, brokerageId));
    await db.delete(leads).where(eq(leads.brokerageId, brokerageId));
    await db.delete(routingRules).where(eq(routingRules.brokerageId, brokerageId));
    await db.delete(replyTemplates).where(eq(replyTemplates.brokerageId, brokerageId));
  } else {
    const [brokerage] = await db.insert(brokerages).values({
      name: "Texas Premier Realty",
      slug: "texas-premier-realty",
      plan: "pro",
      subscriptionStatus: "active",
      twilioFromNumber: TWILIO_FROM,
      timezone: "America/Chicago",
      aiProvider: "openai",
      aiModel: "gpt-4o",
      routingMode: "round-robin",
      notifyEmailNewLead: true,
      notifySmsHotLead: true,
      reEngagementEnabled: true,
      reEngagementDays: 14,
    }).returning();
    brokerageId = brokerage.id;
  }

  const existingOwner = await db.query.users.findFirst({
    where: (u, { eq: e }) => e(u.clerkId, clerkId),
  });

  if (existingOwner) {
    await db.update(users).set({
      brokerageId,
      role: "owner",
      platformRole: "super_admin",
      name,
      isActive: true,
    }).where(eq(users.id, existingOwner.id));
  } else {
    await db.insert(users).values({
      clerkId,
      email,
      name,
      role: "owner",
      brokerageId,
      platformRole: "super_admin",
      isActive: true,
      routingWeight: 5,
    });
  }

  const agentData = [
    { name: "Maria Santos", email: "maria@texaspremier.test", phone: "+15125551001", weight: 7 },
    { name: "Jake Mitchell", email: "jake@texaspremier.test", phone: "+15125551002", weight: 5 },
    { name: "Priya Patel", email: "priya@texaspremier.test", phone: "+15125551003", weight: 6 },
    { name: "Cody Barnes", email: "cody@texaspremier.test", phone: "+15125551004", weight: 4 },
    { name: "Tanya Reeves", email: "tanya@texaspremier.test", phone: "+15125551005", weight: 6 },
    { name: "Rachel Nguyen", email: "rachel@texaspremier.test", phone: "+15125551006", weight: 5 },
    { name: "Diana Ortiz", email: "diana@texaspremier.test", phone: "+15125551007", weight: 7 },
    { name: "Marcus Bell", email: "marcus@texaspremier.test", phone: "+15125551008", weight: 3 },
    { name: "Lena Kowalski", email: "lena@texaspremier.test", phone: "+15125551009", weight: 8 },
    { name: "Kevin Tran", email: "kevin@texaspremier.test", phone: "+15125551010", weight: 5 },
  ];

  const agentIds: string[] = [];
  for (const a of agentData) {
    const existing = await db.query.users.findFirst({
      where: (u, { eq: e }) => e(u.email, a.email),
    });
    if (existing) {
      await db.update(users).set({
        brokerageId,
        role: "agent",
        name: a.name,
        phone: a.phone,
        isActive: true,
        routingWeight: a.weight,
      }).where(eq(users.id, existing.id));
      agentIds.push(existing.id);
    } else {
      const [agent] = await db.insert(users).values({
        email: a.email,
        name: a.name,
        phone: a.phone,
        role: "agent",
        brokerageId,
        isActive: true,
        routingWeight: a.weight,
      }).returning();
      agentIds.push(agent.id);
    }
  }

  const allSpecs: LeadSpec[] = [
    ...buildNewLeads(),
    ...buildContactedLeads(),
    ...buildQualifiedLeads(),
    ...buildAssignedLeads(agentIds),
    ...buildNeedsActionLeads(),
    ...buildDeadLeads(),
  ];

  const noteVariants = [
    (s: LeadSpec) => `Spoke with ${s.firstName}, very interested in ${s.area}. Pre-approved and motivated.`,
    (s: LeadSpec) => `Following up next week. Client prefers ${s.area} area, budget around ${s.budget}.`,
    (s: LeadSpec) => `${s.firstName} is pre-approved and ready to start looking. Timeline: ${s.timeline}.`,
    (s: LeadSpec) => `Client wants ${s.area}. Budget ${s.budget}. Seems serious.`,
    (s: LeadSpec) => `Good conversation with ${s.firstName}. Ready to schedule viewings soon.`,
    (s: LeadSpec) => `${s.firstName} needs ${s.area} within ${s.timeline}. Pre-approved.`,
    (s: LeadSpec) => `Motivated buyer. ${s.area}, ${s.budget}. Will follow up this week.`,
  ];

  let leadIndex = 0;
  for (const spec of allSpecs) {
    const phone = genPhone(leadIndex);
    const fullName = `${spec.firstName} ${spec.lastName}`;
    const firstMsgTime = spec.createdAt;

    const lastMsgOffset = spec.msgs.length > 0 ? spec.msgs[spec.msgs.length - 1].offsetSec : 0;
    const lastContactAt = new Date(firstMsgTime.getTime() + lastMsgOffset * 1000);

    let assignedAgentId: string | null = null;
    if (spec.status === "assigned" && spec.assignedAgentIndex !== undefined) {
      assignedAgentId = agentIds[spec.assignedAgentIndex];
    } else if (spec.status === "assigned") {
      assignedAgentId = agentIds[leadIndex % agentIds.length];
    }

    const [lead] = await db.insert(leads).values({
      brokerageId,
      phone,
      name: fullName,
      email: `${spec.firstName.toLowerCase()}.${spec.lastName.toLowerCase()}@example.com`,
      source: spec.source,
      status: spec.status as any,
      needsActionReason: spec.needsActionReason || null,
      assignedAgentId,
      aiScore: spec.aiScore,
      aiSummary: spec.aiSummary,
      propertyInterest: spec.area || null,
      budget: spec.budget || null,
      timeline: spec.timeline || null,
      consentedAt: firstMsgTime,
      tags: ["demo"],
      metadata: spec.needsHuman ? { needsHuman: true, isDemo: true } : { isDemo: true },
      firstContactAt: firstMsgTime,
      lastContactAt,
      createdAt: firstMsgTime,
      updatedAt: lastContactAt,
    }).returning();

    for (const msg of spec.msgs) {
      const msgTime = new Date(firstMsgTime.getTime() + msg.offsetSec * 1000);
      const isAgentMsg = msg.agentId === true;

      await db.insert(messages).values({
        leadId: lead.id,
        brokerageId,
        direction: msg.dir,
        body: msg.body,
        fromNumber: msg.dir === "inbound" ? phone : TWILIO_FROM,
        toNumber: msg.dir === "inbound" ? TWILIO_FROM : phone,
        isAiGenerated: msg.isAi,
        sentByUserId: isAgentMsg ? assignedAgentId : null,
        createdAt: msgTime,
      });
    }

    if (spec.status === "qualified" || spec.status === "assigned") {
      const noteFn = noteVariants[leadIndex % noteVariants.length];
      await db.insert(leadNotes).values({
        leadId: lead.id,
        brokerageId,
        userId: agentIds[leadIndex % agentIds.length],
        content: noteFn(spec),
        createdAt: lastContactAt,
      });
    }

    leadIndex++;
  }

  for (let i = 0; i < agentIds.length; i++) {
    await db.insert(routingRules).values({
      brokerageId,
      name: `Route to ${agentData[i]?.name ?? "Agent"}`,
      priority: i,
      targetAgentId: agentIds[i],
      isActive: true,
    }).onConflictDoNothing();
  }

  const defaultTemplates = [
    { label: "Ask timeline", body: "When are you looking to make a move? Just want to make sure I'm sending you the right listings." },
    { label: "Pre-approval check", body: "Have you had a chance to get pre-approved yet? I can connect you with a great lender if needed." },
    { label: "Area interest", body: "Any particular neighborhoods or areas you're focusing on? I can narrow things down for you." },
    { label: "Schedule showing", body: "I have a few properties I think you'd love. What does your schedule look like this week?" },
    { label: "Follow up", body: "Hey, just checking in! Any updates on your home search? Happy to help however I can." },
  ];

  for (const tmpl of defaultTemplates) {
    await db.insert(replyTemplates).values({
      brokerageId,
      label: tmpl.label,
      body: tmpl.body,
    }).onConflictDoNothing();
  }

  return {
    brokerageId,
    leadsCreated: allSpecs.length,
    agentsCreated: agentData.length,
    routingRules: agentIds.length,
    replyTemplates: defaultTemplates.length,
    distribution: {
      new: 16,
      contacted: 30,
      qualified: 35,
      assigned: 40,
      needs_action: 10,
      dead: 20,
    },
  };
}

export async function clearSeedData() {
  const brokerage = await db.query.brokerages.findFirst({
    where: (b, { eq: e }) => e(b.name, "Texas Premier Realty"),
  });

  if (!brokerage) {
    return { message: "No test brokerage found to clear." };
  }

  const brokerageLeads = await db
    .select({ id: leads.id })
    .from(leads)
    .where(eq(leads.brokerageId, brokerage.id));

  for (const lead of brokerageLeads) {
    await db.delete(leadNotes).where(eq(leadNotes.leadId, lead.id));
  }

  await db.delete(messages).where(eq(messages.brokerageId, brokerage.id));
  await db.delete(leads).where(eq(leads.brokerageId, brokerage.id));
  await db.delete(routingRules).where(eq(routingRules.brokerageId, brokerage.id));
  await db.delete(replyTemplates).where(eq(replyTemplates.brokerageId, brokerage.id));

  const testEmails = [
    "maria@texaspremier.test", "jake@texaspremier.test", "priya@texaspremier.test", "cody@texaspremier.test",
    "tanya@texaspremier.test", "rachel@texaspremier.test", "diana@texaspremier.test", "marcus@texaspremier.test",
    "lena@texaspremier.test", "kevin@texaspremier.test",
  ];
  for (const email of testEmails) {
    await db.delete(users).where(eq(users.email, email));
  }

  return {
    message: "Test data cleared. Brokerage preserved.",
    brokerageId: brokerage.id,
  };
}

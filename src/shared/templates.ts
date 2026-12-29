import type { MatchMode, WorkflowEdgeDTO, WorkflowNodeDTO } from "./types";

export interface BuiltInTemplate {
  slug: string;
  name: string;
  category: string;
  audience: string;
  description: string;
  goal: string;
  keywords: string[];
  matchMode: MatchMode;
  publicReplyText: string;
  dmMessage: string;
  linkUrl?: string;
  linkType?: "WEBSITE" | "PDF" | "CALENDAR" | "CHECKOUT";
  buttons?: Array<{ type: "web_url" | "postback"; title: string; url?: string; payload?: string }>;
  quickReplies?: Array<{ title: string; payload: string }>;
  accent: "indigo" | "emerald" | "rose" | "amber";
}

/**
 * Built-in Campaign Templates (preserving all 8 templates from im-anishraj/instagram-comment-to-dm
 * plus PDF & follow-gate enhancements).
 */
export const SYSTEM_TEMPLATES: BuiltInTemplate[] = [
  {
    slug: "dtc-product-link",
    name: "DTC Product Link Drop",
    category: "Social commerce",
    audience: "DTC brands",
    description:
      "Turn comments like LINK or SHOP into a private reply with the exact product page, size guide, or launch bundle.",
    goal: "Product link request",
    keywords: ["LINK", "SHOP", "BUY"],
    matchMode: "EXACT",
    publicReplyText: "Sent you the product link in your DMs, @{username}!",
    dmMessage:
      "Hey {username}, here is the product link you asked for: {link}",
    linkUrl: "https://yourstore.com/product",
    linkType: "WEBSITE",
    buttons: [{ type: "web_url", title: "Shop Now", url: "{link}" }],
    accent: "indigo",
  },
  {
    slug: "real-estate-lead-form",
    name: "Real Estate Lead Form",
    category: "Lead generation",
    audience: "Agents & brokers",
    description:
      "Send buyers or sellers a valuation form, booking link, or neighborhood guide after they comment on a listing reel.",
    goal: "Lead magnet delivery",
    keywords: ["HOME", "LISTING", "VALUE"],
    matchMode: "EXACT",
    publicReplyText: "Just sent the property details to your DM, @{username}!",
    dmMessage:
      "Hey {username}, here is the form to get the property details and next available showing slots: {link}",
    linkUrl: "https://yourlink.com/home",
    linkType: "CALENDAR",
    buttons: [{ type: "web_url", title: "Book Showing", url: "{link}" }],
    accent: "emerald",
  },
  {
    slug: "fitness-plan",
    name: "Fitness Plan PDF Download",
    category: "Creator funnels",
    audience: "Coaches & creators",
    description:
      "Deliver a downloadable workout PDF, macro guide, or coaching intake form when followers comment PLAN, FIT, or START.",
    goal: "PDF lead magnet delivery",
    keywords: ["PLAN", "FIT", "START"],
    matchMode: "EXACT",
    publicReplyText: "Check your DMs @{username} — your workout PDF is waiting!",
    dmMessage:
      "Hey {username}, here is the free PDF workout plan from the reel: {link}",
    linkUrl: "https://yourlink.com/fitness-plan.pdf",
    linkType: "PDF",
    buttons: [{ type: "web_url", title: "Download PDF", url: "{link}" }],
    quickReplies: [
      { title: "Got it, thanks!", payload: "ACK_PDF" },
      { title: "1:1 Coaching Info", payload: "COACHING_INFO" },
    ],
    accent: "rose",
  },
  {
    slug: "course-webinar",
    name: "Course Webinar Invite",
    category: "Education",
    audience: "Course sellers",
    description:
      "Send webinar registration or lesson links to followers who comment WEBINAR, CLASS, or LEARN on educational posts.",
    goal: "Launch waitlist",
    keywords: ["WEBINAR", "CLASS", "LEARN"],
    matchMode: "EXACT",
    publicReplyText: "Sent the class invite to your DMs, @{username}!",
    dmMessage:
      "Hey {username}, here is the free class registration link: {link}",
    linkUrl: "https://yourlink.com/webinar",
    linkType: "WEBSITE",
    buttons: [{ type: "web_url", title: "Save My Seat", url: "{link}" }],
    accent: "amber",
  },
  {
    slug: "beauty-price-list",
    name: "Beauty Service Price List",
    category: "Local services",
    audience: "Salons & spas",
    description:
      "Reply with pricing, booking links, and service menus when people comment PRICE, MENU, or BOOK.",
    goal: "Price or availability reply",
    keywords: ["PRICE", "MENU", "BOOK"],
    matchMode: "EXACT",
    publicReplyText: "Just DM'd you our price menu and booking link, @{username}!",
    dmMessage:
      "Hey {username}, here is our service menu and booking link: {link}",
    linkUrl: "https://yourlink.com/booking",
    linkType: "CALENDAR",
    accent: "rose",
  },
  {
    slug: "restaurant-menu",
    name: "Restaurant Menu & Reservation",
    category: "Hospitality",
    audience: "Restaurants & cafes",
    description:
      "Send menus, reservation links, or event specials when guests comment MENU, TABLE, or RESERVE.",
    goal: "Reservation funnel",
    keywords: ["MENU", "TABLE", "RESERVE"],
    matchMode: "EXACT",
    publicReplyText: "Sent our menu & table booking link to your DMs, @{username}!",
    dmMessage:
      "Hey {username}, here is our menu and reservation link: {link}",
    linkUrl: "https://yourlink.com/menu",
    linkType: "WEBSITE",
    accent: "amber",
  },
  {
    slug: "event-rsvp",
    name: "Event RSVP Campaign",
    category: "Events",
    audience: "Venues & communities",
    description:
      "Send RSVP forms, calendar links, or ticket pages after someone comments RSVP, TICKET, or JOIN.",
    goal: "Event RSVP",
    keywords: ["RSVP", "TICKET", "JOIN"],
    matchMode: "EXACT",
    publicReplyText: "Sent the RSVP link to your DMs, @{username}!",
    dmMessage:
      "Hey {username}, here is the RSVP link with event details: {link}",
    linkUrl: "https://yourlink.com/rsvp",
    linkType: "WEBSITE",
    accent: "emerald",
  },
  {
    slug: "creator-media-kit",
    name: "Creator Media Kit Reply",
    category: "Creator business",
    audience: "Creators & agencies",
    description:
      "Send a PDF media kit, rate card, or brand inquiry form when brands comment COLLAB, KIT, or RATES.",
    goal: "Brand partnership inquiry",
    keywords: ["COLLAB", "KIT", "RATES"],
    matchMode: "EXACT",
    publicReplyText: "Sent my media kit to your DMs, @{username}!",
    dmMessage:
      "Hey {username}, here is my media kit and partnership form: {link}",
    linkUrl: "https://yourlink.com/media-kit.pdf",
    linkType: "PDF",
    accent: "indigo",
  },
];

export function buildDefaultWorkflowGraph(params: {
  postId: string;
  keywords: string[];
  matchMode: MatchMode;
  publicReplyEnabled: boolean;
  publicReplyText?: string;
  dmMessage: string;
  linkUrl?: string;
  linkType?: "WEBSITE" | "PDF" | "CALENDAR" | "CHECKOUT";
  followVerificationEnabled?: boolean;
  followPromptMessage?: string;
  buttons?: Array<{ type: "web_url" | "postback"; title: string; url?: string; payload?: string }>;
  quickReplies?: Array<{ title: string; payload: string }>;
}): { nodes: WorkflowNodeDTO[]; edges: WorkflowEdgeDTO[] } {
  const nodes: WorkflowNodeDTO[] = [
    {
      nodeKey: "trigger_1",
      nodeType: "TRIGGER",
      label: "Post Comment Trigger",
      positionX: 80,
      positionY: 160,
      config: {
        postId: params.postId,
        matchMode: params.matchMode,
        caseSensitive: false,
        keywords: params.keywords,
      },
    },
  ];

  const edges: WorkflowEdgeDTO[] = [];
  let prevKey = "trigger_1";
  let nextX = 360;

  if (params.publicReplyEnabled && params.publicReplyText) {
    nodes.push({
      nodeKey: "public_reply_1",
      nodeType: "PUBLIC_REPLY",
      label: "Public Comment Reply",
      positionX: nextX,
      positionY: 160,
      config: {
        replyTemplates: [params.publicReplyText],
      },
    });
    edges.push({
      sourceNodeKey: prevKey,
      targetNodeKey: "public_reply_1",
      sourceHandle: "default",
      label: "Matched",
    });
    prevKey = "public_reply_1";
    nextX += 280;
  }

  if (params.followVerificationEnabled) {
    nodes.push({
      nodeKey: "follow_1",
      nodeType: "FOLLOW_CHECK",
      label: "Follow Verification",
      positionX: nextX,
      positionY: 160,
      config: {
        followPromptText:
          params.followPromptMessage ??
          "Tap Follow on our profile and reply DONE to unlock your link!",
        skipIfUnsupported: true,
      },
    });
    edges.push({
      sourceNodeKey: prevKey,
      targetNodeKey: "follow_1",
      sourceHandle: "default",
      label: "Next",
    });
    prevKey = "follow_1";
    nextX += 280;
  }

  const msgNodeType = params.buttons?.length
    ? "BUTTONS"
    : params.linkUrl
      ? "LINK_DELIVERY"
      : "MESSAGE";

  nodes.push({
    nodeKey: "dm_1",
    nodeType: msgNodeType,
    label:
      msgNodeType === "LINK_DELIVERY"
        ? "Send Link / PDF DM"
        : msgNodeType === "BUTTONS"
          ? "Send DM with Buttons"
          : "Send Private Reply DM",
    positionX: nextX,
    positionY: 160,
    config: {
      text: params.dmMessage,
      linkUrl: params.linkUrl,
      linkType: params.linkType ?? "WEBSITE",
      buttons: params.buttons ?? [],
      quickReplies: params.quickReplies ?? [],
    },
  });
  edges.push({
    sourceNodeKey: prevKey,
    targetNodeKey: "dm_1",
    sourceHandle: params.followVerificationEnabled ? "following" : "default",
    label: params.followVerificationEnabled ? "Following / Fallback" : "Next",
  });
  prevKey = "dm_1";
  nextX += 280;

  nodes.push({
    nodeKey: "end_1",
    nodeType: "END",
    label: "Workflow Complete",
    positionX: nextX,
    positionY: 160,
    config: {},
  });
  edges.push({
    sourceNodeKey: prevKey,
    targetNodeKey: "end_1",
    sourceHandle: "default",
    label: "Done",
  });

  return { nodes, edges };
}

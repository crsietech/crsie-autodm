export interface TrackedLinkRef {
  slug: string;
  destinationUrl: string;
}

/**
 * Renders DM / public reply templates with personalization and tracked links.
 * Migrated from im-anishraj/instagram-comment-to-dm `lib/tracking/message.ts`.
 */
export function buildTrackedUrl(slug: string, baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, "")}/r/${slug}`;
}

export function renderMessageWithTracking(params: {
  message: string;
  commenterUsername?: string | null;
  trackedLinks?: TrackedLinkRef[];
  baseUrl: string;
}): string {
  const safeUsername = params.commenterUsername?.trim() || "there";
  const rendered = params.message.replace(/\{username\}/gi, safeUsername);

  const primaryLink = params.trackedLinks?.[0];
  if (!primaryLink) return rendered;

  const trackedUrl = buildTrackedUrl(primaryLink.slug, params.baseUrl);
  if (/\{link\}/i.test(rendered)) {
    return rendered.replace(/\{link\}/gi, trackedUrl);
  }

  if (rendered.includes(primaryLink.destinationUrl)) {
    return rendered.replaceAll(primaryLink.destinationUrl, trackedUrl);
  }

  const withoutTrailingSlash = primaryLink.destinationUrl.replace(/\/$/, "");
  if (withoutTrailingSlash && rendered.includes(withoutTrailingSlash)) {
    return rendered.replaceAll(withoutTrailingSlash, trackedUrl);
  }

  return rendered;
}

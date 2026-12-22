/**
 * Who hears about new stories and volunteer photos: POST_BRIEF_NOTIFY_TO, a
 * comma-separated list, or else the person who builds the posts — at the org
 * address, never a personal one.
 */
export function contentTeamRecipients(): string[] {
  const list = (process.env.POST_BRIEF_NOTIFY_TO ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : ['ephifer@josephcentergj.com'];
}

export const NOTIFY_FROM = () => `The Joseph Center Dashboard <${process.env.QUOTE_REVIEW_FROM_EMAIL || 'no-reply@josephcentergj.com'}>`;

import type { CmssyDataCacheOptions } from "@cmssy/next/server";
import { BRANDING_CONTEXT_KEY } from "@/lib/cmssy/branding";
import { LATEST_POSTS_CONTEXT_KEY, POSTS_CONTEXT_KEY } from "@/lib/posts";
import { blogPage, posts } from "@/services/posts";
import { siteBranding } from "@/services/site";

export const BLOG_SLUG = "/blog";
const LATEST = 3;

/**
 * Site-wide values every block may read from `context.app`: branding, the
 * latest posts, and on the blog page the full post list.
 */
export async function buildAppContext(
  slug: string,
  locale: string,
  cache?: CmssyDataCacheOptions,
  preview = false,
): Promise<Record<string, unknown>> {
  const article = slug.match(/^\/blog\/([^/]+)$/);
  const [branding, all, page] = await Promise.all([
    siteBranding(cache),
    posts(locale, cache),
    article ? blogPage(article[1], locale, cache, preview) : null,
  ]);
  // Cards need no article HTML (which may contain embedded images).
  const cards = all.map((post) => ({ ...post, body: "" }));
  return {
    [BRANDING_CONTEXT_KEY]: branding,
    [LATEST_POSTS_CONTEXT_KEY]: cards.slice(0, LATEST),
    ...(slug === BLOG_SLUG && { [POSTS_CONTEXT_KEY]: cards }),
    ...(page?.post && { blogPost: { ...page.post, body: "" } }),
  };
}

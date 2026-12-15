import { cache as memo } from "react";
import { unstable_cache } from "next/cache";
import { CMSSY_CONTENT_TAG, cmssyCachedFetch, type CmssyDataCacheOptions } from "@cmssy/next/server";
import type { CmssyLocalizedValue } from "@cmssy/react";
import { fetchAllCmssyPageSummaries } from "@cmssy/core";
import { localizedPath, resolveApiUrl } from "@cmssy/core/internal";
import { cmssy } from "@/cmssy.config";
import { siteLocales } from "@/lib/cmssy/locales";
import { cmssyClient } from "@/lib/cmssy/client";
import type { CmssyPageData } from "@cmssy/react";
import {
  PublicPageByIdDocument,
  PublicPageMetaDocument,
} from "@/lib/graphql/generated/graphql";
import { siteConfig } from "@/services/site";
import { localize } from "@/utils/localize";

/** Published page paths for generateStaticParams, once per enabled language. */
export async function publishedPaths(): Promise<{ path: string[] }[]> {
  const [locales, pages] = await Promise.all([
    siteLocales(),
    pageSummaries("build"),
  ]);

  return pages
    .filter((page) => !page.slug.startsWith("/blog/") && page.publishedAt)
    .flatMap((page) =>
      locales.locales.map((locale) => ({
        path: localizedPath(page.slug, locale, locales.defaultLocale)
          .split("/")
          .filter(Boolean),
      })),
    );
}

// Every scan reads live cursor windows, including the verification pass.
async function pageSummaries(mode?: "build") {
  const read = () => fetchAllCmssyPageSummaries(cmssy, { retry: mode ?? {}, verifyRoutes: true });
  try {
    return await read();
  } catch (error) {
    // Core reports concurrent route changes separately from transport retries.
    if (!(error instanceof Error) ||
        !/^(Published pages changed during pagination|Duplicate page (path|ID))\. Retry /.test(error.message)) {
      throw error;
    }
    return read();
  }
}

async function exportPages() {
  const pages = await pageSummaries();
  return pages
    .filter((page) => !page.slug.startsWith("/blog/") && page.publishedAt)
    .map(({ id, slug, updatedAt, publishedAt }) => ({ id, slug, updatedAt: updatedAt ?? publishedAt! }));
}

async function markdownSummaries(cache: CmssyDataCacheOptions) {
  // Keep late writes from a previous publish out of the new cache entry.
  const scope = [resolveApiUrl(cmssy.apiUrl), cmssy.org, cmssy.workspaceSlug];
  const tags = [CMSSY_CONTENT_TAG, ...(cache.tags ?? [])];
  const version = await unstable_cache(
    async () => crypto.randomUUID(),
    ["published-pages-generation", ...scope],
    { tags, revalidate: false },
  )();
  return unstable_cache(
    exportPages,
    ["published-pages", ...scope, version],
    { tags, revalidate: cache.revalidate },
  )();
}

/** The sitemap reads live. Markdown exports share the tagged page list. */
export async function publishedPages(
  cache?: CmssyDataCacheOptions,
): Promise<{ slug: string; updatedAt: string }[]> {
  const pages = cache && cache.revalidate !== 0 ? await markdownSummaries(cache) : await exportPages();
  // Resolve the fallback after the scan. Site settings have their own cache
  // lifetime and may change independently of the page list.
  const site = await siteConfig(cache);
  return pages
    .filter((page) => page.id !== site?.notFoundPageId)
    .map(({ slug, updatedAt }) => ({ slug, updatedAt }));
}

export type PageMeta = { title: string; description: string };

/**
 * SEO title and description of one page (Settings -> SEO in the editor),
 * localized to `locale`. Null when the page does not exist.
 */
async function fetchPageMeta(
  slug: string,
  locale: string,
  cache?: CmssyDataCacheOptions,
): Promise<PageMeta | null> {
  const data = await cmssyClient.query(
    PublicPageMetaDocument,
    { workspaceSlug: cmssy.workspaceSlug, slug },
    {
      public: true,
      retry: {},
      ...(cache ? { fetch: cmssyCachedFetch(cache) } : {}),
    },
  );
  const page = data.public.page.get;
  if (!page) return null;
  const pick = (value: unknown) =>
    localize(value as CmssyLocalizedValue | undefined, locale);

  return {
    title: pick(page.seoTitle) || pick(page.displayName),
    description: pick(page.seoDescription),
  };
}

export const pageMeta = memo(fetchPageMeta);

/**
 * The published 404 page chosen in cmssy (Settings -> Site), as the SDK's page
 * renderer expects it. Null when none is set or it is not published.
 */
export async function notFoundPage(
  cache?: CmssyDataCacheOptions,
): Promise<CmssyPageData | null> {
  const site = await siteConfig(cache);
  if (!site?.notFoundPageId) return null;

  const data = await cmssyClient.query(
    PublicPageByIdDocument,
    { workspaceSlug: cmssy.workspaceSlug, pageId: site.notFoundPageId },
    {
      public: true,
      retry: {},
      ...(cache ? { fetch: cmssyCachedFetch(cache) } : {}),
    },
  );
  const page = data.public.page.getById;
  if (!page) return null;

  return {
    id: page.id,
    slug: page.slug,
    pageType: page.pageType,
    blocks: page.publishedBlocks,
  };
}

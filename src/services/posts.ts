import { cache as memo } from "react";
import { withCmssyRecordDraft, cmssyCachedFetch, type CmssyDataCacheOptions } from "@cmssy/next/server";
import type { ResolvedMedia } from "@cmssy/core";
import { cmssy } from "@/cmssy.config";
import { BlogPageDocument, BlogPagesDocument, PublicModelRecordsDocument } from "@/lib/graphql/generated/graphql";
import { cmssyClient } from "@/lib/cmssy/client";
import { siteLocales } from "@/lib/cmssy/locales";
import { getBlockContentForLanguage } from "@cmssy/core/internal";
import { localize } from "@/utils/localize";
import type { CmssyLocalizedValue } from "@cmssy/react";
import { postSlug, type Post } from "@/lib/posts";
import { siteConfig } from "@/services/site";

const MODEL = "post";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function parsePost(record: { id: string; data: unknown; updatedAt: string }): Post | null {
  const data = (record.data ?? {}) as Record<string, unknown>;
  const slug = text(data.slug);
  if (!slug) return null;
  return {
    id: record.id,
    slug,
    title: text(data.title),
    excerpt: text(data.excerpt),
    body: text(data.body),
    cover: data.cover && typeof data.cover === "object" ? (data.cover as ResolvedMedia) : null,
    publishedAt: text(data.publishedAt).slice(0, 10),
    updatedOn: text(data.updatedOn).slice(0, 10) || null,
    author: text(data.author),
    tags: Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === "string") : [],
    inEnglish: data.inEnglish === true,
    seoTitle: text(data.seoTitle),
    seoDescription: text(data.seoDescription),
    updatedAt: record.updatedAt,
  };
}

// A page owns its slug even when the requested translation is unavailable.
export const blogPage = memo(async function blogPage(
  slug: string, locale: string, cache?: CmssyDataCacheOptions, preview = false,
) {
  const [data, locales] = await Promise.all([
    cmssyClient.query(
      BlogPageDocument,
      { workspaceSlug: cmssy.workspaceSlug, slug: postSlug(slug), ...(preview && { previewSecret: cmssy.draftSecret }) },
      { public: true, retry: {}, ...(cache && !preview && { fetch: cmssyCachedFetch(cache) }) },
    ),
    siteLocales(),
  ]);
  const page = data.public.page.get;
  if (!page || page.pageType !== "blog-post" || (!preview && !page.publishedAt)) return null;
  const fields = Object.fromEntries(page.customFields.map(({ fieldKey, value }) => [fieldKey, value]));
  const block = (preview ? page.blocks : page.publishedBlocks).find((b) => b.type === "content");
  if (!block || (locale !== locales.defaultLocale && fields.inEnglish !== true)) return { post: null };
  const content = getBlockContentForLanguage(block.content, locale, locales.defaultLocale, locales.locales);
  return {
    post: parsePost({
      id: page.id,
      updatedAt: page.updatedAt,
      data: {
        ...fields,
        slug,
        title: content.heading,
        excerpt: content.lead,
        body: content.body,
        publishedAt: fields.publishedAt || page.publishedAt || page.updatedAt,
        seoTitle: localize(page.seoTitle as CmssyLocalizedValue, locale),
        seoDescription: localize(page.seoDescription as CmssyLocalizedValue, locale),
      },
    }),
  };
});

async function publishedBlogSlugs(cache?: CmssyDataCacheOptions) {
  const site = await siteConfig(cache);
  const slugs = new Set<string>();
  if (!site) return slugs;
  let offset = 0;
  while (true) {
    const data = await cmssyClient.query(
      BlogPagesDocument,
      { workspaceId: site.workspaceId, offset },
      { public: true, retry: {}, ...(cache && { fetch: cmssyCachedFetch(cache) }) },
    );
    const { items, hasMore } = data.public.page.byType;
    for (const item of items) {
      const match = item.fullSlug.match(/^\/?blog\/([^/]+)$/);
      if (item.publishedAt && match) slugs.add(match[1]);
    }
    if (!hasMore || !items.length) return slugs;
    offset += items.length;
  }
}

export const posts = memo(async function posts(locale: string, cache?: CmssyDataCacheOptions): Promise<Post[]> {
  const slugs = await publishedBlogSlugs(cache);
  const pages = await Promise.all([...slugs].map((slug) => blogPage(slug, locale, cache)));
  return pages.map((page) => page?.post)
    .filter((p): p is Post => !!p)
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
});

export async function post(slug: string, locale: string, cache?: CmssyDataCacheOptions) {
  return (await blogPage(slug, locale, cache))?.post ?? null;
}

/** Every published post with its languages - sitemap, feeds, static params. */
export async function postIndex(
  cache?: CmssyDataCacheOptions,
): Promise<{ slug: string; updatedAt: string; locales: string[] }[]> {
  const locales = await siteLocales();
  const all = await posts(locales.defaultLocale, cache);
  return all.map((p) => ({
    slug: p.slug,
    updatedAt: p.updatedAt,
    locales: locales.locales.filter((code) => code === locales.defaultLocale || p.inEnglish),
  }));
}

/** Only the authenticated model editor reads records. Public posts always come from pages. */
export async function previewRecord(slug: string, locale: string) {
  const [site, locales] = await Promise.all([siteConfig(), siteLocales()]);
  if (!site || !cmssy.draftSecret) return null;
  const data = await cmssyClient.query(
    PublicModelRecordsDocument,
    {
      workspaceId: site.workspaceId,
      modelSlug: MODEL,
      filter: { slug, ...(locale !== locales.defaultLocale && { inEnglish: true }) },
      locale,
      limit: 1,
      previewSecret: cmssy.draftSecret,
    },
    { public: true, retry: {} },
  );
  const [stored] = data.public.model.records.items;
  if (!stored) return null;
  const { record, applied } = await withCmssyRecordDraft(cmssy, stored, { locale });
  const found = parsePost(record);
  return found && { found, applied };
}

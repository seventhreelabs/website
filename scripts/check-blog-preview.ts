// Run against a local production build with an unpublished PL post present in
// both the model and a blog-post page. Never send the workspace secret.
import assert from "node:assert/strict";
import { CMSSY_EDIT_URL_TOKEN_PAGE, mintCmssyEditToken } from "@cmssy/core";

async function check() {
  const [slug, title] = process.argv.slice(2);
  const secret = process.env.CMSSY_DRAFT_SECRET ?? "";
  assert(secret && slug && title, "Provide CMSSY_DRAFT_SECRET, slug and expected title fragment");
  const url = new URL(`http://localhost:${Number(process.env.PORT ?? 3000)}/blog/${encodeURIComponent(slug)}`);
  const token = await mintCmssyEditToken(secret, { page: CMSSY_EDIT_URL_TOKEN_PAGE });

  async function read(query = "", cookie = "") {
    const response = await fetch(url.href + query, {
      headers: { accept: "text/html", cookie },
      redirect: "manual",
    });
    const body = await response.text();
    assert(!body.includes(secret));
    return { response, body };
  }

  async function hidden(query = "") {
    const { response, body } = await read(query);
    assert.equal(response.status, 404);
    assert(!body.includes(title));
  }

  await hidden();
  await hidden("?cmssyPreview=1&recordPreview=1&cmssySecret=invalid");
  const record = await read(`?cmssyPreview=1&cmssySecret=${encodeURIComponent(token)}`);
  assert.equal(record.response.status, 200);
  assert.match(record.response.headers.get("cache-control") ?? "", /no-store/);
  assert(!record.response.headers.has("set-cookie"));
  assert(record.body.includes(title) && record.body.includes("noindex"));

  const draft = new URL("/api/draft", url);
  draft.searchParams.set("secret", token);
  const session = await fetch(draft, { redirect: "manual" });
  const cookie = session.headers.get("set-cookie")?.split(";")[0];
  assert(cookie);
  const page = await read("", cookie);
  assert.equal(page.response.status, 200);
  assert(page.body.includes(title) && page.body.includes("noindex"));
  await hidden();
}

void check();

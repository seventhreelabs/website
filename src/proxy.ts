import { createCmssyProxy } from "@cmssy/next/middleware";
import { cmssy } from "@/cmssy.config";

const handle = createCmssyProxy(cmssy);

export function proxy(request: Parameters<typeof handle>[0]) {
  // The SDK strips cmssyPreview on its internal request. Keep the source
  // selector separate from authorization, which still requires Draft Mode.
  const params = request.nextUrl.searchParams;
  if (params.getAll("cmssyPreview").includes("1")) params.set("recordPreview", "1");
  return handle(request);
}

export const config = {
  matcher: [
    "/((?!_next/|api/|\\.well-known/|.*\\.(?:avif|bmp|css|csv|eot|gif|gz|ico|jpeg|jpg|js|json|map|mjs|mp3|mp4|ogg|otf|pdf|png|svg|ttf|txt|wasm|wav|webm|webmanifest|webp|woff|woff2|xml|zip)$).*)",
  ],
};

import { isAdmin } from "@/server/auth";
import { fetchSsImage } from "@/server/ssactivewear";

/** Shows an S&S product photo through this site, for signed-in staff. */
export async function GET(request: Request): Promise<Response> {
  if (!(await isAdmin())) return new Response(null, { status: 401 });
  const path = new URL(request.url).searchParams.get("p") ?? "";
  const image = await fetchSsImage(path);
  if (image === null) return new Response(null, { status: 404 });
  return new Response(image.bytes, {
    headers: { "Content-Type": image.contentType, "Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff" },
  });
}

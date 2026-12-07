import { blankImageUrl, toGrid } from "@/domain/blanks";
import { isAdmin } from "@/server/auth";
import { SsError, getStyle, isSsConfigured, searchStyles, styleSkus } from "@/server/ssactivewear";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * For the S&S picker on the invoice page, signed-in staff only. ?q= finds styles; ?style= gives one
 * style's colors and sizes with stock, your cost and photos. Read only.
 */
export async function GET(request: Request): Promise<Response> {
  if (!(await isAdmin())) return json({ error: "sign-in" }, 401);
  if (!isSsConfigured()) return json({ error: "off" }, 503);
  const params = new URL(request.url).searchParams;
  try {
    const style = params.get("style") ?? "";
    if (/^\d{1,9}$/.test(style)) {
      const styleID = Number(style);
      const [found, skus] = await Promise.all([getStyle(styleID), styleSkus(styleID)]);
      if (found === null) return json({ error: "not-found" }, 404);
      const grid = toGrid(skus);
      return json({
        style: { ...found, image: blankImageUrl(found.image) },
        sizes: grid.sizes,
        colors: grid.colors.map((color) => ({
          name: color.name,
          image: blankImageUrl(color.frontImage),
          swatch: blankImageUrl(color.swatchImage),
          totalQty: color.totalQty,
          cells: color.cells.map((cell) => (cell === null ? null : { qty: cell.qty, costCents: cell.costCents })),
        })),
      });
    }
    const query = (params.get("q") ?? "").trim();
    if (query.length < 2) return json({ styles: [] });
    const styles = await searchStyles(query);
    return json({ styles: styles.map((found) => ({ ...found, image: blankImageUrl(found.image) })) });
  } catch (error) {
    if (error instanceof SsError) return json({ error: error.reason }, 502);
    throw error;
  }
}

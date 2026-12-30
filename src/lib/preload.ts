/**
 * <head> preload for a page's hero photo, passed as <Base preload={...}>.
 *
 * Responsive photo: give the same `image`, `widths` and `sizes` as the <Image> that shows
 * it, so both resolve to the same files and the preload is reused.
 * Single file (e.g. a video poster): give its final `href`.
 */
import { getImage, imageConfig } from "astro:assets";
import type { ImageMetadata } from "astro";

export type PreloadImage = { media?: string } & (
	{ image: ImageMetadata; widths: number[]; sizes: string } | { href: string }
);

export async function preloadAttrs(preload: PreloadImage) {
	const common = { media: preload.media };
	if ("href" in preload) return { ...common, href: preload.href };
	const { image, widths, sizes } = preload;
	// The defaults <Image> adds before calling getImage(): without them the file names differ
	const layout = imageConfig.layout ?? "none";
	const result = await getImage({
		src: image,
		widths,
		sizes,
		...(layout !== "none" && {
			layout,
			fit: imageConfig.objectFit ?? "cover",
			position: imageConfig.objectPosition ?? "center",
		}),
	});
	// No href: it would make browsers fetch the full-size fallback on top of the srcset
	return { ...common, imagesrcset: result.srcSet.attribute, imagesizes: sizes };
}

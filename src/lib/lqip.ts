/**
 * Tiny blurred placeholder for above-the-fold photos, inlined at build time.
 * Put it behind the photo and let the sharp image fade in over it:
 *
 *   ---
 *   const placeholder = await lqipStyle(photo);
 *   ---
 *   <section class="hero lqip" style={placeholder}>
 *     <Image class="hero__img img-fade" src={photo} ... loading="eager" fetchpriority="high" />
 *
 * `.lqip` and `.img-fade` are global classes (styles/global.css). Also pass the same
 * image, widths and sizes to <Base preload={...}> (see lib/preload.ts).
 */
import type { ImageMetadata } from "astro";
import sharp from "sharp";

const cache = new Map<string, Promise<string>>();

async function render(path: string): Promise<string> {
	const data = await sharp(path)
		.rotate()
		.resize({ width: 24 })
		.blur(1)
		.webp({ quality: 45 })
		.toBuffer();
	return `data:image/webp;base64,${data.toString("base64")}`;
}

/** Data URI of a 24px wide version of a local image. */
export function lqip(image: ImageMetadata): Promise<string> {
	// Astro keeps the source file's path on imported images, but leaves it out of the type
	const path = (image as ImageMetadata & { fsPath?: string }).fsPath;
	if (!path) throw new Error(`No source path for placeholder of ${image.src}`);
	let result = cache.get(path);
	if (!result) {
		result = render(path);
		cache.set(path, result);
	}
	return result;
}

/** The placeholder as a `style` attribute value. */
export async function lqipStyle(image: ImageMetadata): Promise<string> {
	return `background-image:url("${await lqip(image)}")`;
}

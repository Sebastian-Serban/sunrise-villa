/**
 * Shared settings for the above-the-fold photos, so the page's <Base preload> and the
 * component that renders the photo always resolve to the same files.
 */
import { getImage } from "astro:assets";
import type { ImageMetadata } from "astro";
import hero from "../assets/hero.jpg";
import type { PreloadImage } from "./preload";

/** Sizes of the sub-page banner photo (PageBanner.astro). The fixed layer is viewport-high. */
export const BANNER_WIDTHS = [640, 960, 1440, 1920, 2400];
export const BANNER_SIZES = "(orientation: portrait) 150vh, 100vw";

export function bannerPreload(image: ImageMetadata): PreloadImage {
	return { image, widths: BANNER_WIDTHS, sizes: BANNER_SIZES };
}

/** Poster of the homepage video (home/Hero.astro), also shown under reduced motion. */
export const HERO_IMAGE = hero;
export function heroPoster() {
	return getImage({ src: hero, width: 1600, format: "webp" });
}

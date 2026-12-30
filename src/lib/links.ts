/**
 * Links that leave the site open in a new tab, without referrer. In a component:
 *
 *   <a href={url} {...externalAttrs(url)}>
 *     Label <NewTabHint href={url} />
 *   </a>
 *
 * <Button> does both by itself. If the link has an aria-label, append t("link.newTab")
 * to the label instead, because aria-label replaces the link's content.
 */
const OWN_HOSTS = ["sunrisevilla-felix.com", "www.sunrisevilla-felix.com"];

export function isExternal(href: string | undefined): boolean {
	if (!href || !/^https?:\/\//i.test(href)) return false;
	return !OWN_HOSTS.includes(new URL(href).hostname);
}

export function externalAttrs(href: string | undefined) {
	return isExternal(href) ? { target: "_blank", rel: "noopener noreferrer" } : {};
}

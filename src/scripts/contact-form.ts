/**
 * Progressive enhancement for ContactForm.astro. Without this script the form is a plain POST
 * with native validation; with it: date limits and night count, validation messages in the page
 * language, and sending with fetch so nothing typed gets lost.
 */

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
type Messages = Record<string, string>;

/** Where the draft is kept while sending, in case the page gets reloaded before it succeeds. */
const DRAFT_KEY = "contact-draft";
const DRAFT_FIELDS = [
	"name",
	"email",
	"phone_country",
	"phone_country_other",
	"phone",
	"arrival",
	"departure",
	"message",
];
const TIMEOUT_MS = 20000;

/** Local calendar day as YYYY-MM-DD, `offset` days after `from`. */
function isoDay(from: Date, offset = 0): string {
	const d = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset);
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const parseDay = (value: string) => new Date(`${value}T00:00:00`);

function init(root: HTMLElement) {
	const form = root.querySelector<HTMLFormElement>("form");
	const alertBox = root.querySelector<HTMLElement>("[data-alert]");
	const success = root.querySelector<HTMLElement>("[data-success]");
	const submit = form?.querySelector<HTMLButtonElement>("[type=submit]");
	if (!form || !alertBox || !success || !submit) return;

	const messages = JSON.parse(root.dataset.messages ?? "{}") as Messages;
	const lang = document.documentElement.lang || "ro";
	const control = <T extends Control = HTMLInputElement>(name: string) =>
		form.elements.namedItem(name) as T;

	const country = control<HTMLSelectElement>("phone_country");
	const otherCode = control("phone_country_other");
	const phone = control("phone");
	const arrival = control("arrival");
	const departure = control("departure");
	const message = control<HTMLTextAreaElement>("message");
	const nights = form.querySelector<HTMLElement>("[data-nights]");

	const validated = [
		control("name"),
		control("email"),
		otherCode,
		phone,
		arrival,
		departure,
		message,
	].sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));

	// Our messages replace the browser's bubbles (which use the browser's language)
	form.noValidate = true;

	/* ---- Dates ---- */

	function updateDates() {
		const today = new Date();
		arrival.min = isoDay(today);
		departure.min =
			arrival.value && arrival.value >= arrival.min
				? isoDay(parseDay(arrival.value), 1)
				: isoDay(today, 1);
		if (!nights) return;
		const count =
			arrival.value && departure.value > arrival.value
				? Math.round(
						(parseDay(departure.value).getTime() - parseDay(arrival.value).getTime()) / 86400000,
					)
				: 0;
		const form = new Intl.PluralRules(lang).select(count);
		const template = messages[`nights_${form}`] ?? messages.nights_other ?? "";
		const text = count > 0 ? template.replace("{n}", String(count)) : "";
		if (nights.textContent !== text) nights.textContent = text;
	}

	/* ---- Validation ---- */

	function problem(el: Control): string {
		el.setCustomValidity("");
		const value = el.value.trim();
		if (el === otherCode) {
			const needed = country.value === "other" && phone.value.trim() !== "";
			const international = /^(\+|00)/.test(phone.value.trim());
			if (!needed || international) return "";
			return /^\+?[1-9]\d{0,3}$/.test(value.replace(/\s/g, "")) ? "" : messages.code;
		}
		if (el === phone) {
			if (!value) return "";
			const compact = value.replace(/[\s\-()./]/g, "");
			return /^\+?\d{6,15}$/.test(compact) ? "" : messages.phone;
		}
		if (el === arrival || el === departure) {
			const validity = el.validity;
			if (validity.badInput) return messages.date;
			if (el === departure && value && arrival.value && value <= arrival.value) {
				return messages.order;
			}
			return validity.rangeUnderflow ? messages.past : "";
		}
		if (el.required && !value) return messages[`${el.name}_required`];
		// The server also wants a dot in the domain, which type="email" doesn't require
		if (el.type === "email" && (el.validity.typeMismatch || !/@[^@\s]+\.[^@\s]+$/.test(value))) {
			return messages.email_invalid;
		}
		return "";
	}

	function show(el: Control, text: string) {
		const error = document.getElementById(`${el.id}-error`);
		el.setCustomValidity(text);
		if (!error) return;
		error.textContent = text;
		error.hidden = !text;
		if (text) {
			el.setAttribute("aria-invalid", "true");
			el.setAttribute("aria-describedby", error.id);
		} else {
			el.removeAttribute("aria-invalid");
			el.removeAttribute("aria-describedby");
		}
	}

	const check = (el: Control) => {
		const text = problem(el);
		show(el, text);
		return !text;
	};
	const flagged = (el: Control) => el.getAttribute("aria-invalid") === "true";

	const edited = new Set<Control>();
	for (const el of validated) {
		el.addEventListener("input", () => {
			edited.add(el);
			if (flagged(el)) check(el);
		});
		el.addEventListener("blur", (event) => {
			// Tabbing through an untouched field is not a mistake yet; submit checks everything.
			// Nor move the submit button while it is being pressed.
			if ((event as FocusEvent).relatedTarget === submit) return;
			if (edited.has(el) || (el.validity.badInput && !flagged(el))) check(el);
		});
	}
	country.addEventListener("change", () => {
		if (flagged(phone)) check(phone);
		check(otherCode);
		if (country.value === "other" && !otherCode.value) show(otherCode, "");
	});
	phone.addEventListener("input", () => {
		if (flagged(otherCode)) check(otherCode);
	});

	arrival.addEventListener("change", () => {
		// A departure on or before the new arrival no longer makes sense
		if (arrival.value && departure.value && departure.value <= arrival.value) {
			departure.value = "";
			show(departure, "");
		}
		updateDates();
		if (flagged(arrival)) check(arrival);
	});
	departure.addEventListener("change", updateDates);
	arrival.addEventListener("input", updateDates);
	departure.addEventListener("input", updateDates);

	/* ---- Draft ---- */

	function saveDraft() {
		try {
			const draft = Object.fromEntries(DRAFT_FIELDS.map((name) => [name, control(name).value]));
			sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
		} catch {
			// Storage blocked: the values simply stay in the form
		}
	}
	function restoreDraft() {
		try {
			const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}") as Messages;
			for (const name of DRAFT_FIELDS) {
				if (draft[name]) control(name).value = draft[name];
			}
		} catch {
			// Unreadable draft: start empty
		}
	}
	function clearDraft() {
		try {
			sessionStorage.removeItem(DRAFT_KEY);
		} catch {
			// Nothing stored
		}
	}

	/* ---- Result ---- */

	function showError(key: "failed" | "network" | "too_fast" | "invalid") {
		alertBox!.querySelectorAll<HTMLElement>("[data-text]").forEach((el) => {
			el.hidden = el.dataset.text !== key;
		});
		alertBox!.hidden = false;
		alertBox!.focus();
	}

	/** Put the success panel where the form was, without moving the page. */
	function showSuccess() {
		const height = form!.offsetHeight;
		const top = form!.getBoundingClientRect().top;
		clearDraft();
		form!.hidden = true;
		success!.hidden = false;
		const holder = success!.parentElement!;
		holder.style.minHeight = `${height}px`;
		// If the top of the form is scrolled away, move the panel down into view
		const header = parseInt(getComputedStyle(root).getPropertyValue("--header-h"), 10) || 0;
		const offset = Math.min(header + 16 - top, height - success!.offsetHeight);
		success!.style.marginTop = `${Math.max(0, offset)}px`;
		success!.focus({ preventScroll: true });
	}

	function setSending(sending: boolean) {
		submit!.disabled = sending;
		form!.setAttribute("aria-busy", String(sending));
		submit!.querySelector<HTMLElement>("[data-idle]")!.hidden = sending;
		submit!.querySelector<HTMLElement>("[data-sending]")!.hidden = !sending;
	}

	form.addEventListener("submit", async (event) => {
		event.preventDefault();
		if (submit.disabled) return;
		alertBox.hidden = true;
		updateDates();
		const invalid = validated.filter((el) => !check(el));
		if (invalid.length) {
			invalid[0].focus();
			return;
		}

		control("elapsed").value = String(Math.round(performance.now()));
		saveDraft();
		const body = new FormData(form);
		setSending(true);
		let response: Response;
		try {
			response = await fetch(form.getAttribute("action")!, {
				method: "POST",
				headers: { Accept: "application/json" },
				body,
				signal: AbortSignal.timeout?.(TIMEOUT_MS),
			});
		} catch {
			setSending(false);
			showError("network");
			return;
		}

		let result: { ok?: boolean; errors?: Messages } = {};
		try {
			result = await response.json();
		} catch {
			// Not JSON (server error page): treated as a failure below
		}
		setSending(false);

		if (response.ok && result.ok === true) {
			showSuccess();
			return;
		}
		const errors = result.errors ?? {};
		let fieldErrors = 0;
		for (const [name, code] of Object.entries(errors)) {
			const el = control(name === "phone_country" ? "phone_country_other" : name);
			if (!el || !validated.includes(el)) continue;
			const key =
				{ name: "name_required", message: "message_required", phone: "phone" }[name] ??
				(name === "email" ? `email_${code}` : name === "phone_country" ? "code" : "");
			show(el, messages[key || (code === "invalid" ? "date" : code)] ?? "");
			fieldErrors++;
		}
		showError(errors.form === "too_fast" ? "too_fast" : fieldErrors ? "invalid" : "failed");
	});

	/* ---- On load ---- */

	const params = new URLSearchParams(window.location.search);
	const enquiries = JSON.parse(message.dataset.enquiries ?? "{}") as Messages;
	const enquiry = enquiries[params.get("camera") ?? ""];

	restoreDraft();
	// Replace an empty message or another room's standard text, never something the guest wrote
	if (enquiry && (!message.value || Object.values(enquiries).includes(message.value))) {
		message.value = enquiry;
	}
	updateDates();

	// Back from a plain POST (?sent=1 / ?error=1): the script's own messages take over
	root.querySelectorAll("[data-noscript-status]").forEach((el) => el.remove());
	const state = params.has("sent") ? "sent" : params.has("error") ? "error" : null;
	if (state) {
		history.replaceState(null, "", window.location.pathname + "#contact");
		if (state === "sent") {
			form.reset();
			showSuccess();
			success.scrollIntoView({ block: "center" });
		} else {
			showError("failed");
		}
	}
}

const root = document.querySelector<HTMLElement>("[data-contact-form]");
if (root) init(root);

<?php
/**
 * Contact form handler for the static site (runs on ClausWeb's PHP 8.1).
 * Sends the message to the guesthouse inbox with Reply-To set to the guest.
 *
 * Two ways to answer, chosen by the Accept header:
 * - "application/json" (the form's script): {"ok":true} or {"ok":false,"errors":{field: code}}
 *   with status 200, 405, 422 (invalid fields), 429 (sent too fast) or 500 (mail() failed).
 * - anything else (no JavaScript): 303 redirect back to the page with ?sent=1 or ?error=1.
 */

declare(strict_types=1);

const RECIPIENT = 'contact@sunrisevilla-felix.com';
const SENDER = 'contact@sunrisevilla-felix.com';
const LANGS = ['ro' => '/', 'en' => '/en/', 'de' => '/de/'];
/**
 * Pages with the form, relative to the language root (slugs match src/i18n/routes.ts).
 * Whitelisted: never redirect to user input.
 */
const PAGES = [
    'home' => ['ro' => '', 'en' => '', 'de' => ''],
    'contact' => ['ro' => 'contact/', 'en' => 'contact/', 'de' => 'kontakt/'],
];
/** Faster than this after page load is a bot. */
const MIN_FILL_MS = 3000;

mb_internal_encoding('UTF-8');

/** A posted string without control characters. Line breaks and tabs are kept. */
function field(string $name, int $max): string
{
    $value = $_POST[$name] ?? '';
    if (!is_string($value)) {
        return '';
    }
    $value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', '', trim($value)) ?? '';
    return mb_substr($value, 0, $max);
}

/** A single-line value: no CR/LF, which would allow header injection. */
function line(string $name, int $max): string
{
    return trim(str_replace(["\r", "\n", "\t"], ' ', field($name, $max)));
}

function wantsJson(): bool
{
    return str_contains($_SERVER['HTTP_ACCEPT'] ?? '', 'application/json');
}

/** Answer and stop. No errors means success. */
function respond(string $lang, array $errors = [], int $status = 200): never
{
    if (wantsJson()) {
        http_response_code($status);
        header('Content-Type: application/json; charset=UTF-8');
        header('Cache-Control: no-store');
        echo json_encode($errors === [] ? ['ok' => true] : ['ok' => false, 'errors' => $errors]);
        exit;
    }
    $page = $_POST['page'] ?? 'home';
    $page = is_string($page) && array_key_exists($page, PAGES) ? $page : 'home';
    $state = $errors === [] ? 'sent' : 'error';
    // The contact page shows its no-script status message with :target
    $anchor = $page === 'contact' ? 'contact-' . $state : 'contact';
    header('Location: ' . LANGS[$lang] . PAGES[$page][$lang] . '?' . $state . '=1#' . $anchor, true, 303);
    exit;
}

/** A real calendar day written as YYYY-MM-DD, or null. */
function parseDay(string $value, DateTimeZone $zone): ?DateTimeImmutable
{
    $day = DateTimeImmutable::createFromFormat('!Y-m-d', $value, $zone);
    return $day !== false && $day->format('Y-m-d') === $value ? $day : null;
}

/**
 * "+40" and "0712 345 678" become "+40 712 345 678" (the guest's own spacing is kept).
 * A number already written internationally (+.. or 00..) is left as typed.
 */
function fullPhone(string $code, string $number): string
{
    if (str_starts_with($number, '+') || str_starts_with($number, '00')) {
        return $number;
    }
    // Drop the national trunk prefix. Italian numbers keep their leading 0.
    if ($code === '+36') {
        $number = preg_replace('/^06[\s\-\/.]*/', '', $number) ?? $number;
    } elseif ($code !== '+39') {
        $number = preg_replace('/^(\(0\)|0)[\s\-\/.]*/', '', $number) ?? $number;
    }
    return $code . ' ' . $number;
}

$lang = $_POST['lang'] ?? 'ro';
$lang = is_string($lang) && array_key_exists($lang, LANGS) ? $lang : 'ro';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    respond($lang, ['form' => 'method'], 405);
}

// Honeypot: bots fill every field. Pretend success so they don't retry.
if (line('website', 200) !== '') {
    respond($lang);
}

// Milliseconds between page load and submit, filled in by the script. Missing without JavaScript.
$elapsed = line('elapsed', 20);
if ($elapsed !== '' && (int) $elapsed < MIN_FILL_MS) {
    respond($lang, ['form' => 'too_fast'], 429);
}

$name = line('name', 120);
$email = line('email', 200);
$message = field('message', 5000);
$errors = [];

if ($name === '') {
    $errors['name'] = 'required';
}
if ($email === '') {
    $errors['email'] = 'required';
} elseif (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
    $errors['email'] = 'invalid';
}
if ($message === '') {
    $errors['message'] = 'required';
}

// Phone: optional. Pages cached from before the country select send no phone_country.
$phone = line('phone', 60);
$country = line('phone_country', 10);
if ($phone !== '' && $country !== '') {
    if ($country === 'other') {
        $country = str_replace(' ', '', line('phone_country_other', 10));
    }
    $international = str_starts_with($phone, '+') || str_starts_with($phone, '00');
    $digits = strlen(preg_replace('/\D/', '', $phone) ?? '');
    if (!preg_match('/^\+?[0-9 ()\-.\/]+$/', $phone) || $digits < 6 || $digits > 15) {
        $errors['phone'] = 'invalid';
    } elseif (!$international && !preg_match('/^\+?[1-9][0-9]{0,3}$/', $country)) {
        $errors['phone_country'] = 'invalid';
    } else {
        $phone = fullPhone('+' . ltrim($country, '+'), $phone);
    }
}

// Dates: both optional. One day of slack for guests in time zones behind the guesthouse.
$zone = new DateTimeZone('Europe/Bucharest');
$earliest = new DateTimeImmutable('yesterday', $zone);
$days = [];
foreach (['arrival', 'departure'] as $key) {
    $value = line($key, 20);
    if ($value === '') {
        continue;
    }
    $day = parseDay($value, $zone);
    if ($day === null) {
        $errors[$key] = 'invalid';
    } elseif ($day < $earliest) {
        $errors[$key] = 'past';
    } else {
        $days[$key] = $day;
    }
}
$arrival = $days['arrival'] ?? null;
$departure = $days['departure'] ?? null;
if ($arrival && $departure && $departure <= $arrival) {
    $errors['departure'] = 'order';
}

if ($errors !== []) {
    respond($lang, $errors, 422);
}

$from = $arrival?->format('d.m.Y');
$to = $departure?->format('d.m.Y');
$old = line('dates', 120); // the former free-text field

$rows = ['Nume' => $name, 'Email' => $email, 'Telefon' => $phone !== '' ? $phone : '-'];
if ($from !== null) {
    $rows['Sosire'] = $from;
}
if ($to !== null) {
    $rows['Plecare'] = $to;
}
if ($arrival && $departure) {
    $rows['Nopți'] = (string) $arrival->diff($departure)->days;
}
if ($old !== '') {
    $rows['Perioada'] = $old;
}
$rows['Limba'] = $lang;

$body = '';
foreach ($rows as $label => $value) {
    $body .= "{$label}: {$value}\n";
}
$body .= "\nMesaj:\n{$message}\n";

if ($from !== null && $to !== null) {
    $subject = "Cerere de la {$name} ({$from} – {$to})";
} elseif ($from !== null) {
    $subject = "Cerere de la {$name} (sosire {$from})";
} elseif ($to !== null) {
    $subject = "Cerere de la {$name} (plecare {$to})";
} else {
    $subject = "Mesaj nou de pe site: {$name}";
}

$headers = [
    'From' => 'Sunrise Villa <' . SENDER . '>',
    'Reply-To' => $email,
    'MIME-Version' => '1.0',
    'Content-Type' => 'text/plain; charset=UTF-8',
    'Content-Transfer-Encoding' => '8bit',
];

$ok = mail(
    RECIPIENT,
    mb_encode_mimeheader($subject, 'UTF-8', 'B', "\r\n", strlen('Subject: ')),
    $body,
    $headers,
    '-f' . SENDER
);

respond($lang, $ok ? [] : ['form' => 'send_failed'], $ok ? 200 : 500);

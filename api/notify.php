<?php
/* Emails every order and contact message to the shop (assets/js/pay.js and main.js call this file).
   Settings and prices come from data.php, which _build/build.js writes. Do not edit that file by hand.
   A copy of everything is kept in awsaccounts-orders.log, next to the website folder and not visible to visitors. */
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex');

function out(int $code, array $body): never { http_response_code($code); echo json_encode($body); exit; }
if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') out(405, ['ok' => false]);

$shop = require __DIR__ . '/data.php';
// only accept calls that come from the shop's own pages
$origin = parse_url($_SERVER['HTTP_ORIGIN'] ?? '', PHP_URL_HOST);
if ($origin && $origin !== preg_replace('/:\d+$/', '', $_SERVER['HTTP_HOST'] ?? '')) out(403, ['ok' => false]);

$raw = (string) file_get_contents('php://input', false, null, 0, 20001);
$in = strlen($raw) <= 20000 ? json_decode($raw, true) : null;
if (!is_array($in)) out(400, ['ok' => false]);
if (!empty($in['website'])) out(200, ['ok' => true]);          // hidden field that only bots fill in

/* one line of plain text, cut to a safe length */
function line($v, int $max = 200): string {
    $v = is_scalar($v) ? (string) $v : '';
    $v = preg_replace('/[\x00-\x1F\x7F]+/', ' ', mb_scrub($v, 'UTF-8'));
    return trim(mb_substr($v, 0, $max, 'UTF-8'));
}
function h(string $s): string { return htmlspecialchars($s, ENT_QUOTES, 'UTF-8'); }
function usd(float $n): string { return '$' . number_format($n, fmod($n, 1.0) ? 2 : 0); }

$email = line($in['email'] ?? '', 150);
if (!filter_var($email, FILTER_VALIDATE_EMAIL)) out(422, ['ok' => false, 'error' => 'email']);

/* at most 40 messages an hour from one visitor, 300 an hour in total */
$store = dirname(__DIR__, 2);                                  // the folder above public_html
$hits = $store . '/awsaccounts-notify-limit.json';
$ip = substr(hash('sha256', ($_SERVER['REMOTE_ADDR'] ?? '') . $shop['to']), 0, 16);
$fp = @fopen($hits, 'c+');
if ($fp && flock($fp, LOCK_EX)) {
    $seen = json_decode((string) stream_get_contents($fp), true) ?: [];
    $seen = array_values(array_filter($seen, fn($x) => is_array($x) && $x[0] > time() - 3600));
    $mine = count(array_filter($seen, fn($x) => $x[1] === $ip));
    $full = $mine >= 40 || count($seen) >= 300;
    if (!$full) $seen[] = [time(), $ip];
    ftruncate($fp, 0); rewind($fp); fwrite($fp, (string) json_encode($seen)); fflush($fp); flock($fp, LOCK_UN); fclose($fp);
    if ($full) out(429, ['ok' => false]);
}

$rows = []; $warn = []; $intro = ''; $link = null; $list = '';
$event = line($in['event'] ?? '', 30);

if ($event === 'contact') {
    $name = line($in['name'] ?? '', 100);
    $msg = trim(mb_substr(mb_scrub(is_string($in['message'] ?? null) ? $in['message'] : '', 'UTF-8'), 0, 5000, 'UTF-8'));
    if ($name === '' || $msg === '') out(422, ['ok' => false]);
    $title = 'Contact message from ' . $name;
    $subject = $title . ': ' . line($in['subject'] ?? '', 60);
    $rows = ['Name' => $name, 'Email' => $email, 'About' => line($in['subject'] ?? '', 60)];
    $list = '<p style="margin:18px 0 0;white-space:pre-wrap">' . h($msg) . '</p>';
    $plain = $msg;
} else {
    $id = line($in['order'] ?? '', 30);
    if (!preg_match('/^AWS-[A-Z0-9]{6,20}$/', $id)) out(422, ['ok' => false]);
    $coin = $shop['coins'][line($in['coin'] ?? '', 20)] ?? null;
    $items = is_array($in['items'] ?? null) ? array_slice($in['items'], 0, 40) : [];
    if (!$coin || !$items) out(422, ['ok' => false]);
    $total = (float) ($in['total_usd'] ?? 0);
    $real = 0.0; $plain = '';
    foreach ($items as $i) {
        if (!is_array($i)) continue;
        $n = line($i['name'] ?? '', 100); $v = line($i['variant'] ?? '', 100);
        $qty = max(1, min(999, (int) ($i['qty'] ?? 1))); $price = (float) ($i['price'] ?? 0);
        $should = $shop['prices'][$n . '|' . $v] ?? null;
        if ($should === null) $warn[] = "\"$n\" is not a product in the shop.";
        elseif (abs($should - $price) > 0.001) $warn[] = "$n: the buyer's page says " . usd($price) . ', the real price is ' . usd((float) $should) . '.';
        $real += ($should ?? $price) * $qty;
        $label = $qty . ' × ' . $n . ($v !== '' ? ' (' . $v . ')' : '');
        $plain .= $label . '  ' . usd($price * $qty) . "\n";
        $list .= '<tr><td style="padding:8px 0;border-top:1px solid #e6e1da">' . h($label) . '</td><td align="right" style="padding:8px 0;border-top:1px solid #e6e1da">' . usd($price * $qty) . '</td></tr>';
    }
    if ($total < $real - 0.01) $warn[] = 'The order total is ' . usd($total) . ' but these products cost ' . usd($real) . '. Do not deliver before you check.';
    $list = '<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:18px">' . $list . '</table>';

    $tx = line($in['tx'] ?? '', 100);
    if (!preg_match('/^(0x)?[A-Za-z0-9]{60,90}$/', $tx)) $tx = '';
    $kinds = [
        'order_created' => ['New order', 'The buyer has opened the payment page. No payment has been seen yet.'],
        'new_amount' => ['New order', 'The buyer switched coin or asked for a new amount. The amount below is the latest one.'],
        'payment_detected' => ['Payment sent', "The buyer's page has seen a payment. It is waiting for confirmation."],
        'payment_confirmed' => ['Payment confirmed', "The buyer's page reports the payment as confirmed."],
    ];
    if (!isset($kinds[$event])) out(422, ['ok' => false]);
    [$title, $intro] = $kinds[$event];
    if (str_starts_with($event, 'payment_')) {
        $warn[] = 'Check your own ' . $coin['label'] . ' wallet for this amount before you deliver. This message comes from the buyer\'s browser and can be faked.';
        if ($tx) $link = [$coin['explorer'] . $tx, 'See the transaction'];
    }
    $subject = $title . ': ' . $id . ' (' . usd($total) . ')';
    $rows = ['Order' => $id, 'Total' => usd($total), 'Amount' => line($in['amount'] ?? '', 40) . ' ' . $coin['label'], 'To wallet' => $coin['addr'], 'Deliver to' => $email, 'Contact' => line($in['contact'] ?? '', 100) ?: 'not given'] + ($tx ? ['Transaction' => $tx] : []);
}

/* keep a copy first, so nothing is lost if the email fails */
@file_put_contents($store . '/awsaccounts-orders.log', gmdate('Y-m-d H:i:s') . ' UTC  ' . $subject . '  ' . json_encode(['event' => $event] + $rows + ['items' => $plain, 'check' => $warn], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n", FILE_APPEND | LOCK_EX);

$text = $title . "\n" . $intro . "\n\n"; $html = '';
foreach ($warn as $w) { $text .= "CHECK: $w\n"; $html .= '<p style="margin:14px 0 0;padding:12px 14px;background:#fff4d6;color:#5c4300">' . h($w) . '</p>'; }
$cells = '';
foreach ($rows as $k => $v) { $text .= "$k: $v\n"; $cells .= '<tr><td valign="top" style="padding:5px 16px 5px 0;color:#6f6862;white-space:nowrap">' . h($k) . '</td><td style="padding:5px 0;word-break:break-all"><b>' . h($v) . '</b></td></tr>'; }
$text .= "\n" . $plain . ($link ? "\n" . $link[0] . "\n" : '');
$html = '<div style="background:#f3f0ea;padding:24px 12px;font:15px/1.5 Arial,sans-serif;color:#1a1714"><div style="max-width:560px;margin:auto;background:#fff;padding:28px"><h1 style="margin:0;font-size:24px">' . h($title) . '</h1><p style="margin:6px 0 0">' . h($intro) . '</p>' . $html . '<table cellpadding="0" cellspacing="0" style="margin-top:18px">' . $cells . '</table>' . $list . ($link ? '<p style="margin:24px 0 0"><a href="' . h($link[0]) . '" style="background:#6529b2;color:#fff;padding:12px 18px;text-decoration:none;display:inline-block">' . $link[1] . '</a></p>' : '') . '<p style="margin:24px 0 0;color:#6f6862;font-size:13px">Reply to this email to write to the buyer.</p></div></div>';

$b = bin2hex(random_bytes(12));
$headers = ['From' => $shop['brand'] . ' <' . $shop['from'] . '>', 'Reply-To' => $email, 'MIME-Version' => '1.0', 'Content-Type' => "multipart/alternative; boundary=\"$b\""];
$part = fn(string $type, string $body) => "--$b\r\nContent-Type: text/$type; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n" . chunk_split(base64_encode($body));
$sent = @mail($shop['to'], '=?UTF-8?B?' . base64_encode(mb_substr($subject, 0, 120, 'UTF-8')) . '?=', $part('plain', $text) . $part('html', $html) . "--$b--\r\n", $headers, '-f' . $shop['from']);
out($sent ? 200 : 500, ['ok' => $sent]);

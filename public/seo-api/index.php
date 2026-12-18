<?php
/**
 * SEO settings API for the admin portal (/admin). PHP version for the live (static) hosting;
 * twin of server/seoApi.js. Keep the two in step.
 *
 *   GET  /seo-api/data     → the saved SEO settings (public: the website reads them)
 *   POST /seo-api/login    { password } → { token }
 *   GET  /seo-api/check    (token) → { ok, storage }
 *   POST /seo-api/save     (token) settings → { ok, updatedAt }
 *   GET  /sitemap.xml      → sitemap (pages plus every menu category)
 *
 * The admin password (SEO_ADMIN_PASSWORD) is stored only as a salted hash in ../pay-api/config.php,
 * written at build time. Settings are saved outside the website folder where possible, so a
 * redeploy does not wipe them.
 */

header('X-Content-Type-Options: nosniff');

$configFile = __DIR__ . '/../pay-api/config.php';
$config = is_file($configFile) ? require $configFile : array();
if (!is_array($config)) $config = array();
const SITE = 'https://paradisegap.co.uk';
const SITEMAP_PAGES = array('/', '/menu', '/offers', '/gallery', '/about', '/contact', '/privacy', '/terms', '/return', '/refund');

function send($status, $body, $type = 'application/json; charset=utf-8', $cache = 'no-store')
{
    http_response_code($status);
    header('Content-Type: ' . $type);
    header('Cache-Control: ' . $cache);
    echo is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

/** Where settings live: outside the website folder if possible (survives redeploys). */
function storage()
{
    $candidates = array();
    $home = getenv('HOME');
    if ($home) $candidates[] = rtrim($home, '/') . '/paradise-seo';
    if (!empty($_SERVER['DOCUMENT_ROOT'])) $candidates[] = dirname(rtrim($_SERVER['DOCUMENT_ROOT'], '/')) . '/paradise-seo';
    foreach ($candidates as $dir) {
        if ((is_dir($dir) || @mkdir($dir, 0700, true)) && is_writable($dir)) return array($dir, true);
    }
    $dir = __DIR__ . '/data';
    if (!is_dir($dir)) @mkdir($dir, 0700, true);
    return array($dir, false);
}

function empty_seo()
{
    return array('version' => 1, 'site' => new stdClass(), 'pages' => new stdClass(), 'categories' => new stdClass(), 'products' => new stdClass());
}

function read_seo()
{
    list($dir) = storage();
    $file = $dir . '/seo.json';
    if (!is_file($file)) return empty_seo();
    $d = json_decode((string) file_get_contents($file), true);
    return is_array($d) ? $d : empty_seo();
}

function clean($v, $max)
{
    if (!is_string($v)) return '';
    $v = trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $v));
    return function_exists('mb_substr') ? mb_substr($v, 0, $max) : substr($v, 0, $max);
}

/** Keeps only known fields, within length limits. Same rules as the Node version. */
function sanitise($d)
{
    $d = is_array($d) ? $d : array();
    $s = is_array($d['site'] ?? null) ? $d['site'] : array();
    $site = array();
    $ts = clean($s['titleSuffix'] ?? '', 60);
    $dd = clean($s['defaultDescription'] ?? '', 300);
    $og = clean($s['ogImage'] ?? '', 300);
    if ($ts !== '') $site['titleSuffix'] = $ts;
    if ($dd !== '') $site['defaultDescription'] = $dd;
    if ($og !== '' && preg_match('#^(/|https://)#', $og)) $site['ogImage'] = $og;

    $entry = function ($v) {
        $e = array();
        $t = clean($v['title'] ?? '', 120);
        $de = clean($v['description'] ?? '', 320);
        if ($t !== '') $e['title'] = $t;
        if ($de !== '') $e['description'] = $de;
        if (isset($v['noindex']) && is_bool($v['noindex'])) $e['noindex'] = $v['noindex'];
        return $e;
    };
    $product = function ($v) {
        $e = array();
        $de = clean($v['description'] ?? '', 500);
        $alt = clean($v['imageAlt'] ?? '', 200);
        if ($de !== '') $e['description'] = $de;
        if ($alt !== '') $e['imageAlt'] = $alt;
        return $e;
    };
    $map = function ($obj, $re, $max, $pick) {
        $out = array();
        if (!is_array($obj)) return new stdClass();
        foreach (array_slice($obj, 0, $max, true) as $k => $v) {
            if (!is_string($k) || !preg_match($re, $k) || !is_array($v)) continue;
            $e = $pick($v);
            if ($e) $out[$k] = $e;
        }
        return $out ? $out : new stdClass();
    };
    return array(
        'version' => 1,
        'site' => $site ? $site : new stdClass(),
        'pages' => $map($d['pages'] ?? null, '#^/[a-z0-9/-]{0,60}$#', 100, $entry),
        'categories' => $map($d['categories'] ?? null, '#^[a-z0-9-]{1,80}$#', 300, $entry),
        'products' => $map($d['products'] ?? null, '#^pos-[A-Za-z0-9_-]{1,60}$#', 3000, $product),
    );
}

function b64url($bin)
{
    return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
}

function sign_token($exp)
{
    global $config;
    return b64url(hash_hmac('sha256', (string) $exp, (string) ($config['seo_secret'] ?? ''), true));
}

function valid_token()
{
    global $config;
    if (empty($config['seo_secret'])) return false;
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? ($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
    if (!$h && function_exists('getallheaders')) {
        foreach (getallheaders() as $k => $v) {
            if (strtolower($k) === 'authorization') $h = $v;
        }
    }
    if (!preg_match('/^Bearer (\d+)\.([A-Za-z0-9_-]+)$/', (string) $h, $m)) return false;
    if ((int) $m[1] < time() * 1000) return false;
    return hash_equals(sign_token($m[1]), $m[2]);
}

function slug($s)
{
    $s = strtolower($s);
    $s = str_replace('&', ' and ', $s);
    $s = preg_replace('/[^a-z0-9]+/', '-', $s);
    return trim($s, '-');
}

function sitemap()
{
    global $config;
    $cacheFile = sys_get_temp_dir() . '/paradise-sitemap.xml';
    if (is_file($cacheFile) && time() - (int) filemtime($cacheFile) < 3600) return (string) file_get_contents($cacheFile);
    // As plain arrays: empty settings are objects (so they encode as {}), which can't be read with [].
    $seo = json_decode(json_encode(read_seo()), true);
    $cats = array();
    $base = rtrim(trim((string) ($config['pos_base'] ?? 'https://pos.paradisegap.co.uk/api')), '/');
    if ($base === '') $base = 'https://pos.paradisegap.co.uk/api';
    for ($page = 1, $last = 1; $page <= $last && $page <= 20; $page++) {
        $ch = curl_init($base . '/products?per_page=100&page=' . $page);
        curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_HTTPHEADER => array('Accept: application/json')));
        $raw = curl_exec($ch);
        $status = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($raw === false || $status !== 200) break;
        $body = json_decode((string) $raw, true);
        $list = $body['products']['data'] ?? ($body['data'] ?? array());
        $last = (int) ($body['products']['last_page'] ?? ($body['last_page'] ?? 1));
        foreach (is_array($list) ? $list : array() as $p) {
            if (($p['is_active'] ?? true) === false || ($p['is_available'] ?? true) === false) continue;
            $name = is_array($p['category'] ?? null) ? ($p['category']['name'] ?? '') : ($p['category_name'] ?? ($p['category'] ?? ''));
            if (is_string($name) && slug($name) !== '') $cats[slug($name)] = true;
        }
    }
    $urls = array();
    foreach (SITEMAP_PAGES as $p) {
        if (empty($seo['pages'][$p]['noindex'])) $urls[] = $p;
    }
    foreach (array_keys($cats) as $c) {
        if (empty($seo['categories'][$c]['noindex'])) $urls[] = '/menu/' . $c;
    }
    $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
    foreach ($urls as $u) $xml .= '  <url><loc>' . htmlspecialchars(SITE . $u, ENT_XML1) . "</loc></url>\n";
    $xml .= "</urlset>\n";
    if ($cats) @file_put_contents($cacheFile, $xml);
    return $xml;
}

// ---------- Routing ----------

$path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$route = $path === '/sitemap.xml' ? 'sitemap' : (preg_match('#/seo-api/(data|login|check|save|sitemap)/?$#', $path, $mm) ? $mm[1] : '');
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($route === 'data' && $method === 'GET') send(200, read_seo(), 'application/json; charset=utf-8', 'no-cache');
if ($route === 'sitemap' && $method === 'GET') send(200, sitemap(), 'application/xml; charset=utf-8', 'public, max-age=3600');

if ($route === 'login' && $method === 'POST') {
    if (empty($config['seo_hash']) || empty($config['seo_salt']) || empty($config['seo_secret'])) {
        send(503, array('message' => "The admin password isn't set up yet. Add SEO_ADMIN_PASSWORD in Hostinger and redeploy."));
    }
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $tf = sys_get_temp_dir() . '/paradise-seo-login-' . md5($ip) . '.json';
    $tries = is_file($tf) ? json_decode((string) file_get_contents($tf), true) : array();
    $tries = array_values(array_filter(is_array($tries) ? $tries : array(), function ($t) { return $t > time() - 900; }));
    if (count($tries) >= 10) send(429, array('message' => 'Too many attempts. Please wait 15 minutes.'));
    $body = json_decode((string) file_get_contents('php://input'), true);
    $given = hash('sha256', $config['seo_salt'] . (string) ($body['password'] ?? ''));
    if (!hash_equals((string) $config['seo_hash'], $given)) {
        $tries[] = time();
        @file_put_contents($tf, json_encode($tries));
        send(401, array('message' => 'Wrong password.'));
    }
    @unlink($tf);
    $exp = (string) ((time() + 12 * 3600) * 1000);
    send(200, array('token' => $exp . '.' . sign_token($exp)));
}

if (!valid_token()) send(401, array('message' => 'Please log in again.'));

if ($route === 'check' && $method === 'GET') {
    list($dir, $persistent) = storage();
    send(200, array('ok' => true, 'storage' => array('persistent' => $persistent, 'where' => $persistent ? 'outside the website folder' : 'inside the website folder (a redeploy can wipe it: export a backup)')));
}

if ($route === 'save' && $method === 'POST') {
    $raw = (string) file_get_contents('php://input');
    if (strlen($raw) > 400000) send(413, array('message' => 'Too much data.'));
    $in = json_decode($raw, true);
    if (!is_array($in)) send(400, array('message' => 'Could not read the data.'));
    $data = sanitise($in);
    $data['updatedAt'] = gmdate('c');
    list($dir) = storage();
    $file = $dir . '/seo.json';
    if (is_file($file)) @copy($file, $dir . '/seo.previous.json');
    $ok = @file_put_contents($file . '.tmp', json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) !== false && @rename($file . '.tmp', $file);
    if (!$ok) send(500, array('message' => 'The server could not save the settings.'));
    @unlink(sys_get_temp_dir() . '/paradise-sitemap.xml');
    send(200, array('ok' => true, 'updatedAt' => $data['updatedAt'], 'data' => $data));
}

send(404, array('message' => 'Not found'));

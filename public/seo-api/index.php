<?php
/**
 * SEO settings API for the admin portal (/admin). PHP version for the live (static) hosting;
 * twin of server/seoApi.js. Keep the two in step.
 *
 *   GET    /seo-api/data       → the saved SEO settings (public: the website reads them; scripts are left out)
 *   POST   /seo-api/notfound   { path, referrer } ← the website reports a 404 (public, rate-limited)
 *   POST   /seo-api/login      { password } → { token }
 *   GET    /seo-api/check      (token) → { ok, storage }
 *   POST   /seo-api/save       (token) settings → { ok, updatedAt, data }
 *   GET    /seo-api/notfound   (token) → list of 404s
 *   DELETE /seo-api/notfound   (token) → clears the list
 *   GET    /seo-api/sitemap    → sitemap preview (also served at /sitemap.xml by router.php)
 *   GET    /seo-api/robots     → robots.txt preview
 *
 * The admin password (SEO_ADMIN_PASSWORD) is stored only as a salted hash in ../pay-api/config.php.
 */
define('SEO_API', true);
require __DIR__ . '/lib.php';
header('X-Content-Type-Options: nosniff');

$configFile = __DIR__ . '/../pay-api/config.php';
$config = is_file($configFile) ? require $configFile : array();
if (!is_array($config)) $config = array();
$defaults = seo_json_file('defaults.json');
$spec = seo_json_file('spec.json');

function send($status, $body, $type = 'application/json; charset=utf-8', $cache = 'no-store')
{
    http_response_code($status);
    header('Content-Type: ' . $type);
    header('Cache-Control: ' . $cache);
    echo is_string($body) ? $body : json_encode($body, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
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

/** JSON body of the request, or null. */
function body_json($max)
{
    $raw = (string) file_get_contents('php://input');
    if (strlen($raw) > $max) send(413, array('message' => 'Too much data.'));
    $d = json_decode($raw, true);
    return is_array($d) ? $d : null;
}

$path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$route = preg_match('#/seo-api/(data|login|check|save|sitemap|robots|notfound)/?$#', $path, $mm) ? $mm[1] : '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
list($dir, $persistent) = seo_storage();
$authed = valid_token();

if ($route === 'data' && $method === 'GET') {
    $d = seo_read();
    if (!$authed) {
        // Custom scripts are written into the pages by router.php; the public copy leaves them out.
        unset($d['site']['headScripts'], $d['site']['footerScripts']);
        foreach (array('pages', 'categories') as $g) {
            foreach ($d[$g] as $k => $v) unset($d[$g][$k]['headScripts']);
        }
    }
    send(200, json_decode(json_encode($d)), 'application/json; charset=utf-8', $authed ? 'no-store' : 'no-cache');
}
if ($route === 'sitemap' && $method === 'GET') send(200, seo_sitemap(seo_read(), $defaults), 'application/xml; charset=utf-8', 'no-store');
if ($route === 'robots' && $method === 'GET') send(200, seo_robots_txt(seo_read(), $defaults), 'text/plain; charset=utf-8', 'no-store');

// The website reports pages that showed "not found", so the admin can redirect them.
if ($route === 'notfound' && $method === 'POST') {
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $rl = sys_get_temp_dir() . '/paradise-404-' . md5($ip);
    if (is_file($rl) && time() - (int) filemtime($rl) < 5) send(204, '');
    @touch($rl);
    $in = body_json(4000);
    $p = seo_clean(array('path', 300), $in['path'] ?? null);
    if ($p === null) send(400, array('message' => 'Bad path.'));
    $ref = seo_clean(array('str', 300), $in['referrer'] ?? null);
    $fh = @fopen($dir . '/notfound.json', 'c+');
    if ($fh && flock($fh, LOCK_EX)) {
        $list = json_decode((string) stream_get_contents($fh), true);
        $list = is_array($list) ? $list : array();
        $key = strtolower($p);
        $e = $list[$key] ?? array('path' => $p, 'count' => 0, 'first' => gmdate('c'));
        $e['count']++;
        $e['last'] = gmdate('c');
        if ($ref) $e['referrer'] = $ref;
        $list[$key] = $e;
        if (count($list) > 500) {
            uasort($list, function ($a, $b) { return strcmp($b['last'], $a['last']); });
            $list = array_slice($list, 0, 500, true);
        }
        ftruncate($fh, 0);
        rewind($fh);
        fwrite($fh, json_encode($list, JSON_UNESCAPED_SLASHES));
        flock($fh, LOCK_UN);
    }
    if ($fh) fclose($fh);
    send(204, '');
}

if ($route === 'login' && $method === 'POST') {
    if (empty($config['seo_hash']) || empty($config['seo_salt']) || empty($config['seo_secret'])) {
        send(503, array('message' => "The admin password isn't set up yet. Add SEO_ADMIN_PASSWORD in Hostinger and redeploy."));
    }
    $ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
    $tf = sys_get_temp_dir() . '/paradise-seo-login-' . md5($ip) . '.json';
    $tries = is_file($tf) ? json_decode((string) file_get_contents($tf), true) : array();
    $tries = array_values(array_filter(is_array($tries) ? $tries : array(), function ($t) { return $t > time() - 900; }));
    if (count($tries) >= 10) send(429, array('message' => 'Too many attempts. Please wait 15 minutes.'));
    $in = body_json(2000);
    $given = hash('sha256', $config['seo_salt'] . (string) ($in['password'] ?? ''));
    if (!hash_equals((string) $config['seo_hash'], $given)) {
        $tries[] = time();
        @file_put_contents($tf, json_encode($tries));
        send(401, array('message' => 'Wrong password.'));
    }
    @unlink($tf);
    $exp = (string) ((time() + 12 * 3600) * 1000);
    send(200, array('token' => $exp . '.' . sign_token($exp)));
}

if (!$authed) send(401, array('message' => 'Please log in again.'));

if ($route === 'check' && $method === 'GET') {
    send(200, array('ok' => true, 'storage' => array('persistent' => $persistent, 'where' => $persistent ? 'outside the website folder' : 'inside the website folder (a redeploy can wipe it: download a backup)')));
}
if ($route === 'notfound' && $method === 'GET') {
    $list = json_decode((string) @file_get_contents($dir . '/notfound.json'), true);
    $list = array_values(is_array($list) ? $list : array());
    usort($list, function ($a, $b) { return $b['count'] - $a['count']; });
    send(200, array('items' => $list));
}
if ($route === 'notfound' && $method === 'DELETE') {
    @unlink($dir . '/notfound.json');
    send(200, array('ok' => true));
}
if ($route === 'save' && $method === 'POST') {
    $in = body_json(600000);
    if ($in === null) send(400, array('message' => 'Could not read the data.'));
    $data = seo_clean_settings($spec, $in);
    $data['updatedAt'] = gmdate('c');
    $file = $dir . '/seo.json';
    if (is_file($file)) @copy($file, $dir . '/seo.previous.json');
    $ok = @file_put_contents($file . '.tmp', json_encode($data, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) !== false && @rename($file . '.tmp', $file);
    if (!$ok) send(500, array('message' => 'The server could not save the settings.'));
    send(200, array('ok' => true, 'updatedAt' => $data['updatedAt'], 'data' => $data));
}

send(404, array('message' => 'Not found'));

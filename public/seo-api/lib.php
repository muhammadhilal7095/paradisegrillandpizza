<?php
/**
 * Shared helpers for the SEO API and router. seo_clean() follows seo-spec.json exactly like
 * server/seoSpec.js does in Node, so the rules can't drift between the two.
 */
if (!defined('SEO_API')) {
    http_response_code(404);
    exit;
}

function seo_cut($s, $n)
{
    return function_exists('mb_substr') ? mb_substr($s, 0, $n) : substr($s, 0, $n);
}

/** @return mixed|null null when empty or invalid */
function seo_clean($rule, $v)
{
    $type = $rule[0];
    $a = $rule[1] ?? null;
    $b = $rule[2] ?? null;
    $c = $rule[3] ?? null;
    switch ($type) {
        case 'str':
            if (!is_string($v)) return null;
            $s = seo_cut(trim(preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $v)), $a);
            return $s === '' ? null : $s;
        case 'text':
            if (!is_string($v)) return null;
            $s = str_replace(array("\r\n", "\r"), "\n", $v);
            $s = seo_cut(trim(preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]+/u', '', $s)), $a);
            return $s === '' ? null : $s;
        case 'raw':
            if (!is_string($v)) return null;
            $s = seo_cut(trim(str_replace("\0", '', $v)), $a);
            return $s === '' ? null : $s;
        case 'url':
            $s = seo_clean(array('str', $a), $v);
            return ($s !== null && preg_match('#^(/(?!/)|https://)\S*$#', $s)) ? $s : null;
        case 'path':
            $s = seo_clean(array('str', $a), $v);
            return ($s !== null && preg_match('#^/(?!/)\S*$#', $s)) ? $s : null;
        case 'bool':
            return is_bool($v) ? $v : null;
        case 'num':
            if (!is_numeric($v)) return null;
            $n = (float) $v;
            return ($n >= 0 && $n <= 1) ? round($n, 1) : null;
        case 'enum':
            foreach ($a as $x) {
                if ($x === $v || (is_int($x) && (string) $x === (string) $v)) return $x;
            }
            return null;
        case 'pairs':
            if (!is_array($v)) return null;
            $out = array();
            foreach (array_slice($v, 0, $a) as $p) {
                if (!is_array($p)) continue;
                $q = seo_clean(array('str', $b), $p[0] ?? null);
                $ans = seo_clean(array('text', $c), $p[1] ?? null);
                if ($q !== null && $ans !== null) $out[] = array($q, $ans);
            }
            return $out ? $out : null;
        case 'obj':
            if (!is_array($v) || array_values($v) === $v && $v) return null;
            $out = array();
            foreach ($a as $k => $r) {
                $x = seo_clean($r, $v[$k] ?? null);
                if ($x !== null) $out[$k] = $x;
            }
            return $out ? $out : null;
        case 'map':
            if (!is_array($v)) return null;
            $out = array();
            foreach (array_slice($v, 0, $b, true) as $k => $x) {
                if (!is_string($k) || !preg_match('#' . str_replace('#', '\#', $a) . '#', $k)) continue;
                $y = seo_clean($c, $x);
                if ($y !== null) $out[$k] = $y;
            }
            return $out ? $out : null;
        case 'list':
            if (!is_array($v)) return null;
            $out = array();
            foreach (array_slice(array_values($v), 0, $a) as $x) {
                $y = seo_clean($b, $x);
                if ($y !== null) $out[] = $y;
            }
            return $out ? $out : null;
    }
    return null;
}

function seo_clean_settings($spec, $input)
{
    $d = is_array($input) ? $input : array();
    $out = array('version' => 2);
    foreach ($spec as $k => $r) {
        $x = seo_clean($r, $d[$k] ?? null);
        $out[$k] = $x !== null ? $x : ($r[0] === 'list' ? array() : new stdClass());
    }
    return $out;
}

function seo_json_file($name)
{
    $d = json_decode((string) @file_get_contents(__DIR__ . '/' . $name), true);
    return is_array($d) ? $d : array();
}

/** Where settings live: outside the website folder if possible (survives redeploys). */
function seo_storage()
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

/** Saved settings as plain arrays (empty settings → empty arrays). */
function seo_read()
{
    list($dir) = seo_storage();
    $d = json_decode((string) @file_get_contents($dir . '/seo.json'), true);
    $d = is_array($d) ? $d : array();
    foreach (array('site', 'pages', 'categories', 'products', 'redirects') as $k) {
        if (!isset($d[$k]) || !is_array($d[$k])) $d[$k] = array();
    }
    return $d;
}

function seo_slug($s)
{
    $s = strtolower($s);
    $s = str_replace('&', ' and ', $s);
    $s = preg_replace('/[^a-z0-9]+/', '-', $s);
    return trim($s, '-');
}

/** Menu categories from the POS (slug => name), cached for an hour. */
function seo_categories()
{
    global $config;
    $cacheFile = sys_get_temp_dir() . '/paradise-categories.json';
    if (is_file($cacheFile) && time() - (int) filemtime($cacheFile) < 3600) {
        $c = json_decode((string) file_get_contents($cacheFile), true);
        if (is_array($c)) return $c;
    }
    $base = rtrim(trim((string) ($config['pos_base'] ?? '')), '/');
    if ($base === '') $base = 'https://pos.paradisegap.co.uk/api';
    $cats = array();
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
            if (is_string($name) && seo_slug($name) !== '') $cats[seo_slug($name)] = trim($name);
        }
    }
    if ($cats) @file_put_contents($cacheFile, json_encode($cats));
    return $cats;
}

/** A redirect for this path, if one is set: array(target, code). */
function seo_redirect_for($path, $seo)
{
    $norm = rtrim(strtolower($path), '/');
    if ($norm === '') $norm = '/';
    foreach ($seo['redirects'] as $r) {
        $from = rtrim(strtolower((string) ($r['from'] ?? '')), '/');
        if ($from === '') $from = '/';
        if ($from === $norm && !empty($r['to']) && $r['to'] !== $path) return array($r['to'], (int) ($r['code'] ?? 301));
    }
    return null;
}

function seo_robots_txt($seo, $defaults)
{
    $t = trim((string) ($seo['site']['robotsTxt'] ?? ''));
    return ($t !== '' ? $t : rtrim($defaults['robotsTxt'] ?? "User-agent: *\nAllow: /")) . "\n";
}

function seo_sitemap($seo, $defaults)
{
    $site = $defaults['siteUrl'] ?? 'https://paradisegap.co.uk';
    $lastmod = !empty($seo['updatedAt']) ? substr($seo['updatedAt'], 0, 10) : gmdate('Y-m-d');
    $xml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
    $add = function ($loc, $prio, $freq) use (&$xml, $lastmod) {
        $xml .= '  <url><loc>' . htmlspecialchars($loc, ENT_XML1) . '</loc><lastmod>' . $lastmod . '</lastmod><changefreq>' . $freq . '</changefreq><priority>' . number_format((float) $prio, 1) . "</priority></url>\n";
    };
    foreach ($defaults['pages'] ?? array() as $p) {
        $o = $seo['pages'][$p['path']] ?? array();
        $noindex = array_key_exists('noindex', $o) ? $o['noindex'] : !empty($p['noindex']);
        if ($noindex) continue;
        $add($site . ($p['path'] === '/' ? '/' : $p['path']), $o['priority'] ?? ($p['priority'] ?? 0.5), $o['changefreq'] ?? ($p['changefreq'] ?? 'monthly'));
    }
    $sm = $seo['site']['sitemap'] ?? array();
    foreach (array_keys(seo_categories()) as $c) {
        $o = $seo['categories'][$c] ?? array();
        if (!empty($o['noindex'])) continue;
        $add($site . '/menu/' . $c, $o['priority'] ?? ($sm['categoryPriority'] ?? ($defaults['sitemap']['categoryPriority'] ?? 0.7)), $o['changefreq'] ?? ($sm['categoryChangefreq'] ?? ($defaults['sitemap']['categoryChangefreq'] ?? 'weekly')));
    }
    return $xml . "</urlset>\n";
}

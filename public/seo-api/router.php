<?php
/**
 * Front door for every page on the live (static) site. The root .htaccess sends page requests here.
 *
 *  - 301/302 redirects from the admin's Redirect Manager
 *  - /robots.txt and /sitemap.xml from the admin's settings
 *  - every other page: index.html with that page's SEO tags (title, description, robots, canonical,
 *    Open Graph, verification codes, hreflang, structured data and custom scripts) written into the
 *    HTML, so search engines and social networks see them without running JavaScript.
 *
 * If anything goes wrong, the plain index.html is served, so the website never goes down because of SEO.
 */
define('SEO_API', true);

$INDEX = __DIR__ . '/../index.html';

function serve_plain($index, $status = 200)
{
    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-cache');
    readfile($index);
    exit;
}

try {
    require __DIR__ . '/lib.php';
    $configFile = __DIR__ . '/../pay-api/config.php';
    $config = is_file($configFile) ? require $configFile : array();
    if (!is_array($config)) $config = array();
    $defaults = seo_json_file('defaults.json');
    $seo = seo_read();
    $path = (string) parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
    $path = '/' . ltrim(rawurldecode($path), '/');

    if ($path === '/robots.txt') {
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: public, max-age=3600');
        echo seo_robots_txt($seo, $defaults);
        exit;
    }
    if ($path === '/sitemap.xml') {
        header('Content-Type: application/xml; charset=utf-8');
        header('Cache-Control: public, max-age=3600');
        echo seo_sitemap($seo, $defaults);
        exit;
    }
    $redirect = seo_redirect_for($path, $seo);
    if ($redirect) {
        $qs = (string) parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_QUERY);
        $to = $redirect[0] . ($qs !== '' && strpos($redirect[0], '?') === false ? '?' . $qs : '');
        header('Location: ' . $to, true, $redirect[1] === 302 ? 302 : 301);
        exit;
    }

    $html = (string) @file_get_contents($INDEX);
    if ($html === '') throw new Exception('index.html missing');

    $site = $defaults['siteUrl'] ?? 'https://paradisegap.co.uk';
    $s = $seo['site'];
    $suffix = (string) ($s['titleSuffix'] ?? ($defaults['titleSuffix'] ?? ''));
    $norm = rtrim($path, '/');
    if ($norm === '') $norm = '/';

    $page = null;
    foreach ($defaults['pages'] ?? array() as $p) {
        if ($p['path'] === $norm) $page = $p;
    }
    $status = 200;
    $o = array();
    $crumbs = null;
    if ($page) {
        $o = $seo['pages'][$norm] ?? array();
        $title = $o['title'] ?? $page['title'];
        $description = $o['description'] ?? $page['description'];
        $noindex = array_key_exists('noindex', $o) ? $o['noindex'] : !empty($page['noindex']);
        if ($norm !== '/' && !$noindex) $crumbs = array(array('Home', '/'), array($page['label'], $norm));
    } elseif (preg_match('#^/menu/([a-z0-9-]+)$#', $norm, $m)) {
        $cats = seo_categories();
        $name = $cats[$m[1]] ?? null;
        if ($name === null && $cats) $status = 404;
        $name = $name ?? ucwords(str_replace('-', ' ', $m[1]));
        $o = $seo['categories'][$m[1]] ?? array();
        $tpl = $s['templates'] ?? array();
        $t1 = str_replace('{name}', $name, $tpl['categoryTitle'] ?? ($defaults['templates']['categoryTitle'] ?? '{name}'));
        $t2 = str_replace('{name}', $name, $defaults['templates']['categoryTitleShort'] ?? '{name}');
        $title = $o['title'] ?? (strlen($t1) <= 60 || !empty($tpl['categoryTitle']) ? $t1 : $t2);
        $dtpl = $tpl['categoryDescription'] ?? ($defaults['templates']['categoryDescription'] ?? '');
        $description = $o['description'] ?? str_replace(array('{name}', '{name_lower}'), array($name, strtolower($name)), $dtpl);
        $noindex = $status === 404 || !empty($o['noindex']);
        $crumbs = array(array('Home', '/'), array('Menu', '/menu'), array($name, $norm));
    } elseif ($norm === '/admin') {
        $title = 'SEO Admin';
        $description = '';
        $noindex = true;
    } else {
        $status = 404;
        $title = 'Page Not Found';
        $description = $s['defaultDescription'] ?? ($defaults['description'] ?? '');
        $noindex = true;
    }

    $fullTitle = strpos($title, 'Paradise') !== false ? $title : $title . $suffix;
    $nofollow = !empty($o['nofollow']);
    $robots = ($noindex ? 'noindex' : 'index') . ', ' . ($nofollow ? 'nofollow' : 'follow') . ($noindex ? '' : ', max-image-preview:large');
    $canonical = $o['canonical'] ?? ($site . ($norm === '/' ? '/' : $norm));
    if (strpos($canonical, '/') === 0) $canonical = $site . $canonical;
    $ogTitle = $o['ogTitle'] ?? $fullTitle;
    $ogDesc = $o['ogDescription'] ?? $description;
    $ogImage = $o['ogImage'] ?? ($s['ogImage'] ?? ($defaults['ogImage'] ?? ''));
    if (strpos($ogImage, '/') === 0) $ogImage = $site . $ogImage;
    $e = function ($v) { return htmlspecialchars((string) $v, ENT_QUOTES | ENT_HTML5, 'UTF-8'); };

    $tags = array();
    $tags[] = '<meta name="description" content="' . $e($description) . '" />';
    $tags[] = '<meta name="robots" content="' . $e($robots) . '" />';
    $tags[] = '<link rel="canonical" href="' . $e($canonical) . '" />';
    $tags[] = '<meta property="og:type" content="website" />';
    $tags[] = '<meta property="og:site_name" content="' . $e($s['schema']['name'] ?? ($defaults['schema']['name'] ?? '')) . '" />';
    $tags[] = '<meta property="og:locale" content="en_GB" />';
    $tags[] = '<meta property="og:title" content="' . $e($ogTitle) . '" />';
    $tags[] = '<meta property="og:description" content="' . $e($ogDesc) . '" />';
    $tags[] = '<meta property="og:url" content="' . $e($canonical) . '" />';
    if ($ogImage !== '') $tags[] = '<meta property="og:image" content="' . $e($ogImage) . '" />';
    if (!empty($s['facebookAppId'])) $tags[] = '<meta property="fb:app_id" content="' . $e($s['facebookAppId']) . '" />';
    $tags[] = '<meta name="twitter:card" content="summary_large_image" />';
    if (!empty($s['twitterHandle'])) $tags[] = '<meta name="twitter:site" content="@' . $e(ltrim($s['twitterHandle'], '@')) . '" />';
    $tags[] = '<meta name="twitter:title" content="' . $e($ogTitle) . '" />';
    $tags[] = '<meta name="twitter:description" content="' . $e($ogDesc) . '" />';
    if ($ogImage !== '') $tags[] = '<meta name="twitter:image" content="' . $e($ogImage) . '" />';
    if (!empty($s['googleVerification'])) $tags[] = '<meta name="google-site-verification" content="' . $e($s['googleVerification']) . '" />';
    if (!empty($s['bingVerification'])) $tags[] = '<meta name="msvalidate.01" content="' . $e($s['bingVerification']) . '" />';
    if (!empty($s['hreflangEnabled']) && !$noindex) {
        $lang = $s['hreflang'] ?? ($defaults['hreflang'] ?? 'en-GB');
        $tags[] = '<link rel="alternate" hreflang="' . $e($lang) . '" href="' . $e($canonical) . '" />';
        $tags[] = '<link rel="alternate" hreflang="x-default" href="' . $e($canonical) . '" />';
    }

    // Basic structured data for crawlers that don't run JavaScript (the website adds the full set).
    $graph = array();
    if ($norm === '/') {
        $sc = array_merge($defaults['schema'] ?? array(), $s['schema'] ?? array());
        $graph[] = array('@type' => 'Restaurant', '@id' => $site . '/#restaurant', 'name' => $sc['name'] ?? '', 'url' => $site . '/', 'telephone' => '+44 1753 371730',
            'address' => array('@type' => 'PostalAddress', 'streetAddress' => '121 Bath Rd', 'addressLocality' => 'Slough', 'postalCode' => 'SL1 3UW', 'addressCountry' => 'GB'),
            'priceRange' => $sc['priceRange'] ?? '££', 'servesCuisine' => array_map('trim', explode(',', (string) ($sc['cuisines'] ?? ''))), 'hasMenu' => $site . '/menu');
        if (!array_key_exists('websiteSchema', $s) || $s['websiteSchema']) $graph[] = array('@type' => 'WebSite', '@id' => $site . '/#website', 'name' => $sc['name'] ?? '', 'url' => $site . '/');
    }
    if ($crumbs && (!array_key_exists('breadcrumbs', $s) || $s['breadcrumbs'])) {
        $items = array();
        foreach ($crumbs as $i => $c) $items[] = array('@type' => 'ListItem', 'position' => $i + 1, 'name' => $c[0], 'item' => $site . $c[1]);
        $graph[] = array('@type' => 'BreadcrumbList', 'itemListElement' => $items);
    }
    if (!empty($o['faqs'])) {
        $qs = array();
        foreach ($o['faqs'] as $f) $qs[] = array('@type' => 'Question', 'name' => $f[0], 'acceptedAnswer' => array('@type' => 'Answer', 'text' => $f[1]));
        $graph[] = array('@type' => 'FAQPage', 'mainEntity' => $qs);
    }
    if ($graph) {
        $tags[] = '<script type="application/ld+json" id="seo-ld">' . str_replace('</', '<\/', json_encode(array('@context' => 'https://schema.org', '@graph' => $graph), JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) . '</script>';
    }
    if (!empty($s['headScripts']) && $norm !== '/admin') $tags[] = $s['headScripts'];
    if (!empty($o['headScripts'])) $tags[] = $o['headScripts'];

    // Replace the static title and description, then add everything before </head>.
    $html = preg_replace('#<title>.*?</title>#s', '<title>' . $e($fullTitle) . '</title>', $html, 1);
    $html = preg_replace('#\s*<meta name="description"[^>]*>#', '', $html, 1);
    $pos = stripos($html, '</head>');
    if ($pos !== false) $html = substr($html, 0, $pos) . '    ' . implode("\n    ", $tags) . "\n  " . substr($html, $pos);
    if (!empty($s['footerScripts']) && $norm !== '/admin') {
        $pos = strripos($html, '</body>');
        if ($pos !== false) $html = substr($html, 0, $pos) . $s['footerScripts'] . "\n" . substr($html, $pos);
    }

    http_response_code($status);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-cache');
    echo $html;
} catch (Throwable $err) {
    error_log('[seo-router] ' . $err->getMessage());
    serve_plain($INDEX);
}

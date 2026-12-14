<?php
declare(strict_types=1);

//api keys for the cache server, 32 chars each
//the values below are public local-development keys: the server only listens on 127.0.0.1
//to use your own keys, set CACHE_NORMAL_API_KEY / CACHE_ADMIN_API_KEY in the environment,
//or create config/auth.local.php (gitignored) returning ['normalApiKey' => '...', 'adminApiKey' => '...']
//the game backend sends the normal key as CACHE_SERVER_API_KEY, so keep the two in step

$authConfig = [
    'normalApiKey' => 'NORMALAPIKEY12345678901234567890',
    'adminApiKey' => 'ADMINAPIKEY123456789012345678901'
];

$localAuthConfigPath = __DIR__ . '/auth.local.php';

if (is_file($localAuthConfigPath)) {
    $localAuthConfig = require $localAuthConfigPath;

    if (is_array($localAuthConfig)) {
        $authConfig = array_merge($authConfig, $localAuthConfig);
    }
}

$normalApiKeyFromEnvironment = getenv('CACHE_NORMAL_API_KEY');
$adminApiKeyFromEnvironment = getenv('CACHE_ADMIN_API_KEY');

if ($normalApiKeyFromEnvironment !== false && $normalApiKeyFromEnvironment !== '') {
    $authConfig['normalApiKey'] = $normalApiKeyFromEnvironment;
}

if ($adminApiKeyFromEnvironment !== false && $adminApiKeyFromEnvironment !== '') {
    $authConfig['adminApiKey'] = $adminApiKeyFromEnvironment;
}

return $authConfig;

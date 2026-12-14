<?php

declare(strict_types=1);

//this reads settings from real environment variables first, then from the local courier-war-game/.env file
//the .env file is gitignored so passwords and secrets stay on this machine and never go into git
//copy courier-war-game/.env.example to courier-war-game/.env and fill in your own values
class EnvironmentConfig
{
    public const ENV_FILE_PATH = __DIR__ . '/../../.env'; // courier-war-game/.env

    private static ?array $_fileValues = null; // parsed .env values, loaded once per request

    //returns the setting or null when it is not set anywhere
    public static function value(string $name): ?string
    {
        $environmentValue = getenv($name);

        if ($environmentValue !== false) {
            return $environmentValue;
        }

        return self::fileValuesGet()[$name] ?? null;
    }

    //reads simple KEY=VALUE lines, # starts a comment line, surrounding quotes are removed
    private static function fileValuesGet(): array
    {
        if (self::$_fileValues !== null) {
            return self::$_fileValues;
        }

        self::$_fileValues = [];

        if (!is_file(self::ENV_FILE_PATH) || !is_readable(self::ENV_FILE_PATH)) {
            return self::$_fileValues;
        }

        $lineList = file(self::ENV_FILE_PATH, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: [];

        foreach ($lineList as $line) {
            $line = trim($line);

            if ($line === '' || str_starts_with($line, '#') || !str_contains($line, '=')) {
                continue;
            }

            [$name, $rawValue] = explode('=', $line, 2);
            $name = trim($name);
            $rawValue = trim($rawValue);

            if (strlen($rawValue) >= 2 && ($rawValue[0] === '"' || $rawValue[0] === "'") && $rawValue[-1] === $rawValue[0]) {
                $rawValue = substr($rawValue, 1, -1);
            }

            if ($name !== '') {
                self::$_fileValues[$name] = $rawValue;
            }
        }

        return self::$_fileValues;
    }
}

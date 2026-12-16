<?php
declare(strict_types=1);

//this script checks the courier war database and applies the schema files
//it uses DatabaseConfig so DB_* env overrides behave exactly like the backend
//
//  php backend/scripts/database-setup.php check          print status, exit code below
//  php backend/scripts/database-setup.php apply-schema   create database + missing tables, then check
//
//exit codes: 0 ready | 2 server unreachable | 3 access denied | 4 schema missing | 1 other error

require_once __DIR__ . '/../config/DatabaseConfig.php';

const DATABASE_SETUP_EXIT_READY = 0;
const DATABASE_SETUP_EXIT_ERROR = 1;
const DATABASE_SETUP_EXIT_UNREACHABLE = 2;
const DATABASE_SETUP_EXIT_ACCESS_DENIED = 3;
const DATABASE_SETUP_EXIT_SCHEMA_MISSING = 4;

//mysql client error codes we care about
//1045 wrong password, 1698 account uses another auth plugin (e.g. MariaDB root via unix_socket only),
//1044 login works but no access to the database
const MYSQL_ERROR_ACCESS_DENIED_LIST = [1044, 1045, 1698];
const MYSQL_ERROR_CONNECTION_LIST = [2002, 2003, 2006, 2013];

//schema files in dependency order (stats and history reference users) mapped to the table each creates
const DATABASE_SCHEMA_TABLE_BY_FILE = [
    'create_cw_users.sql' => 'cw_users',
    'create_cw_user_stats.sql' => 'cw_user_stats',
    'create_cw_match_history.sql' => 'cw_match_history',
    'create_cw_bot_match_history.sql' => 'cw_bot_match_history',
];

//column changes for tables made by an older schema file: [table, column, condition on information_schema.COLUMNS, ALTER]
//the create_*.sql files already hold the new definitions, so these only change existing databases
const DATABASE_COLUMN_MIGRATION_LIST = [
    [
        'cw_match_history',
        'winner_role',
        "IS_NULLABLE = 'NO'",
        "ALTER TABLE cw_match_history MODIFY winner_role ENUM('courier', 'saboteur') CHARACTER SET ascii COLLATE ascii_general_ci NULL DEFAULT NULL COMMENT 'Winner role for completed match, null for a draw'",
    ],
    [
        'cw_user_stats',
        'total_obstacle_energy_spent',
        "DATA_TYPE = 'smallint'",
        "ALTER TABLE cw_user_stats MODIFY total_obstacle_energy_spent INT UNSIGNED NOT NULL DEFAULT 0 COMMENT 'Lifetime obstacle energy spent while playing Saboteur'",
    ],
];

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

//this returns the column migrations the database still needs, as "table.column" => ALTER statement
function databaseColumnMigrationPendingListGet(mysqli $connection): array
{
    $pending = [];
    $databaseName = DatabaseConfig::databaseName();

    foreach (DATABASE_COLUMN_MIGRATION_LIST as [$tableName, $columnName, $condition, $alterSql]) {
        $statement = $connection->prepare(
            'SELECT COUNT(*) AS pending FROM information_schema.COLUMNS'
            . ' WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? AND ' . $condition
        );
        $statement->bind_param('sss', $databaseName, $tableName, $columnName);
        $statement->execute();
        $row = $statement->get_result()->fetch_assoc();

        if ((int)($row['pending'] ?? 0) > 0) {
            $pending[$tableName . '.' . $columnName] = $alterSql;
        }
    }

    return $pending;
}

//this connects to the server without selecting a database so a missing database is reported as missing schema
function databaseServerConnect(): mysqli
{
    $connection = mysqli_init();
    $connection->options(MYSQLI_OPT_CONNECT_TIMEOUT, DatabaseConfig::timeoutSeconds());
    $connection->real_connect(
        DatabaseConfig::host(),
        DatabaseConfig::username(),
        DatabaseConfig::password(),
        null,
        DatabaseConfig::port()
    );
    $connection->set_charset(DatabaseConfig::charset());

    return $connection;
}

//this returns schema tables that do not exist yet
function databaseTableMissingListGet(mysqli $connection): array
{
    $statement = $connection->prepare(
        'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?'
    );
    $databaseName = DatabaseConfig::databaseName();
    $statement->bind_param('s', $databaseName);
    $statement->execute();
    $result = $statement->get_result();

    $tableExistingList = [];
    while ($row = $result->fetch_assoc()) {
        $tableExistingList[] = $row['TABLE_NAME'];
    }

    return array_values(array_diff(array_values(DATABASE_SCHEMA_TABLE_BY_FILE), $tableExistingList));
}

//this runs one multi statement sql file and drains every result so errors surface
function databaseSchemaFileApply(mysqli $connection, string $schemaFilePath): void
{
    $sql = file_get_contents($schemaFilePath);
    if ($sql === false) {
        throw new RuntimeException('cannot read ' . $schemaFilePath);
    }

    $connection->multi_query($sql);
    do {
        $result = $connection->store_result();
        if ($result instanceof mysqli_result) {
            $result->free();
        }
    } while ($connection->more_results() && $connection->next_result());
}

function databaseTarget(): string
{
    return DatabaseConfig::username() . '@' . DatabaseConfig::host() . ':' . DatabaseConfig::port()
        . '/' . DatabaseConfig::databaseName();
}

$mode = $argv[1] ?? 'check';
if (!in_array($mode, ['check', 'apply-schema'], true)) {
    fwrite(STDERR, "usage: php database-setup.php [check|apply-schema]\n");
    exit(DATABASE_SETUP_EXIT_ERROR);
}

if (DatabaseConfig::databaseName() !== DatabaseConfig::DATABASE_NAME_DEFAULT) {
    //schema files hardcode the default database name
    fwrite(STDERR, 'WARNING: schema files create `' . DatabaseConfig::DATABASE_NAME_DEFAULT
        . '` but DB_NAME is `' . DatabaseConfig::databaseName() . "`\n");
}

try {
    $connection = databaseServerConnect();
} catch (mysqli_sql_exception $exception) {
    if (in_array($exception->getCode(), MYSQL_ERROR_ACCESS_DENIED_LIST, true)) {
        echo 'ACCESS_DENIED ' . databaseTarget() . ': ' . $exception->getMessage() . PHP_EOL;
        exit(DATABASE_SETUP_EXIT_ACCESS_DENIED);
    }
    if (in_array($exception->getCode(), MYSQL_ERROR_CONNECTION_LIST, true)) {
        echo 'UNREACHABLE ' . databaseTarget() . ': ' . $exception->getMessage() . PHP_EOL;
        exit(DATABASE_SETUP_EXIT_UNREACHABLE);
    }
    echo 'ERROR ' . databaseTarget() . ': ' . $exception->getMessage() . PHP_EOL;
    exit(DATABASE_SETUP_EXIT_ERROR);
}

try {
    if ($mode === 'apply-schema') {
        $schemaDirectory = __DIR__ . '/../schema/';
        foreach (array_keys(DATABASE_SCHEMA_TABLE_BY_FILE) as $schemaFileName) {
            databaseSchemaFileApply($connection, $schemaDirectory . $schemaFileName);
            echo 'applied ' . $schemaFileName . PHP_EOL;
        }
    }

    $tableMissingList = databaseTableMissingListGet($connection);
    if ($tableMissingList !== []) {
        echo 'SCHEMA_MISSING ' . databaseTarget() . ': ' . implode(', ', $tableMissingList) . PHP_EOL;
        exit(DATABASE_SETUP_EXIT_SCHEMA_MISSING);
    }

    $migrationPendingList = databaseColumnMigrationPendingListGet($connection);

    if ($mode === 'apply-schema') {
        foreach ($migrationPendingList as $columnName => $alterSql) {
            $connection->select_db(DatabaseConfig::databaseName());
            $connection->query($alterSql);
            echo 'migrated ' . $columnName . PHP_EOL;
        }

        $migrationPendingList = databaseColumnMigrationPendingListGet($connection);
    }

    if ($migrationPendingList !== []) {
        echo 'SCHEMA_MISSING ' . databaseTarget() . ': outdated columns ' . implode(', ', array_keys($migrationPendingList)) . PHP_EOL;
        exit(DATABASE_SETUP_EXIT_SCHEMA_MISSING);
    }

    echo 'READY ' . databaseTarget() . ' (server ' . $connection->server_info . ')' . PHP_EOL;
    exit(DATABASE_SETUP_EXIT_READY);
} catch (mysqli_sql_exception $exception) {
    echo 'ERROR ' . databaseTarget() . ': ' . $exception->getMessage() . PHP_EOL;
    exit(DATABASE_SETUP_EXIT_ERROR);
}

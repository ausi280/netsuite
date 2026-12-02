// Placeholder - NOT this app's migration. Production's knex_migrations lists this name because
// another app / branch sharing the database ran a migration called this (erp sync status on
// app_payments). Knex refuses to run anything while a recorded migration is missing from this
// directory ("migration directory is corrupt"), so this empty file only satisfies that check. It
// changes nothing: the real table/columns belong to whoever created them.
exports.up = async function () {};

exports.down = async function () {};

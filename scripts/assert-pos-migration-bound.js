'use strict';

const REQUIRED_POS_MIGRATION_BOUND = 1800016000000;

function assertMinimumMigrationBound(raw = process.env.MIGRATION_RUN_UPTO) {
  const value = raw === undefined ? REQUIRED_POS_MIGRATION_BOUND : Number(raw);
  if (raw !== undefined && !/^[1-9]\d*$/.test(raw)) {
    throw new Error('MIGRATION_RUN_UPTO must be a plain positive integer migration timestamp.');
  }
  if (!Number.isSafeInteger(value) || value < REQUIRED_POS_MIGRATION_BOUND) {
    throw new Error(
      `Production startup requires MIGRATION_RUN_UPTO >= ${REQUIRED_POS_MIGRATION_BOUND} so the POS checkout, order-return, location-bootstrap, and location receiving, count, transfer, online-fulfilment, POS sale/order cost snapshot, and audited location activation and immutable POS sale allocation and durable POS debt idempotency schemas are installed. Current bound: ${raw === undefined ? '(unset; default applies)' : raw}.`,
    );
  }
  return value;
}

if (require.main === module) {
  try {
    const bound = assertMinimumMigrationBound();
    console.log(`Production migration bound accepted: ${bound}.`);
  } catch (error) {
    console.error('Production startup blocked by migration bound:', error.message);
    process.exit(1);
  }
}

module.exports = { REQUIRED_POS_MIGRATION_BOUND, assertMinimumMigrationBound };

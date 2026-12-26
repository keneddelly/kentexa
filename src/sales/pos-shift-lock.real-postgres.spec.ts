import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig } from '../business/b5b-closure-test-db';
import { lockPosCashierShift } from './pos-shift-lock';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS cashier shift lock: real PostgreSQL', () => {
  jest.setTimeout(30000);
  let ds: DataSource;

  beforeAll(async () => {
    ds = new DataSource({
      type: 'postgres', host: config!.host, port: config!.port,
      username: config!.user, password: config!.password, database: config!.database,
      synchronize: false, entities: [],
    });
    await ds.initialize();
  });

  afterAll(async () => {
    if (ds?.isInitialized) await ds.destroy();
  });

  it('makes shift closing wait for an in-flight sale from the same cashier', async () => {
    const sale = ds.createQueryRunner();
    const close = ds.createQueryRunner();
    await sale.connect();
    await close.connect();
    try {
      await sale.startTransaction();
      await close.startTransaction();

      // This is the exact helper called by local POS sale creation.
      await lockPosCashierShift(sale, 41, 7);

      let closeAcquired = false;
      const closeWaiting = lockPosCashierShift(close, 41, 7).then(() => {
        closeAcquired = true;
      });

      // The second transaction must remain blocked until the sale transaction commits.
      await new Promise((resolve) => setTimeout(resolve, 60));
      expect(closeAcquired).toBe(false);

      await sale.commitTransaction();
      await closeWaiting;
      expect(closeAcquired).toBe(true);
      await close.commitTransaction();
    } finally {
      if (sale.isTransactionActive) await sale.rollbackTransaction();
      if (close.isTransactionActive) await close.rollbackTransaction();
      await sale.release();
      await close.release();
    }
  });

  it('does not serialize different cashiers on the same seller', async () => {
    const first = ds.createQueryRunner();
    const second = ds.createQueryRunner();
    await first.connect();
    await second.connect();
    try {
      await first.startTransaction();
      await second.startTransaction();
      await lockPosCashierShift(first, 41, 7);
      await lockPosCashierShift(second, 41, 8);
      await second.commitTransaction();
      await first.commitTransaction();
    } finally {
      if (first.isTransactionActive) await first.rollbackTransaction();
      if (second.isTransactionActive) await second.rollbackTransaction();
      await first.release();
      await second.release();
    }
  });
});

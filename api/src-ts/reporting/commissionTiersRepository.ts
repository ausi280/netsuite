import type { Knex } from 'knex';

/** The tiered commission-rate table each nivel (A/B/C/...) resolves against - purely app-owned
 * config, edited by an admin, not synced NetSuite data. */

const TABLE = 'commission_level_tiers';

export interface CommissionLevelTierRow {
  id: number;
  nivel: string;
  min_amount: number;
  percentage: number;
  /** This tier is the nivel's monthly sales goal (at most one per nivel) - see setMetaTier. */
  es_meta: boolean;
}

/** All tiers across every nivel, ordered so each nivel's own tiers are ascending by threshold. */
export async function getAllLevelTiers(db: Knex): Promise<CommissionLevelTierRow[]> {
  const rows = await db<CommissionLevelTierRow>(TABLE).select('id', 'nivel', 'min_amount', 'percentage', 'es_meta').orderBy('nivel').orderBy('min_amount');
  return rows.map((row) => ({ ...row, min_amount: Number(row.min_amount), percentage: Number(row.percentage), es_meta: Boolean(row.es_meta) }));
}

export interface UpsertTierInput {
  /** Omit to insert a new tier; provide to edit an existing one. */
  id?: number;
  nivel: string;
  min_amount: number;
  percentage: number;
}

export async function upsertLevelTier(db: Knex, input: UpsertTierInput): Promise<void> {
  if (input.id) {
    await db(TABLE).where({ id: input.id }).update({
      nivel: input.nivel,
      min_amount: input.min_amount,
      percentage: input.percentage,
      updated_at: new Date(),
    });
  } else {
    await db(TABLE).insert({ nivel: input.nivel, min_amount: input.min_amount, percentage: input.percentage });
  }
}

/**
 * Marks (or unmarks) a tier as its nivel's meta. Marking clears the other tiers of the same nivel in
 * the same transaction, so a nivel never has two. Returns false when the tier doesn't exist.
 */
export async function setMetaTier(db: Knex, id: number, esMeta: boolean): Promise<boolean> {
  return db.transaction(async (trx) => {
    const tier = (await trx(TABLE).where({ id }).first('nivel')) as { nivel: string } | undefined;
    if (!tier) return false;
    if (esMeta) await trx(TABLE).where({ nivel: tier.nivel }).whereNot({ id }).update({ es_meta: false, updated_at: new Date() });
    await trx(TABLE).where({ id }).update({ es_meta: esMeta, updated_at: new Date() });
    return true;
  });
}

export async function deleteLevelTier(db: Knex, id: number): Promise<void> {
  await db(TABLE).where({ id }).delete();
}

/**
 * The applicable rate is the highest-threshold tier for this nivel whose min_amount is <= amount
 * (i.e. the last one an ascending walk hasn't stepped past yet) - null if the nivel has no tiers
 * at all, or amount falls below every tier's min_amount (no 0-and-up tier configured).
 */
export function resolveCommissionPercentage(tiers: CommissionLevelTierRow[], nivel: string | null, amount: number | null): number | null {
  if (!nivel || amount === null) return null;

  let matched: CommissionLevelTierRow | null = null;
  for (const tier of tiers) {
    if (tier.nivel !== nivel) continue;
    if (tier.min_amount > amount) continue;
    if (!matched || tier.min_amount > matched.min_amount) {
      matched = tier;
    }
  }
  return matched ? matched.percentage : null;
}

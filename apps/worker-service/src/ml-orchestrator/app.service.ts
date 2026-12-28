import { Inject, Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import type { ClientKafka } from '@nestjs/microservices';
import { Pool } from 'pg';
import {
  KAFKA_TOPICS,
  type AnomalyScoredEvent,
  type CanonicalTransaction,
} from '@Cash-Liquidity/contracts';

export interface NormalizedTxEnvelope {
  payload?: CanonicalTransaction;
}

const ANOMALY_THRESHOLD_KEY = 'anomaly_threshold';
const DEFAULT_ANOMALY_THRESHOLD = 0.7;

@Injectable()
export class AppService implements OnModuleDestroy {
  private pool: Pool | null = null;
  private warned = false;

  constructor(
    @Optional()
    @Inject('KAFKA_PRODUCER')
    private readonly kafkaClient?: ClientKafka,
  ) {}

  private getPool(): Pool | null {
    if (!process.env.DATABASE_URL) return null;
    if (!this.pool) {
      this.pool = new Pool({ connectionString: process.env.DATABASE_URL });
    }
    return this.pool;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  private async persist(scored: AnomalyScoredEvent): Promise<void> {
    const pool = this.getPool();
    if (!pool) return;
    try {
      await pool.query(
        `INSERT INTO anomaly_assessments
           (transaction_id, entity_id, is_anomaly, anomaly_score, normalized_risk, reason_codes)
         SELECT $1, $2, $3, $4, $5, $6
         WHERE NOT EXISTS (
           SELECT 1 FROM anomaly_assessments WHERE transaction_id = $1 AND entity_id = $2
         )`,
        [
          scored.transactionId,
          scored.entityId,
          scored.isAnomaly,
          scored.normalizedRisk,
          scored.normalizedRisk,
          JSON.stringify(scored.reasonCodes),
        ],
      );
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        console.warn(
          `[ml-orchestrator] could not save anomaly score to Postgres: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async getAnomalyThreshold(): Promise<number> {
    const pool = this.getPool();
    if (!pool) return DEFAULT_ANOMALY_THRESHOLD;
    try {
      const result = await pool.query(
        'SELECT value FROM model_thresholds WHERE key = $1',
        [ANOMALY_THRESHOLD_KEY],
      );
      const value = Number(result.rows[0]?.value);
      return Number.isFinite(value) ? value : DEFAULT_ANOMALY_THRESHOLD;
    } catch {
      return DEFAULT_ANOMALY_THRESHOLD;
    }
  }

  getHello(): string {
    return 'ml-orchestrator-service ready';
  }

  async scoreTransactionAnomaly(
    input: NormalizedTxEnvelope | CanonicalTransaction,
  ): Promise<AnomalyScoredEvent> {
    const tx = 'payload' in input && input.payload ? input.payload : (input as CanonicalTransaction);
    const mlBaseUrl = process.env.ML_WORKERS_URL ?? 'http://localhost:8081';

    let scored: AnomalyScoredEvent | null = null;
    try {
      const response = await fetch(`${mlBaseUrl}/predict/anomaly`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entity_id: tx.entityId,
          transactions: [
            {
              transaction_id: tx.transactionId,
              amount: tx.amount,
              velocity_1h: 1.0,
              counterparty_risk: tx.counterparty ? 0.15 : 0.65,
              hour_of_day: 12,
            },
          ],
        }),
      });
      if (response.ok) {
        const body = (await response.json()) as {
          results?: Array<{
            is_anomaly: boolean;
            normalized_risk: number;
            reason_codes: string[];
          }>;
        };
        const first = body.results?.[0];
        if (first) {
          scored = {
            entityId: tx.entityId,
            transactionId: tx.transactionId,
            isAnomaly: first.is_anomaly,
            normalizedRisk: first.normalized_risk,
            reasonCodes: first.reason_codes,
          };
        }
      }
    } catch {
      // Fall back to deterministic rule scoring if ml-workers is unreachable.
    }

    if (!scored) {
      const isSpike = tx.amount >= 500_000;
      scored = {
        entityId: tx.entityId,
        transactionId: tx.transactionId,
        isAnomaly: isSpike,
        normalizedRisk: isSpike ? 0.85 : 0.15,
        reasonCodes: isSpike ? ['HIGH_AMOUNT_FALLBACK'] : [],
      };
    }

    const threshold = await this.getAnomalyThreshold();
    scored.isAnomaly = scored.normalizedRisk >= threshold;
    if (scored.isAnomaly && scored.reasonCodes.length === 0) {
      scored.reasonCodes = ['RISK_ABOVE_THRESHOLD'];
    }

    await this.persist(scored);
    this.kafkaClient?.emit(KAFKA_TOPICS.ML_ANOMALY_SCORED, scored);
    return scored;
  }

  async runLiquidityForecast(payload: Record<string, unknown>) {
    const mlBaseUrl = process.env.ML_WORKERS_URL ?? 'http://localhost:8081';
    const response = await fetch(`${mlBaseUrl}/predict/liquidity-forecast`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      throw new Error(`ml-workers forecast failed: ${response.status}`);
    }
    const forecast = await response.json();
    this.kafkaClient?.emit(KAFKA_TOPICS.ML_LIQUIDITY_FORECAST, forecast);
    return forecast;
  }
}

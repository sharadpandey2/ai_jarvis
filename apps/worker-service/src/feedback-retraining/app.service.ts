import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';
import {
  OperatorFeedbackEventSchema,
  type OperatorFeedbackEvent,
} from '@Cash-Liquidity/contracts';

export const ANOMALY_THRESHOLD_KEY = 'anomaly_threshold';
const DEFAULT_ANOMALY_THRESHOLD = 0.7;

export interface RetrainingSignal {
  feedbackId: string;
  caseId: string;
  decision: OperatorFeedbackEvent['decision'];
  recommendedAnomalyThreshold: number;
  recordedAt: string;
}

@Injectable()
export class AppService implements OnModuleDestroy {
  private anomalyThreshold = DEFAULT_ANOMALY_THRESHOLD;
  private readonly history: RetrainingSignal[] = [];
  private pool: Pool | null = null;
  private warned = false;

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

  private warn(message: string, error: unknown): void {
    if (!this.warned) {
      this.warned = true;
      console.warn(
        `[feedback-retraining] ${message}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async readStoredThreshold(pool: Pool): Promise<number> {
    try {
      const result = await pool.query(
        'SELECT value FROM model_thresholds WHERE key = $1',
        [ANOMALY_THRESHOLD_KEY],
      );
      const value = Number(result.rows[0]?.value);
      return Number.isFinite(value) ? value : DEFAULT_ANOMALY_THRESHOLD;
    } catch (error) {
      this.warn('could not read model_thresholds', error);
      return DEFAULT_ANOMALY_THRESHOLD;
    }
  }

  private nextThreshold(
    current: number,
    event: OperatorFeedbackEvent,
  ): number {
    if (typeof event.adjustedThreshold === 'number') {
      return event.adjustedThreshold;
    }
    if (event.decision === 'FALSE_POSITIVE') {
      return Math.min(0.95, +(current + 0.02).toFixed(4));
    }
    if (event.decision === 'CONFIRMED_ANOMALY') {
      return Math.max(0.4, +(current - 0.02).toFixed(4));
    }
    return current;
  }

  getHealth() {
    return {
      status: 'ok',
      service: 'feedback-retraining-service',
      currentAnomalyThreshold: this.anomalyThreshold,
      feedbackCount: this.history.length,
    };
  }

  async recordFeedback(raw: unknown): Promise<RetrainingSignal> {
    const event = OperatorFeedbackEventSchema.parse(raw);
    const pool = this.getPool();

    const current = pool
      ? await this.readStoredThreshold(pool)
      : this.anomalyThreshold;
    const threshold = this.nextThreshold(current, event);
    this.anomalyThreshold = threshold;

    const signal: RetrainingSignal = {
      feedbackId: event.feedbackId,
      caseId: event.caseId,
      decision: event.decision,
      recommendedAnomalyThreshold: threshold,
      recordedAt: new Date().toISOString(),
    };
    this.history.push(signal);

    if (!pool) return signal;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // The feedback row normally comes from the web workspace store. Insert a
      // stub when it is missing so the retraining signal foreign key holds.
      await client.query(
        `INSERT INTO operator_feedback (feedback_id, case_id, actor_id, decision, notes, adjusted_threshold)
         VALUES ($1, $2, NULL, $3, $4, $5)
         ON CONFLICT (feedback_id) DO NOTHING`,
        [
          event.feedbackId,
          event.caseId,
          event.decision,
          event.notes ?? null,
          event.adjustedThreshold ?? null,
        ],
      );
      await client.query(
        `INSERT INTO retraining_signals
           (feedback_id, case_id, decision, recommended_anomaly_threshold, applied)
         SELECT $1, $2, $3, $4, true
         WHERE NOT EXISTS (
           SELECT 1 FROM retraining_signals WHERE feedback_id = $1
         )`,
        [event.feedbackId, event.caseId, event.decision, threshold],
      );
      await client.query(
        `INSERT INTO model_thresholds (key, value, description)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE
           SET value = EXCLUDED.value,
               description = EXCLUDED.description,
               updated_at = now()`,
        [
          ANOMALY_THRESHOLD_KEY,
          threshold,
          'Anomaly risk threshold read by ml-orchestrator.',
        ],
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      this.warn('could not save retraining signal to Postgres', error);
    } finally {
      client.release();
    }

    return signal;
  }

  listFeedback(limit = 50): RetrainingSignal[] {
    return this.history.slice(-limit);
  }
}

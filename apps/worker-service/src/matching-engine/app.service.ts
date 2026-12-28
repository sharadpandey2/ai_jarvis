import { Inject, Injectable, Optional, type OnModuleDestroy } from '@nestjs/common';
import type { ClientKafka } from '@nestjs/microservices';
import { Pool } from 'pg';
import {
  KAFKA_TOPICS,
  type CanonicalTransaction,
} from '@Cash-Liquidity/contracts';

export interface NormalizedTxEnvelope {
  correlationId?: string;
  payload?: CanonicalTransaction;
}

export interface MatchResult {
  matchId: string;
  transactionId: string;
  entityId: string;
  amount: number;
  status: 'MATCHED' | 'PARTIAL' | 'UNMATCHED';
  confidence: number;
}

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

  private async persist(result: MatchResult): Promise<void> {
    const pool = this.getPool();
    if (!pool) return;
    try {
      await pool.query(
        `INSERT INTO reconciliation_matches (match_id, transaction_id, status, confidence)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (match_id) DO NOTHING`,
        [result.matchId, result.transactionId, result.status, result.confidence],
      );
    } catch (error) {
      if (!this.warned) {
        this.warned = true;
        console.warn(
          `[matching-engine] could not save match result to Postgres: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  getHello(): string {
    return 'matching-engine-service ready';
  }

  async reconcile(input: NormalizedTxEnvelope | CanonicalTransaction): Promise<MatchResult> {
    const tx = 'payload' in input && input.payload ? input.payload : (input as CanonicalTransaction);
    const hasCounterparty = Boolean(tx.counterparty);
    const isHighValueDebit = tx.direction === 'DEBIT' && tx.amount >= 500_000;

    let status: MatchResult['status'] = 'MATCHED';
    let confidence = 0.96;

    if (isHighValueDebit && !hasCounterparty) {
      status = 'UNMATCHED';
      confidence = 0.35;
    } else if (!hasCounterparty && tx.amount >= 50_000) {
      status = 'PARTIAL';
      confidence = 0.72;
    }

    const result: MatchResult = {
      matchId: `match-${tx.transactionId}`,
      transactionId: tx.transactionId,
      entityId: tx.entityId,
      amount: tx.amount,
      status,
      confidence,
    };

    await this.persist(result);
    this.kafkaClient?.emit(KAFKA_TOPICS.MATCHING_RESULTS, result);
    return result;
  }
}

import { Kafka, type Producer } from "kafkajs";

const TRANSACTIONS_RAW_TOPIC = "cash-liquidity.transactions.raw";

export interface RawIngestionPayload {
  entityId: string;
  format: "JSON";
  transaction: Record<string, unknown>;
}

const globalForKafka = globalThis as unknown as {
  liveKafkaProducer?: Promise<Producer>;
};

async function connectProducer(): Promise<Producer> {
  const kafka = new Kafka({
    clientId: "web-live-feed",
    brokers: [process.env.KAFKA_BROKER ?? "localhost:9092"],
    connectionTimeout: 3000,
    requestTimeout: 5000,
    retry: { retries: 1 },
  });
  const producer = kafka.producer();
  await producer.connect();
  return producer;
}

function getProducer(): Promise<Producer> {
  if (!globalForKafka.liveKafkaProducer) {
    globalForKafka.liveKafkaProducer = connectProducer().catch((error) => {
      globalForKafka.liveKafkaProducer = undefined;
      throw error;
    });
  }
  return globalForKafka.liveKafkaProducer;
}

/** Publish one raw ingestion envelope to the Kafka topic the worker-service listens on. */
export async function publishRawIngestion(
  payload: RawIngestionPayload,
): Promise<{ queued: true; topic: string; eventId: string }> {
  const eventId = `evt-web-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const producer = await getProducer();
  await producer.send({
    topic: TRANSACTIONS_RAW_TOPIC,
    messages: [
      {
        key: payload.entityId,
        value: JSON.stringify({
          eventId,
          correlationId: eventId,
          producerService: "web-live-feed",
          occurredAt: new Date().toISOString(),
          payload,
        }),
      },
    ],
  });
  return { queued: true, topic: TRANSACTIONS_RAW_TOPIC, eventId };
}

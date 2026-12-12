import { Kafka } from 'kafkajs';
import { redis } from './cluster.js';

const kafka = new Kafka({ clientId: 'gateway', brokers: [process.env.KAFKA_BROKER] });
const producer = kafka.producer();

export async function connectKafka() {
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({
    topics: [
      { topic: 'video.uploaded', numPartitions: 3 },
      { topic: 'blob.check', numPartitions: 3 },
    ],
  });
  await admin.disconnect();
  await producer.connect();
  console.log('Connected to Kafka');
}

export async function publish(topic, key, value) {
  await producer.send({ topic, messages: [{ key, value: JSON.stringify(value) }] });
}

export async function requestCheck(key) {
  const first = await redis.set(`check:${key}`, '1', { NX: true, EX: 60 }).catch(() => null);
  if (first) await publish('blob.check', key, { key }).catch(() => {});
}